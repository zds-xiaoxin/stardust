import { commands } from "vite-plus/test/browser";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { useOrgSnapshotOverride } from "../../state/organization";
import { sampleOrgSnapshot } from "../organization/orgFixtures";
import { LiveAssistantAvatar } from "./AssistantAvatar";
import { SidebarAssistantAvatar } from "./SidebarAssistantAvatar";

const bot = { id: "bot-chief", name: "星尘总管家", isChief: true };

it("plays the waiting ring once and keeps the amber badge after it ends", async () => {
  await using _view = await render(<SidebarAssistantAvatar bot={bot} state="waiting" />, {
    router: false,
  });
  const ring = document.querySelector(".sidebar-assistant-avatar .ring")!;
  const badge = document.querySelector(".sidebar-assistant-avatar .badge")!;
  expect(getComputedStyle(ring).animationIterationCount).toBe("1");
  const ping = ring.getAnimations()[0]!;
  ping.finish();
  expect(getComputedStyle(ring).opacity).toBe("0");
  expect(ring.getAnimations()[0]).toBe(ping);
  expect(getComputedStyle(badge).opacity).toBe("1");
});

it("keeps the static thinking dots and waiting badge with reduced motion", async () => {
  await commands.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  try {
    await using _view = await render(
      <>
        <SidebarAssistantAvatar bot={bot} state="thinking" />
        <SidebarAssistantAvatar bot={bot} state="waiting" />
      </>,
      { router: false },
    );
    for (const avatar of document.querySelectorAll(".sidebar-assistant-avatar")) {
      expect(avatar.getAnimations({ subtree: true })).toHaveLength(0);
    }
    expect(getComputedStyle(document.querySelector(".sidebar-assistant-avatar .d3")!).opacity).toBe(
      "1",
    );
    expect(
      getComputedStyle(document.querySelector('[data-assistant-mascot-state="waiting"] .badge')!)
        .opacity,
    ).toBe("1");
  } finally {
    await commands.emulateMediaFeatures([]);
  }
});

it("gives a caller that only knows the chief's id the look that was picked", async () => {
  const snapshot = sampleOrgSnapshot();
  useOrgSnapshotOverride.setState({
    snapshot: {
      ...snapshot,
      bots: snapshot.bots.map((item) =>
        item.isChief ? { ...item, look: { shape: "heart", color: "rose" } } : item,
      ),
    },
  });
  try {
    await using view = await render(
      <LiveAssistantAvatar bot={{ id: "bot-chief", isChief: true }} />,
      { router: false },
    );
    expect(view.container.querySelector("svg")!.getAttribute("data-shape")).toBe("heart");
  } finally {
    useOrgSnapshotOverride.setState({ snapshot: null });
  }
});

it("moves a new shape the same way while it works", async () => {
  await using view = await render(
    <SidebarAssistantAvatar
      bot={{ id: "custom", isChief: false, look: { shape: "drop", color: "blue" } }}
      state="working"
    />,
    { router: false },
  );
  const pose = view.container.querySelector("[data-crew-pose]")!;
  expect(pose.getAnimations().length).toBeGreaterThan(0);
});
