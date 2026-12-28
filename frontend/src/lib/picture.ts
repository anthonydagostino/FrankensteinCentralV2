const SCALE = 4;
const BAND = 44;

/** Save a drawing as a PNG with a caption under it. Everything happens in the browser. */
export async function savePicture(svg: SVGSVGElement, caption: string): Promise<void> {
  const [, , w, h] = svg.getAttribute("viewBox")!.split(" ").map(Number) as [number, number, number, number];
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(w * SCALE));
  copy.setAttribute("height", String(h * SCALE));
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w * SCALE;
  canvas.height = (h + BAND) * SCALE;
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#14161c";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.drawImage(img, 0, 0);
  c.fillStyle = "#f1f3f6";
  c.textAlign = "center";
  c.textBaseline = "middle";
  let size = 18 * SCALE;
  const font = () => (c.font = `600 ${size}px Inter, system-ui, sans-serif`);
  font();
  while (c.measureText(caption).width > canvas.width * 0.92 && size > 20) {
    size -= 2;
    font();
  }
  c.fillText(caption, canvas.width / 2, (h + BAND / 2) * SCALE);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("the browser made no picture");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "my-character.png";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
