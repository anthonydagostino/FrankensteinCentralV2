/** Cuts the live video back into pictures: each one is four bytes of length, then the JPEG. Returns the newest whole one. */
export function frameReader(): (chunk: Uint8Array) => Uint8Array | null {
  let parts: Uint8Array[] = [];
  let have = 0;
  const join = () => {
    if (parts.length > 1) {
      const all = new Uint8Array(have);
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      parts = [all];
    }
    return parts[0];
  };
  let need = 4;
  return (chunk) => {
    parts.push(chunk);
    have += chunk.length;
    let newest: Uint8Array | null = null;
    while (have >= need) {
      const data = join();
      const end = 4 + new DataView(data.buffer, data.byteOffset).getUint32(0);
      need = end;
      if (have < end) break;
      newest = data.slice(4, end);
      parts = [data.subarray(end)];
      have -= end;
      need = 4;
    }
    return newest;
  };
}

/** Reads the video until it ends or `signal` stops it, drawing each picture. A picture that arrives while one is being drawn replaces it. */
export async function playLive(url: string, signal: AbortSignal, draw: (picture: ImageBitmap) => void): Promise<void> {
  const response = await fetch(url, { signal, credentials: "same-origin" });
  if (!response.ok || !response.body) throw new Error(`No live video (${response.status})`);
  const reader = response.body.getReader();
  const next = frameReader();
  let waiting: Uint8Array | null = null;
  let drawing = false;
  const drain = async () => {
    if (drawing) return;
    drawing = true;
    while (waiting && !signal.aborted) {
      const jpeg = waiting;
      waiting = null;
      try {
        const picture = await createImageBitmap(new Blob([jpeg as BlobPart], { type: "image/jpeg" }));
        if (!signal.aborted) draw(picture);
        picture.close();
      } catch {
        /* one damaged picture: the next one is a moment away */
      }
    }
    drawing = false;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const jpeg = next(value);
    if (jpeg) {
      waiting = jpeg;
      void drain();
    }
  }
}
