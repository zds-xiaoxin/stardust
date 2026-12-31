import { describe, expect, it } from "vite-plus/test";

import {
  ALL_TASKS_SLOT,
  assistantSlot,
  childSlot,
  pickSidebarSelection,
  type SidebarOpen,
  type SidebarSlot,
} from "./sidebarSelection";

const assistants = new Set(["chief", "release", "media"]);

const slot = (
  section: string,
  rowKey: string,
  childKeys: readonly string[] = [],
  expanded = false,
  itemId: string | null = null,
): SidebarSlot => ({ id: `${section}:${rowKey}`, rowKey, childKeys, expanded, itemId });

const rows = [
  { key: "release-chat", childKeys: ["branch", "other-branch"] },
  { key: "chief-chat", childKeys: ["chief-branch"] },
  { key: "plain", childKeys: [] },
];
// 自媒体主编 was handed the branch, and it was once remembered as their own conversation.
const owners = new Map([
  ["release-chat", "release"],
  ["chief-chat", "chief"],
  ["branch", "media"],
]);
const lists = (expanded: boolean) => [
  slot("running", "release-chat", ["branch", "other-branch"], expanded),
  slot("running", "chief-chat", ["chief-branch"], expanded),
  slot("project", "plain"),
];
const thread = (key: string, assignedBotId: string | null = null): SidebarOpen => ({
  kind: "thread",
  key,
  assignedBotId,
});
const pick = (open: SidebarOpen | null, slots: readonly SidebarSlot[] = lists(true)) =>
  pickSidebarSelection(open, { assistants, owners, rows, slots });

describe("sidebar selection", () => {
  it("lights only the branch while it can be seen", () => {
    expect(pick(thread("branch", "media"))).toBe(childSlot("running:release-chat", "branch"));
  });

  it("lights the parent for a branch folded away", () => {
    expect(pick(thread("branch", "media"), lists(false))).toBe("running:release-chat");
  });

  it("lights the assistant for its own conversation, not the same one in a list", () => {
    expect(pick(thread("release-chat"))).toBe(assistantSlot("release"));
    expect(pick(thread("chief-chat"))).toBe(assistantSlot("chief"));
  });

  it("lets the assistant stand for a branch only when the lists do not show it at all", () => {
    expect(pick(thread("branch", "media"), [])).toBe(assistantSlot("media"));
    // Not handed to anyone: the assistant whose conversation it branched from.
    expect(pick(thread("other-branch"), [])).toBe(assistantSlot("release"));
    // A plain conversation that was handed out stays on its row.
    expect(pick(thread("plain", "media"))).toBe("project:plain");
    expect(pick(thread("plain", "media"), [])).toBe(assistantSlot("media"));
    expect(pick(thread("plain"), [])).toBeNull();
  });

  it("answers a click before the conversation arrives the same way", () => {
    expect(pick({ kind: "assistant", botId: "media" })).toBe(assistantSlot("media"));
    // A clicked branch is just the thread that is about to open.
    expect(pick(thread("other-branch"))).toBe(childSlot("running:release-chat", "other-branch"));
  });

  it("takes the first line when one conversation is listed twice", () => {
    expect(pick(thread("plain"), [slot("waiting", "plain"), ...lists(true)])).toBe("waiting:plain");
    // A visible branch line beats a folded parent above it.
    expect(
      pick(thread("branch"), [
        slot("waiting", "release-chat", ["branch"], false),
        slot("project", "release-chat", ["branch"], true),
      ]),
    ).toBe(childSlot("project:release-chat", "branch"));
  });

  it("holds for 全部任务 and the desks", () => {
    const task = slot("project", "plain", [], false, "item-1");
    const desk = (botId: string | null, itemId: string | null, all = false): SidebarOpen => ({
      kind: "desk",
      botId,
      itemId,
      all,
    });
    expect(pick(desk("media", "item-1"), [task])).toBe("project:plain");
    expect(pick(desk("media", "gone"), [task])).toBe(assistantSlot("media"));
    expect(pick(desk("media", null), [task])).toBe(assistantSlot("media"));
    expect(pick(desk(null, null, true), [task])).toBe(ALL_TASKS_SLOT);
    expect(pick(desk(null, "item-1", true), [task])).toBe("project:plain");
    expect(pick(null)).toBeNull();
  });

  it("never lights more than one line", () => {
    const keys = ["release-chat", "chief-chat", "branch", "other-branch", "chief-branch", "plain"];
    const opens: (SidebarOpen | null)[] = [null];
    for (const key of [...keys, "unknown"])
      for (const bot of [null, "media", "nobody"]) opens.push(thread(key, bot));
    for (const botId of ["media", "nobody"]) opens.push({ kind: "assistant", botId });
    for (const botId of [null, "media"])
      for (const itemId of [null, "item-1"])
        for (const all of [false, true]) opens.push({ kind: "desk", botId, itemId, all });
    const everywhere = [true, false].flatMap((expanded) =>
      [[], lists(expanded)].flatMap((slots) => [
        slots,
        // The same conversations again in 等我处理, with one of them standing for a task.
        [slot("waiting", "plain", [], false, "item-1"), ...slots],
      ]),
    );
    for (const slots of everywhere) {
      const lines = [
        ...[...assistants].map(assistantSlot),
        ...slots.flatMap((line) => [
          line.id,
          ...(line.expanded ? line.childKeys.map((key) => childSlot(line.id, key)) : []),
        ]),
        ALL_TASKS_SLOT,
      ];
      expect(new Set(lines).size).toBe(lines.length);
      for (const open of opens) {
        const selected = pick(open, slots);
        expect(lines.filter((line) => line === selected).length).toBe(selected === null ? 0 : 1);
      }
    }
  });
});
