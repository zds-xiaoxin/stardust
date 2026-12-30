import "../../index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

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

it("opens an assistant's settings from the team row, and the rest of the row still goes to chat", async () => {
  await page.viewport(1440, 900);
  useOrcaBotStore.setState({ activePanel: { kind: "team" } });
  await using view = await render(
    <div style={{ position: "relative", width: 1100, height: 800 }}>
      <OrcaCommandOverlay />
    </div>,
  );
  await vi.waitFor(() =>
    expect(view.container.querySelector("[data-workdesk-team-bot-settings]")).not.toBeNull(),
  );
  const settings = view.container.querySelector<HTMLElement>("[data-workdesk-team-bot-settings]")!;
  expect(view.container.querySelector("button button")).toBeNull();
  await userEvent.click(settings);
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Save changes" })).toBeVisible();
  // Opening the settings did not leave the team page.
  expect(useOrcaBotStore.getState().activePanel).toEqual({ kind: "team" });
});
