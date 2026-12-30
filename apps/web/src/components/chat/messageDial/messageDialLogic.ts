import type { OrchestrationV2ThreadOutlineEntry } from "@t3tools/contracts";
import { outlineTitle } from "@t3tools/shared/threadOutline";

export type OutlineEntry = OrchestrationV2ThreadOutlineEntry;

export const DIAL_TICK_STEP = 11;
export const DIAL_MAX_TICKS = 20;
export const DIAL_MIN_CHAT_WIDTH = 440;
/** Room above the ticks for the filter button and the count, and below for the other count. */
export const DIAL_HEAD = 48;
export const DIAL_FOOT = 20;
const DIAL_MIN_WIDTH = 10;
const DIAL_MAX_WIDTH = 40;
const DIAL_GAP = 6;

export function dialWindowStart(selected: number, count: number, ticks: number): number {
  return Math.max(0, Math.min(count - ticks, selected - (ticks >> 1)));
}

export function dialTick(input: {
  readonly index: number;
  readonly start: number;
  readonly ticks: number;
  readonly selected: number;
  readonly open: boolean;
  readonly width: number;
}): { readonly width: number; readonly opacity: number } {
  const current = input.index === input.selected;
  if (!input.open) {
    return {
      width: Math.min(current ? 14 : 8, input.width - (current ? 4 : 6)),
      opacity: current ? 0.85 : 0.22,
    };
  }
  const middle = (input.ticks - 1) / 2;
  const distance = Math.min(1, Math.abs(input.index - input.start - middle) / (middle + 1));
  const max = input.width - 6;
  return current
    ? { width: max, opacity: 1 }
    : {
        width: max * 0.82 * Math.sqrt(1 - distance * distance * 0.8),
        opacity: 0.62 - 0.45 * distance,
      };
}

export interface WheelState {
  readonly sum: number;
  readonly last: number;
  readonly shrinking: number;
  readonly lastAt: number;
  readonly steppedAt: number;
}
export const IDLE_WHEEL: WheelState = {
  sum: 0,
  last: 0,
  shrinking: 0,
  lastAt: -Infinity,
  steppedAt: -Infinity,
};
const TRACKPAD_PIXELS_PER_STEP = 48;
const TRACKPAD_STEP_INTERVAL_MS = 60;
const GESTURE_GAP_MS = 140;
// A trackpad that keeps slowing for this many events is coasting after the fingers left.
const COASTING_EVENTS = 4;

/**
 * How far one wheel event moves the dial. A mouse notch is one entry however large its delta;
 * a trackpad needs 48px per entry, moves at most one per event and interval, and stops
 * counting once it coasts, so a flick cannot spin through the thread.
 */
export function dialWheelStep(
  state: WheelState,
  event: { readonly delta: number; readonly precise: boolean; readonly at: number },
): { readonly state: WheelState; readonly step: -1 | 0 | 1 } {
  const direction = Math.sign(event.delta) as -1 | 0 | 1;
  if (direction === 0) return { state, step: 0 };
  if (!event.precise) return { state: { ...IDLE_WHEEL, lastAt: event.at }, step: direction };
  const size = Math.abs(event.delta);
  const fresh =
    event.at - state.lastAt > GESTURE_GAP_MS ||
    Math.sign(state.last) !== direction ||
    size > Math.abs(state.last) * 1.4 + 2;
  const shrinking = fresh ? 0 : size < Math.abs(state.last) ? state.shrinking + 1 : state.shrinking;
  const coasting = shrinking >= COASTING_EVENTS;
  const sum = coasting ? 0 : (fresh ? 0 : state.sum) + event.delta;
  const step =
    Math.abs(sum) >= TRACKPAD_PIXELS_PER_STEP &&
    event.at - state.steppedAt >= TRACKPAD_STEP_INTERVAL_MS
      ? direction
      : 0;
  return {
    state: {
      // What a throttled or oversized event leaves over never adds up to a second step.
      sum: step
        ? Math.sign(sum) * Math.min(Math.abs(sum) - TRACKPAD_PIXELS_PER_STEP, 24)
        : Math.sign(sum) * Math.min(Math.abs(sum), TRACKPAD_PIXELS_PER_STEP),
      last: event.delta,
      shrinking,
      lastAt: event.at,
      steppedAt: step ? event.at : state.steppedAt,
    },
    step,
  };
}

/** Each message id, a report's included, to the entry it belongs to. */
export function dialEntryIndex(entries: ReadonlyArray<OutlineEntry>): Map<string, number> {
  const index = new Map<string, number>();
  entries.forEach((entry, at) => {
    index.set(entry.id, at);
    for (const report of entry.reports) index.set(report.id, at);
  });
  return index;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface DialPlacement {
  /** Distance from the chat's right edge to the dial's. */
  readonly right: number;
  readonly width: number;
  /** Top of the first tick. */
  readonly top: number;
  readonly ticks: number;
}

/**
 * Where the dial fits, in the chat viewport's coordinates, or null when it would cover
 * something: it only uses the margin right of the messages, goes under a floating card
 * that shares that margin, and gives way when too little is left.
 */
export function placeDial(input: {
  readonly width: number;
  readonly height: number;
  /** Right edge of the message column. */
  readonly contentRight: number;
  readonly scrollbarWidth: number;
  /** Height the composer covers at the bottom. */
  readonly bottomInset: number;
  /** Floating cards and bars over the chat. */
  readonly obstacles: ReadonlyArray<Box>;
  readonly count: number;
}): DialPlacement | null {
  if (input.width < DIAL_MIN_CHAT_WIDTH || input.count < 2) return null;
  // A panel down most of the right side, such as the docked thread card, is the chat's edge.
  let edge = input.width;
  for (const box of input.obstacles)
    if (box.right >= input.width - DIAL_MAX_WIDTH && box.bottom - box.top > input.height / 2)
      edge = Math.min(edge, box.left);
  const inset = edge === input.width ? input.scrollbarWidth + 1 : DIAL_GAP;
  const room = edge - input.contentRight - inset;
  if (room < DIAL_MIN_WIDTH) return null;
  const width = Math.min(DIAL_MAX_WIDTH, Math.floor(room));
  const right = input.width - edge + inset + Math.min(8, Math.floor(room - width));
  const left = input.width - right - width;
  let low = 8;
  let high = input.height - input.bottomInset - 8;
  for (const box of input.obstacles) {
    if (box.right <= left || box.left >= left + width || box.bottom <= low || box.top >= high)
      continue;
    // Keep the larger of the spaces above and below what is in the way.
    if (box.top - low > high - box.bottom) high = box.top - DIAL_GAP;
    else low = box.bottom + DIAL_GAP;
  }
  const ticks = Math.min(
    DIAL_MAX_TICKS,
    input.count,
    Math.floor((high - low - DIAL_HEAD - DIAL_FOOT) / DIAL_TICK_STEP),
  );
  if (ticks < Math.min(3, input.count)) return null;
  const length = ticks * DIAL_TICK_STEP;
  // Centred on the chat so it holds still while the composer grows, unless something is there.
  const centred = Math.round((input.height - length) / 2 - 40);
  const top = Math.max(low + DIAL_HEAD, Math.min(high - DIAL_FOOT - length, centred));
  return { right, width, top, ticks };
}

export type FilterRow =
  | { readonly kind: "day"; readonly key: string; readonly at: string }
  | { readonly kind: "replies"; readonly key: string; readonly count: number }
  | { readonly kind: "empty"; readonly key: string }
  | {
      readonly kind: "entry";
      readonly key: string;
      readonly index: number;
      readonly inReply: boolean;
    }
  | {
      readonly kind: "report";
      readonly key: string;
      readonly index: number;
      readonly id: string;
      readonly label: string;
    };

export function filterRowHeight(row: FilterRow): number {
  return row.kind === "entry" || row.kind === "report" ? 32 : 28;
}

const dayOf = (at: string) => new Date(at).toDateString();

/** The filter panel's rows: matches by day, then entries that match only in the reply. */
export function dialFilterRows(
  entries: ReadonlyArray<OutlineEntry>,
  query: string,
  expanded: ReadonlySet<string>,
  attachmentLabel: string,
): FilterRow[] {
  const needle = query.trim().toLowerCase();
  const rows: FilterRow[] = [];
  const inReplies: number[] = [];
  let day = "";
  const open = (at: string) => {
    if (dayOf(at) === day) return;
    day = dayOf(at);
    rows.push({ kind: "day", key: `day:${day}:${rows.length}`, at });
  };
  const report = (index: number, item: OutlineEntry["reports"][number]) =>
    rows.push({ kind: "report", key: `report:${item.id}`, index, id: item.id, label: item.label });
  entries.forEach((entry, index) => {
    if (needle) {
      const { title, tag } = outlineTitle(entry, attachmentLabel);
      if (!`${title}\n${tag}\n${entry.words}`.toLowerCase().includes(needle)) {
        if (`${entry.conclusion}\n${entry.summary}`.toLowerCase().includes(needle))
          inReplies.push(index);
        const found = entry.reports.filter((item) => item.label.toLowerCase().includes(needle));
        if (found.length === 0) return;
        open(entry.at);
        for (const item of found) report(index, item);
        return;
      }
    }
    open(entry.at);
    rows.push({ kind: "entry", key: entry.id, index, inReply: false });
    if (expanded.has(entry.id)) for (const item of entry.reports) report(index, item);
  });
  if (inReplies.length > 0) {
    rows.push({ kind: "replies", key: "replies", count: inReplies.length });
    for (const index of inReplies)
      rows.push({ kind: "entry", key: `reply:${entries[index]!.id}`, index, inReply: true });
  }
  if (needle && rows.length === 0) rows.push({ kind: "empty", key: "empty" });
  return rows;
}

export const isFilterChoice = (
  row: FilterRow | undefined,
): row is Extract<FilterRow, { kind: "entry" | "report" }> =>
  row?.kind === "entry" || row?.kind === "report";

/** The next choosable row from `from` in `direction`, or `from` when there is none. */
export function stepFilterRow(rows: ReadonlyArray<FilterRow>, from: number, direction: -1 | 1) {
  for (let at = from + direction; at >= 0 && at < rows.length; at += direction)
    if (isFilterChoice(rows[at])) return at;
  return from;
}

/** The part of `text` to highlight, shortened from the front so a late match stays in view. */
export function dialHighlight(text: string, query: string) {
  const needle = query.trim().toLowerCase();
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (at < 0) return { before: text, match: "", after: "" };
  const before = text.slice(0, at);
  return {
    before: before.length > 14 ? `…${before.slice(-10)}` : before,
    match: text.slice(at, at + needle.length),
    after: text.slice(at + needle.length),
  };
}

const PRECISE_WHEEL_DELTA_RATIOS = [1, 3];

/** A trackpad or other pixel-precise source, as opposed to a notched mouse wheel. */
export function isPreciseWheel(event: WheelEvent): boolean {
  if (event.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return false;
  const { wheelDeltaY } = event as WheelEvent & { wheelDeltaY?: number };
  return (
    wheelDeltaY === undefined ||
    PRECISE_WHEEL_DELTA_RATIOS.some((ratio) => Math.abs(wheelDeltaY + ratio * event.deltaY) < 1)
  );
}
