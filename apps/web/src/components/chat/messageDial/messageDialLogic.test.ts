import { MessageId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  dialFilterRows,
  dialWheelStep,
  dialWindowStart,
  IDLE_WHEEL,
  placeDial,
  type OutlineEntry,
  type WheelState,
} from "./messageDialLogic";

function spin(deltas: ReadonlyArray<number>, precise: boolean, interval = 16) {
  let state: WheelState = IDLE_WHEEL;
  let moved = 0;
  deltas.forEach((delta, at) => {
    const next = dialWheelStep(state, { delta, precise, at: 1_000 + at * interval });
    state = next.state;
    moved += next.step;
  });
  return moved;
}

describe("dialWheelStep", () => {
  it("moves one entry per mouse notch whatever its delta", () => {
    expect(spin([4, 4.0002, 120, 320], false)).toBe(4);
    expect(spin([-100, -100], false)).toBe(-2);
  });

  it("needs 48px of trackpad travel per entry", () => {
    expect(spin(Array(11).fill(4), true)).toBe(0);
    expect(spin(Array(24).fill(4), true)).toBe(2);
  });

  it("does not spin through the thread on an inertial flick", () => {
    const flick = [8, 24, 60, 110, ...Array.from({ length: 60 }, (_, i) => 100 * 0.94 ** i)];
    // The momentum tail alone travels well over a thousand pixels.
    expect(spin(flick, true)).toBeGreaterThan(0);
    expect(spin(flick, true)).toBeLessThanOrEqual(3);
  });

  it("answers again right after a flick when the fingers push back", () => {
    let state: WheelState = IDLE_WHEEL;
    [60, 50, 40, 30, 20, 10].forEach((delta, at) => {
      state = dialWheelStep(state, { delta, precise: true, at: at * 16 }).state;
    });
    expect(dialWheelStep(state, { delta: -60, precise: true, at: 200 }).step).toBe(-1);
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

it("centres the window on the selection and stops at the ends", () => {
  expect(dialWindowStart(100, 224, 20)).toBe(90);
  expect(dialWindowStart(0, 224, 20)).toBe(0);
  expect(dialWindowStart(223, 224, 20)).toBe(204);
});
