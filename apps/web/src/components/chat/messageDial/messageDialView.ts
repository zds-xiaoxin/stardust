/**
 * The dial's moving parts. Scrolling writes transforms, opacities and text straight to the
 * nodes on animation frames, so no wheel event renders React.
 */
import {
  dialBounce,
  dialEase,
  dialFacing,
  dialRest,
  dialScroll,
  dialSpread,
  dialTickOf,
  dialY,
  type OutlineEntry,
} from "./messageDialLogic";

/** Height of the card and of the selected message's window in it. */
export const DIAL_CARD_HEIGHT = 264;
export const DIAL_ROW_HEIGHT = 28;
export const DIAL_SIDE_HEIGHT = DIAL_ROW_HEIGHT * 3;
export const DIAL_MAIN_HEIGHT = 88;

const SNAP_AFTER_MS = 140;
const TICK_TAU = 38;
const TEXT_TAU = 48;
const OPEN_TAU = 55;
// A trackpad is already smooth, so the strip all but sticks to the fingers.
const PRECISE_TICK_TAU = 9;
const BOUNCE_TAU = 110;
// The date takes over once the wheel has been fast for this long, in entries a second.
const SPEED_TAU = 110;
const DATE_ARM_SPEED = 30;
const DATE_HOLD_SPEED = 12;
const DATE_IDLE_SPEED = 8;
const DATE_AFTER_MS = 220;
const DATE_TAU = 60;
/** The text never slides more than this many entries to catch up. */
const TEXT_LAG = 4;

export interface DialText {
  readonly title: string;
  readonly tag: string | null;
  readonly summary: string;
  readonly meta: string;
}

export interface DialInputs {
  readonly entries: ReadonlyArray<OutlineEntry>;
  readonly ticks: number;
  /** The entry being read. */
  readonly read: number;
  /** Top of the first tick, and the lowest the card's bottom may go. */
  readonly top: number;
  readonly cardFloor: number;
  readonly describe: (entry: OutlineEntry) => DialText;
  /** The date shown large while the wheel runs fast. */
  readonly date: (at: string) => string;
}

/** A node that is rewritten only when the entry it shows changes. */
type Row = HTMLElement & { dialEntry?: OutlineEntry | undefined };

interface Nodes {
  readonly rail: HTMLElement | null;
  readonly card: HTMLElement | null;
  readonly ticks: ReadonlyArray<HTMLElement>;
  readonly mark: HTMLElement | null;
  readonly date: HTMLElement | null;
  readonly sides: ReadonlyArray<HTMLElement>;
  readonly before: HTMLElement | null;
  readonly after: HTMLElement | null;
  readonly up: ReadonlyArray<Row>;
  readonly main: ReadonlyArray<Row>;
  readonly down: ReadonlyArray<Row>;
}

const NO_NODES: Nodes = {
  rail: null,
  card: null,
  ticks: [],
  mark: null,
  date: null,
  sides: [],
  before: null,
  after: null,
  up: [],
  main: [],
  down: [],
};

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const setText = (node: Element | null | undefined, text: string) => {
  if (node && node.textContent !== text) node.textContent = text;
};

export class DialView {
  open = false;
  private slot = 0;
  /** True once the wheel or keys have left the resting spread for one tick per entry. */
  private travel = false;
  private pos = 0;
  private direction = 0;
  private tick = 0;
  private text = 0;
  private reveal = 0;
  private precise = false;
  private wheeling = false;
  private from = 0;
  private over = 0;
  private seen = 0;
  private speed = 0;
  private hot = 0;
  private dated = 0;
  private readonly days = new WeakMap<OutlineEntry, string>();
  private frame = 0;
  private last = 0;
  private snap = 0;
  private inputs: DialInputs | null = null;
  private nodes: Nodes = NO_NODES;
  private labelled: OutlineEntry | null = null;
  private labelledRail: HTMLElement | null = null;

  private get count() {
    return this.inputs?.entries.length ?? 0;
  }

  /** A thread short enough to give every entry its own tick: the marker moves, not the ticks. */
  private get fits() {
    return this.inputs !== null && this.count <= this.inputs.ticks;
  }

  /** The entry the dial is on: the one being scrolled to, or else the one being read. */
  get index(): number {
    if (!this.open) return this.inputs?.read ?? 0;
    return Math.max(0, Math.min(this.count - 1, Math.round(this.pos)));
  }

  /** Takes the latest props and the nodes of the latest render, then repaints. */
  update(inputs: DialInputs, root: HTMLElement | null) {
    const previous = this.inputs;
    this.inputs = inputs;
    if (previous && previous.entries !== inputs.entries) this.follow(previous.entries);
    this.slot = Math.max(0, Math.min(this.slot, inputs.ticks - 1));
    const all = (selector: string) => Array.from(root?.querySelectorAll<Row>(selector) ?? []);
    const one = (selector: string) => root?.querySelector<HTMLElement>(selector) ?? null;
    this.nodes = {
      rail: one("[data-message-dial]"),
      card: one("[data-message-dial-card]"),
      ticks: all("[data-dial-tick]"),
      mark: one("[data-dial-mark]"),
      date: one("[data-dial-date]"),
      sides: all("[data-dial-side]"),
      before: one("[data-dial-before]"),
      after: one("[data-dial-after]"),
      up: all("[data-dial-up]"),
      main: all("[data-dial-main]"),
      down: all("[data-dial-down]"),
    };
    // New nodes and new words are painted before the browser shows them.
    for (const row of [...this.nodes.up, ...this.nodes.main, ...this.nodes.down])
      row.dialEntry = undefined;
    this.paint();
    this.kick();
  }

  /** Earlier history can arrive in front; the selection stays on the same message. */
  private follow(before: ReadonlyArray<OutlineEntry>) {
    const id = before[Math.round(this.pos)]?.id;
    if (id === undefined) return;
    const at = this.inputs!.entries.findIndex((entry) => entry.id === id);
    if (at < 0) return;
    const shift = at - Math.round(this.pos);
    this.pos += shift;
    this.tick += shift;
    this.text += shift;
  }

  private place(slot: number, pos: number) {
    this.slot = slot;
    this.travel = false;
    this.direction = 0;
    this.pos = this.tick = this.seen = pos;
    this.over = 0;
    this.still();
    if (!this.open) this.text = pos;
    this.open = true;
  }

  /** Opens with the marker at the pointer's tick, on the entry that tick stands for. */
  openAt(slot: number) {
    if (!this.inputs) return;
    const at = Math.max(0, Math.min(this.inputs.ticks - 1, slot));
    this.place(
      at,
      this.fits ? Math.min(at, this.count - 1) : dialSpread(at, this.count, this.inputs.ticks),
    );
    this.paint();
    this.kick();
  }

  /** Opens on the entry being read, for the keyboard. */
  openOnRead() {
    if (!this.inputs || this.open) return;
    const { read, ticks } = this.inputs;
    this.place(this.fits ? read : dialTickOf(read, this.count, ticks), read);
    this.travel = true;
    this.paint();
    this.kick();
  }

  /** Forgets the wheel's speed, so only scrolling can bring the date up. */
  private still() {
    this.wheeling = false;
    this.speed = this.hot = 0;
  }

  close() {
    window.clearTimeout(this.snap);
    this.open = false;
    this.travel = false;
    this.paint();
    this.kick();
  }

  /** The pointer moved over the strip while open. After scrolling only the marker follows. */
  point(slot: number) {
    if (!this.open || !this.inputs) return;
    const at = Math.max(0, Math.min(this.inputs.ticks - 1, slot));
    if (at === this.slot) return;
    if (this.fits || !this.travel) this.openAt(at);
    else {
      this.slot = at;
      this.paint();
      this.kick();
    }
  }

  scroll(units: number, precise: boolean) {
    if (units === 0 || !this.open) return;
    if (!this.travel) {
      this.travel = true;
      this.tick = this.pos;
    }
    this.precise = precise;
    this.wheeling = true;
    if (Math.sign(units) !== this.direction) this.from = Math.round(this.pos);
    const travel = { pos: this.pos, direction: this.direction };
    const next = dialScroll(travel, units, this.count, precise);
    if (!reducedMotion()) this.over = dialBounce(this.over, next.overshoot);
    this.pos = next.pos;
    this.direction = next.direction;
    window.clearTimeout(this.snap);
    this.snap = window.setTimeout(() => this.settle(), SNAP_AFTER_MS);
    this.kick();
  }

  /** The hand has stopped: rest on the nearest entry. */
  private settle() {
    this.pos = dialRest(this.pos, this.from, this.count, this.precise);
    this.direction = 0;
    this.kick();
  }

  /** One keyboard step. */
  step(delta: number) {
    if (!this.open) return;
    window.clearTimeout(this.snap);
    this.travel = true;
    this.direction = 0;
    this.precise = false;
    this.still();
    this.pos = Math.max(0, Math.min(this.count - 1, Math.round(this.pos) + delta));
    this.kick();
  }

  destroy() {
    window.clearTimeout(this.snap);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private kick() {
    // The ticks, numbers and label answer at once; the frame loop only carries the easing.
    this.label();
    if (!this.frame) this.frame = requestAnimationFrame(this.advance);
  }

  private readonly advance = (now: number) => {
    const dt = Math.min(40, this.last ? now - this.last : 16);
    this.last = now;
    const still = reducedMotion();
    const ease = (value: number, target: number, tau: number) =>
      still ? target : dialEase(value, target, dt, tau);
    this.over = ease(this.over, 0, BOUNCE_TAU);
    this.tick = ease(this.tick, this.pos + this.over, this.precise ? PRECISE_TICK_TAU : TICK_TAU);
    const speed = (Math.abs(this.tick - this.seen) / dt) * 1000;
    this.speed += (speed - this.speed) * (1 - Math.exp(-dt / SPEED_TAU));
    this.seen = this.tick;
    if (this.speed < DATE_IDLE_SPEED) this.hot = 0;
    else if (this.speed > DATE_ARM_SPEED) this.hot += dt;
    const fast =
      this.open && this.wheeling && this.hot > DATE_AFTER_MS && this.speed > DATE_HOLD_SPEED;
    this.dated = ease(this.dated, fast ? 1 : 0, DATE_TAU);
    const goal = Math.round(this.pos);
    if (Math.abs(goal - this.text) > TEXT_LAG)
      this.text = goal - Math.sign(goal - this.text) * TEXT_LAG;
    this.text = ease(this.text, goal, TEXT_TAU);
    this.reveal = ease(this.reveal, this.open ? 1 : 0, OPEN_TAU);
    this.paint();
    const moving =
      this.tick !== this.pos + this.over ||
      this.over !== 0 ||
      this.dated !== 0 ||
      this.speed > 0.5 ||
      this.text !== goal ||
      this.reveal !== (this.open ? 1 : 0);
    this.frame = moving ? requestAnimationFrame(this.advance) : 0;
    if (!moving) this.last = 0;
  };

  private label() {
    const inputs = this.inputs;
    const rail = this.nodes.rail;
    if (!inputs || !rail) return;
    const index = this.index;
    const entry = inputs.entries[index];
    const now = String(index + 1);
    if (rail.getAttribute("aria-valuenow") !== now) rail.setAttribute("aria-valuenow", now);
    if (entry && (this.labelled !== entry || this.labelledRail !== rail)) {
      this.labelled = entry;
      this.labelledRail = rail;
      rail.setAttribute("aria-valuetext", inputs.describe(entry).title);
    }
    setText(this.nodes.before, this.open ? String(index) : "");
    setText(this.nodes.after, this.open ? String(this.count - 1 - index) : "");
  }

  private paint() {
    if (!this.inputs) return;
    this.label();
    this.paintTicks();
    if (this.open) this.paintCard();
  }

  private day(entry: OutlineEntry): string {
    let day = this.days.get(entry);
    if (day === undefined) this.days.set(entry, (day = new Date(entry.at).toDateString()));
    return day;
  }

  private paintTicks() {
    const { ticks, read, entries } = this.inputs!;
    const { count, fits, open, reveal, slot } = this;
    const travel = open && this.travel && !fits;
    const markAt = fits ? (this.travel ? this.tick : slot) : slot;
    const reading = dialTickOf(read, count, ticks);
    this.nodes.ticks.forEach((node, k) => {
      let u = k + 0.5;
      let index = k < ticks ? (fits ? k : dialSpread(k, count, ticks)) : -1;
      if (travel) {
        index = Math.floor(this.tick) - slot - 1 + k;
        u = slot + (index - this.tick) + 0.5;
      }
      const on = index >= 0 && index < count && u > -0.4 && u < ticks + 0.4;
      const facing = on ? dialFacing(u, ticks) : 0;
      const current = !open && k === reading;
      // The marker stands for the tick under it.
      const covered = open && Math.abs(u - markAt - 0.5) < 0.35;
      const hidden = covered && !travel;
      // The first message of a day stands out a little, well short of the marker.
      const dawn =
        open &&
        this.travel &&
        index > 0 &&
        index < count &&
        this.day(entries[index]!) !== this.day(entries[index - 1]!);
      const scale = 0.3 + (facing * (dawn ? 0.95 : 0.62) - 0.3) * reveal + (current ? 0.15 : 0);
      const opacity =
        on && !hidden
          ? ((current ? 0.75 : 0.2) * (1 - reveal) +
              facing * facing * (dawn ? 0.8 : 0.45) * reveal) *
            (covered ? 0.15 : 1)
          : 0;
      node.style.transform = `translateY(${dialY(u, ticks)}px) scaleX(${scale})`;
      node.style.opacity = String(opacity);
      node.toggleAttribute("data-current", current);
      node.toggleAttribute("data-dawn", dawn);
    });
    const mark = this.nodes.mark;
    if (mark) {
      mark.style.transform = `translateY(${dialY(markAt + 0.5, ticks) - 1.5}px) scaleX(${0.6 + 0.4 * reveal})`;
      mark.style.opacity = String(reveal);
    }
  }

  private paintCard() {
    const { entries, describe, top, cardFloor, ticks } = this.inputs!;
    const { card, up, main, down } = this.nodes;
    if (!card) return;
    // Level with the marker's tick, and it stays there while the words slide.
    const beside = top + dialY(this.slot + 0.5, ticks) - DIAL_CARD_HEIGHT / 2;
    const at = `${Math.round(Math.max(8, Math.min(cardFloor - DIAL_CARD_HEIGHT, beside)))}px`;
    if (card.style.top !== at) card.style.top = at;
    // The words give way first, then the date comes up.
    const { date, sides } = this.nodes;
    const dated = this.dated;
    if (date) {
      date.style.opacity = String(Math.max(0, 2 * dated - 1));
      const nearest = Math.max(0, Math.min(this.count - 1, Math.round(this.tick)));
      if (dated > 0 && entries[nearest]) setText(date, this.inputs!.date(entries[nearest].at));
    }
    for (const side of sides) side.style.opacity = dated ? String(1 - 0.7 * dated) : "";
    for (const row of main) row.style.opacity = dated ? String(Math.max(0, 1 - 2 * dated)) : "";
    const text = this.text;
    const first = Math.floor(text);
    const fill = (row: Row, index: number, y: number) => {
      const entry = entries[index];
      row.style.transform = `translateY(${y}px)`;
      if (row.dialEntry === entry && row.dataset["dialIndex"] === String(index)) return;
      row.dialEntry = entry;
      row.hidden = !entry;
      if (!entry) {
        delete row.dataset["dialIndex"];
        return;
      }
      row.dataset["dialIndex"] = String(index);
      const shown = describe(entry);
      setText(row.querySelector("[data-dial-title]"), shown.title);
      const tag = row.querySelector<HTMLElement>("[data-dial-tag]");
      if (tag) {
        tag.hidden = !shown.tag;
        setText(tag.firstElementChild ?? tag, shown.tag ?? "");
      }
      setText(row.querySelector("[data-dial-summary]"), shown.summary);
      setText(row.querySelector("[data-dial-meta]"), shown.meta);
    };
    up.forEach((row, k) => {
      const index = first - 3 + k;
      fill(row, index, DIAL_SIDE_HEIGHT + (index - text) * DIAL_ROW_HEIGHT);
    });
    main.forEach((row, k) => {
      const index = first - 1 + k;
      fill(row, index, (index - text) * DIAL_MAIN_HEIGHT);
    });
    down.forEach((row, k) => {
      const index = first + k;
      fill(row, index, (index - text - 1) * DIAL_ROW_HEIGHT);
    });
  }
}
