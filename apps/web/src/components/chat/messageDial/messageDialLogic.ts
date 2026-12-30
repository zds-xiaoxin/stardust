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

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/** The entry tick `k` stands for while the dial rests: the whole thread, evenly spread. */
export function dialSpread(k: number, count: number, ticks: number): number {
  return ticks < 2 ? 0 : Math.round((k * (count - 1)) / (ticks - 1));
}

/** The resting tick nearest to an entry. */
export function dialTickOf(index: number, count: number, ticks: number): number {
  return count < 2 ? 0 : Math.round((index * (ticks - 1)) / (count - 1));
}

// How far round the drum the ends of the strip are, in radians.
const DIAL_TURN = 1.06;
const turnAt = (u: number, ticks: number) => clamp(((u * 2) / ticks - 1) * DIAL_TURN, -1.5, 1.5);

/** Where position `u` of a `ticks` long strip sits, in px: a drum, open in the middle. */
export function dialY(u: number, ticks: number): number {
  return ((ticks * DIAL_TICK_STEP) / 2) * (1 + Math.sin(turnAt(u, ticks)) / Math.sin(DIAL_TURN));
}

/** How much of a tick at `u` faces the reader: 1 in the middle, less towards the ends. */
export function dialFacing(u: number, ticks: number): number {
  return Math.cos(turnAt(u, ticks));
}

const TRACKPAD_PIXELS_PER_STEP = 48;
const MOUSE_DELTA_PER_NOTCH = 120;

/**
 * How many entries one wheel event is worth, fractions included. Nothing is throttled or
 * dropped, so a flick travels as far as the system's inertia carries it.
 */
export function dialWheelUnits(event: {
  readonly deltaY: number;
  readonly deltaMode: number;
  readonly wheelDeltaY?: number | undefined;
  readonly precise: boolean;
}): number {
  const direction = Math.sign(event.deltaY);
  const notches = (size: number) => direction * Math.max(1, Math.round(size));
  if (event.deltaMode !== 0) return notches(Math.abs(event.deltaY) / 3);
  if (!event.precise && event.wheelDeltaY)
    return notches(Math.abs(event.wheelDeltaY) / MOUSE_DELTA_PER_NOTCH);
  return event.deltaY / TRACKPAD_PIXELS_PER_STEP;
}

export interface DialTravel {
  /** Where the input has got to, in entries, fractions included. */
  readonly pos: number;
  /** The direction of the gesture in progress, or 0 between gestures. */
  readonly direction: number;
}

/**
 * Adds one wheel event. A trackpad is followed exactly; anything coarser is worth a whole entry
 * on the first event of a new direction. `overshoot` is what ran past an end.
 */
export function dialScroll(
  travel: DialTravel,
  units: number,
  count: number,
  precise: boolean,
): DialTravel & { readonly overshoot: number } {
  const direction = Math.sign(units);
  if (direction === 0) return { ...travel, overshoot: 0 };
  const step =
    !precise && direction !== travel.direction && Math.abs(units) < 1 ? direction : units;
  const wanted = travel.pos + step;
  const pos = clamp(wanted, 0, count - 1);
  return { pos, direction, overshoot: wanted - pos };
}

/** A trackpad nudge past this much of an entry goes on to the next one. */
const NUDGE_ENTRIES = 0.12;

/** The entry the dial rests on once the hand stops, having started the gesture at `from`. */
export function dialRest(pos: number, from: number, count: number, precise: boolean): number {
  const moved = pos - from;
  return precise && Math.abs(moved) < 1 && Math.abs(moved) > NUDGE_ENTRIES
    ? clamp(from + Math.sign(moved), 0, count - 1)
    : Math.round(pos);
}

/** The give at either end: how far the strip is pushed past it, in entries. */
export function dialBounce(over: number, overshoot: number): number {
  const push = Math.sign(overshoot) * Math.min(Math.abs(overshoot), 1);
  return over + push * 0.5 * Math.max(0, 1 - Math.abs(over) / 1.6);
}

/** `value` part of the way to `target` after `dt` ms, with time constant `tau`. */
export function dialEase(value: number, target: number, dt: number, tau: number): number {
  return Math.abs(target - value) < 0.002
    ? target
    : value + (target - value) * (1 - Math.exp(-dt / tau));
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
