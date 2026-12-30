import { MessageId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  dialBounce,
  dialFacing,
  dialFilterRows,
  dialRest,
  dialScroll,
  dialSpread,
  dialTickOf,
  dialWheelUnits,
  dialY,
  placeDial,
  type OutlineEntry,
} from "./messageDialLogic";

// The same wheel events the approved sample page was measured with.
const FLICK = [
  2, 6, 14, 28, 44, 52, 50, 44, 38, 33, 28, 24, 20, 17, 14, 12, 10, 8, 7, 6, 5, 4, 3, 2, 2, 1, 1,
];
const NUDGE = [2, 3, 4, 3, 2];

function scroll(units: ReadonlyArray<number>, from: number, precise = true, count = 204) {
  const travel = units.reduce((state, step) => dialScroll(state, step, count, precise), {
    pos: from,
    direction: 0,
  });
  return dialRest(travel.pos, from, count, precise);
}

const trackpad = (deltas: ReadonlyArray<number>) =>
  deltas.map((delta) => dialWheelUnits({ deltaY: -delta, deltaMode: 0, precise: true }));

describe("dial wheel", () => {
  it("lets a flick travel with all of its inertia", () => {
    // All 475px of it, at 48px an entry.
    expect(100 - scroll(trackpad(FLICK), 100)).toBe(10);
  });

  it("answers a nudge with one entry", () => {
    expect(100 - scroll(trackpad(NUDGE), 100)).toBe(1);
  });

  it("counts mouse notches, several in one event included", () => {
    const notch = (notches: number) =>
      dialWheelUnits({
        deltaY: 4 * notches,
        deltaMode: 0,
        wheelDeltaY: -120 * notches,
        precise: false,
      });
    expect(notch(1)).toBe(1);
    expect(notch(-3)).toBe(-3);
    expect(dialWheelUnits({ deltaY: -9, deltaMode: 1, precise: false })).toBe(-3);
  });

  it("gives a coarse source a whole entry on its first event", () => {
    expect(100 - scroll([-0.1, -0.1], 100, false)).toBe(1);
    expect(100 - scroll([-0.05, -0.05], 100)).toBe(0);
  });

  it("gives at the ends, less the further it is pushed", () => {
    const end = dialScroll({ pos: 0, direction: -1 }, -3, 204, true);
    expect(end).toMatchObject({ pos: 0, overshoot: -3 });
    const once = dialBounce(0, end.overshoot);
    expect(once).toBe(-0.5);
    expect(dialBounce(once, end.overshoot)).toBeGreaterThan(once * 2);
    expect(dialBounce(-1.6, -3)).toBe(-1.6);
  });

  it("stops at both ends", () => {
    expect(scroll([-500], 3)).toBe(0);
    expect(scroll([500], 3)).toBe(203);
  });
});

describe("dial strip", () => {
  it("spreads the resting ticks over the whole thread", () => {
    expect([0, 10, 19].map((k) => dialSpread(k, 224, 20))).toEqual([0, 117, 223]);
    expect(dialTickOf(223, 224, 20)).toBe(19);
    expect(dialTickOf(0, 224, 20)).toBe(0);
    expect(dialSpread(3, 5, 5)).toBe(3);
  });

  it("is open in the middle and dense and faint towards the ends", () => {
    const gap = (u: number) => dialY(u + 1, 20) - dialY(u, 20);
    expect(gap(10)).toBeGreaterThan(gap(0) * 1.5);
    expect(dialFacing(10, 20)).toBe(1);
    expect(dialFacing(0, 20)).toBeLessThan(0.5);
    expect(dialY(0, 20)).toBeCloseTo(0);
    expect(dialY(20, 20)).toBeCloseTo(220);
  });
});

const entry = (id: string, at: string, words: string, reports: string[] = []): OutlineEntry => ({
  id: MessageId.make(id),
  at,
  words,
  conclusion: `${words}的结论`,
  summary: `${words}的结论，另见附录`,
  reports: reports.map((label, index) => ({ id: MessageId.make(`${id}:${index}`), label })),
});

describe("dialFilterRows", () => {
  const entries = [
    entry("a", "2026-12-29T10:00:00", "把图标换成圆角", ["核对深色图标"]),
    entry("b", "2026-12-30T10:00:00", "侧栏间距调小一点"),
  ];

  it("groups by day and keeps reports folded until asked", () => {
    expect(dialFilterRows(entries, "", new Set(), "").map((row) => row.kind)).toEqual([
      "day",
      "entry",
      "day",
      "entry",
    ]);
    expect(dialFilterRows(entries, "", new Set(["a"]), "").map((row) => row.kind)).toEqual([
      "day",
      "entry",
      "report",
      "day",
      "entry",
    ]);
  });

  it("finds a folded report by its task name", () => {
    expect(dialFilterRows(entries, "深色", new Set(), "").map((row) => row.kind)).toEqual([
      "day",
      "report",
    ]);
  });

  it("lists matches that are only in a reply apart, and says when there are none", () => {
    expect(dialFilterRows(entries, "附录", new Set(), "").map((row) => row.kind)).toEqual([
      "replies",
      "entry",
      "entry",
    ]);
    expect(dialFilterRows(entries, "没有这个", new Set(), "")).toEqual([
      { kind: "empty", key: "empty" },
    ]);
  });
});

describe("placeDial", () => {
  const room = {
    width: 1000,
    height: 700,
    contentRight: 940,
    scrollbarWidth: 0,
    bottomInset: 120,
    obstacles: [],
    count: 224,
  };

  it("stays right of the messages with at most twenty ticks", () => {
    const placed = placeDial(room)!;
    expect(placed.ticks).toBe(20);
    expect(1000 - placed.right - placed.width).toBeGreaterThanOrEqual(940);
  });

  it.each([
    ["a narrow chat", { width: 439, contentRight: 400 }],
    ["no margin beside the messages", { contentRight: 990 }],
    ["a single message", { count: 1 }],
    [
      "a panel that reaches the messages",
      { obstacles: [{ left: 945, right: 1000, top: 0, bottom: 600 }] },
    ],
  ])("is not shown for %s", (_, change) => {
    expect(placeDial({ ...room, ...change })).toBeNull();
  });

  it("stands left of a tall panel docked on the right", () => {
    const panel = { left: 1000 - 290, right: 1000, top: 0, bottom: 700 };
    const placed = placeDial({ ...room, contentRight: 640, obstacles: [panel] })!;
    expect(1000 - placed.right).toBeLessThanOrEqual(panel.left);
    expect(1000 - placed.right - placed.width).toBeGreaterThanOrEqual(640);
  });

  it("goes under a floating card that shares the margin", () => {
    const card = { left: 700, right: 1000, top: 0, bottom: 300 };
    const placed = placeDial({ ...room, obstacles: [card] })!;
    expect(placed.top - 48).toBeGreaterThanOrEqual(card.bottom);
    expect(placed.top + placed.ticks * 11 + 20).toBeLessThanOrEqual(580);
  });
});
