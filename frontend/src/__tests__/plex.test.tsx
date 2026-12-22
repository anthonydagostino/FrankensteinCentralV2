import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { PlexData } from "../api/types";
import { PlexBody } from "../widgets/Plex";

it("the server button opens a tab for the web player, and none for the Plezy app link", () => {
  const data = (client: string) =>
    ({
      client,
      server: { online: true },
      libraries: [],
      sessions: [],
      on_deck: [],
      recently_added: [],
      links: { server: "x://y", item_template: "" },
    }) as unknown as PlexData;
  const { unmount } = render(<PlexBody data={data("plezy")} />);
  expect(screen.getByRole("link").getAttribute("target")).toBeNull();
  unmount();
  render(<PlexBody data={data("web")} />);
  expect(screen.getByRole("link").getAttribute("target")).toBe("_blank");
});
