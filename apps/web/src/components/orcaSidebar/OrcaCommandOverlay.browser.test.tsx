import "../../index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { OrcaCommandOverlay } from "./OrcaCommandOverlay";
import { useOrcaBotStore } from "./orcaBotStore";

it("keeps the team page's actions in the top right corner on a wide window", async () => {
  await page.viewport(1920, 900);
  useOrcaBotStore.setState({ activePanel: { kind: "team" } });
  await using view = await render(
    <div style={{ position: "relative", width: 1500, height: 800 }}>
      <OrcaCommandOverlay />
    </div>,
  );
  const header = () => view.container.querySelector("[data-workdesk-page-header]")!;
  await vi.waitFor(() => expect(header()).not.toBeNull());
  const close = header().querySelector("[data-workdesk-page-back]")!.getBoundingClientRect();
  // 24px of padding, not half of whatever a centred column leaves over.
  expect(header().getBoundingClientRect().right - close.right).toBeLessThanOrEqual(24);
  const title = header().querySelector("h1")!.getBoundingClientRect();
  expect(title.left - header().getBoundingClientRect().left).toBeLessThanOrEqual(24);
});
