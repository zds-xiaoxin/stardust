import { useAtomValue } from "@effect/atom-react";
import type { LegendListRef } from "@legendapp/list/react";
import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { outlineSummary, outlineTitle } from "@t3tools/shared/threadOutline";
import { useGT, useLocale } from "gt-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import { SearchIcon } from "~/components/stardust-icons";
import { shortcutLabelForCommand } from "~/keybindings";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import type { TimelineEntry } from "~/session-logic";
import { primaryServerKeybindingsAtom, serverEnvironment } from "~/state/server";
import { formatShortTimestamp } from "~/timestampFormat";

import { useChatCanvas } from "../ChatCanvasContext";
import { openThreadFindOnQuery, openThreadFind } from "../threadFindStore";
import type { TimelineViewport } from "../timelineViewport";
import { Button } from "../../ui/button";
import { DialTag, MessageDialFilter } from "./MessageDialFilter";
import {
  DIAL_TICK_STEP,
  dialEntryIndex,
  dialWheelUnits,
  isPreciseWheel,
  placeDial,
  type DialPlacement,
  type OutlineEntry,
} from "./messageDialLogic";
import { registerMessageDial, useMessageDialStore } from "./messageDialStore";
import { DIAL_CARD_HEIGHT, DIAL_MAIN_HEIGHT, DIAL_SIDE_HEIGHT, DialView } from "./messageDialView";
import { useDayName } from "./useDayName";

const OPEN_DELAY_MS = 110;
const CLOSE_DELAY_MS = 260;
const FLASH_MS = 1_600;
/** A jump that takes longer than this shows the messages again while it goes on. */
const VEIL_LIMIT_MS = 1_500;
/** Space kept above a message the dial jumped to. */
export const DIAL_TARGET_OFFSET = 24;
// Rows each window of the card holds: what it shows, and what is sliding in or out.
const SIDE_ROWS = [0, 1, 2, 3, 4] as const;
const MAIN_ROWS = [0, 1, 2] as const;
// Things that float over the chat and can be clicked; the dial goes around them.
const OBSTACLES =
  '[data-thread-details-panel="inline"]:not([inert]) [data-thread-details-card], [data-thread-find-bar], [data-preview-mini-player], .html-preview-lane';

interface MessageDialProps {
  readonly threadKey: string;
  readonly entries: ReadonlyArray<OutlineEntry>;
  /** The user message being read, or null before the list has measured. */
  readonly currentMessageId: string | null;
  readonly atEnd: boolean;
  readonly rows: ReadonlyArray<{ readonly id: string }>;
  readonly timelineEntries: ReadonlyArray<TimelineEntry>;
  readonly historyControls:
    | {
        readonly hasMoreHistory: boolean;
        readonly loading: boolean;
        readonly error: string | null;
        readonly onLoadEarlier: (throughEntryId?: string) => void;
      }
    | undefined;
  readonly listRef: RefObject<LegendListRef | null>;
  readonly viewportRef: RefObject<TimelineViewport | null>;
  readonly container: HTMLElement | null;
  readonly bottomInset: number;
  readonly timestampFormat: TimestampFormat;
}

function measurePlacement(
  container: HTMLElement,
  bottomInset: number,
  count: number,
): { placement: DialPlacement | null; width: number; height: number } {
  const bounds = container.getBoundingClientRect();
  const lane = container.querySelector<HTMLElement>("[data-timeline-root]");
  const scroller = lane?.closest<HTMLElement>(".messages-timeline-scroll") ?? null;
  // A panel slide translates the scroller; measure where the lane will rest.
  const shift = scroller ? Number.parseFloat(getComputedStyle(scroller).translate) || 0 : 0;
  const column = container.closest("[data-chat-column]") ?? container;
  const obstacles = Array.from(column.querySelectorAll<HTMLElement>(OBSTACLES)).flatMap((node) => {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0
      ? [
          {
            left: rect.left - bounds.left,
            right: rect.right - bounds.left,
            top: rect.top - bounds.top,
            bottom: rect.bottom - bounds.top,
          },
        ]
      : [];
  });
  const placement = lane
    ? placeDial({
        width: container.clientWidth,
        height: container.clientHeight,
        contentRight: lane.getBoundingClientRect().right - bounds.left - shift,
        scrollbarWidth: scroller ? (scroller.offsetWidth - scroller.clientWidth) / 2 : 0,
        bottomInset,
        obstacles,
        count,
      })
    : null;
  return { placement, width: container.clientWidth, height: container.clientHeight };
}

const samePlacement = (a: DialPlacement | null, b: DialPlacement | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.top === b.top &&
    a.right === b.right &&
    a.width === b.width &&
    a.ticks === b.ticks);

/**
 * The strip of ticks at the chat's right edge: the wheel steps through the messages a person
 * sent, the card shows the one selected and its neighbours, and a click jumps there.
 */
export function MessageDial(props: MessageDialProps) {
  const { entries, container, threadKey, historyControls, rows, timelineEntries } = props;
  const gt = useGT();
  const locale = useLocale();
  const dayName = useDayName();
  const canvas = useChatCanvas();
  const attachmentLabel = gt("Attachment");
  const count = entries.length;
  const indexById = dialEntryIndex(entries);

  const [layout, setLayout] = useState<{
    placement: DialPlacement | null;
    width: number;
    height: number;
  }>({ placement: null, width: 0, height: 0 });
  const measure = useEffectEvent(() => {
    if (!container) return;
    const next = measurePlacement(container, props.bottomInset, count);
    setLayout((current) =>
      samePlacement(current.placement, next.placement) &&
      current.width === next.width &&
      current.height === next.height
        ? current
        : next,
    );
  });
  // Cards and bars open with a slide, so one more look follows the change.
  const cardKey = JSON.stringify([
    canvas?.layout?.chat ?? null,
    canvas?.detailsCardPlacement ?? null,
    canvas?.detailsCardTopInset ?? 0,
    canvas?.previewKey ?? null,
  ]);
  const measureKey = `${cardKey}|${props.bottomInset}|${count}`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the space beside the messages when the chat, its lane or what floats over it changes size
  useLayoutEffect(() => {
    if (!container || !measureKey) return;
    const watched: Element[] = [container];
    const scroller = container.querySelector(".messages-timeline-scroll");
    if (scroller) watched.push(scroller);
    const column = container.closest("[data-chat-column]") ?? container;
    watched.push(...column.querySelectorAll(OBSTACLES));
    // oxlint-disable-next-line react/set-state-in-effect -- The space is only known after layout.
    measure();
    const stop = observeResize(watched, measure);
    const later = [120, 420].map((delay) => setTimeout(measure, delay));
    return () => {
      stop();
      later.forEach(clearTimeout);
    };
  }, [container, measureKey]);
  const { placement } = layout;
  const shown = placement !== null;
  // A panel opening or closing can move the dial twice before it settles, so it fades out
  // for the move instead of being seen to hop.
  const dialRef = useRef<HTMLDivElement | null>(null);
  const restingRight = useRef<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restarts the fade on the dial node when it moves sideways
  useLayoutEffect(() => {
    const right = placement?.right ?? null;
    const moved = restingRight.current !== null && restingRight.current !== right;
    restingRight.current = right ?? restingRight.current;
    if (moved && right !== null)
      dialRef.current?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.7 }, { opacity: 1 }], {
        duration: 420,
      });
  }, [placement?.right]);
  const narrow = layout.width > 0 && layout.width < 440;

  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState<number | null>(null);
  const [filtering, setFiltering] = useState(false);
  const [pending, setPending] = useState<{ id: string; index: number } | null>(null);

  const reading = props.currentMessageId ? indexById.get(props.currentMessageId) : undefined;
  const current = Math.min(
    count - 1,
    Math.max(0, pinned ?? (props.atEnd ? count - 1 : (reading ?? count - 1))),
  );
  const ticks = placement?.ticks ?? 0;
  const [view] = useState(() => new DialView());

  const timers = useRef<{ open?: number; close?: number }>({});
  const clearTimers = () => {
    window.clearTimeout(timers.current.open);
    window.clearTimeout(timers.current.close);
  };
  const slotAt = (clientY: number) => {
    const box = dialRef.current?.getBoundingClientRect();
    return box
      ? Math.max(0, Math.min(ticks - 1, Math.floor((clientY - box.top) / DIAL_TICK_STEP)))
      : 0;
  };
  const openAt = (slot: number) => {
    clearTimers();
    measure();
    view.openAt(slot);
    setOpen(true);
  };
  const openOnRead = () => {
    clearTimers();
    measure();
    view.openOnRead();
    setOpen(true);
  };
  const close = () => {
    clearTimers();
    view.close();
    setOpen(false);
  };
  const closeSoon = () => {
    clearTimers();
    timers.current.close = window.setTimeout(close, CLOSE_DELAY_MS);
  };

  const unsubscribeRef = useRef<(() => void) | null>(null);
  const flashRef = useRef<{ node: HTMLElement; timer: number } | null>(null);
  const endFlash = () => {
    if (!flashRef.current) return;
    window.clearTimeout(flashRef.current.timer);
    flashRef.current.node.removeAttribute("data-dial-flash");
    flashRef.current = null;
  };
  const releaseRef = useRef<() => void>(null);
  // Loading and measuring rows on the way to a far message shifts the timeline several times
  // within a few frames, so it stays hidden until the target rests, then fades in.
  const veilRef = useRef<{ node: HTMLElement; timer: number } | null>(null);
  const unveil = () => {
    const veil = veilRef.current;
    if (!veil) return;
    veilRef.current = null;
    window.clearTimeout(veil.timer);
    veil.node.style.removeProperty("opacity");
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
      veil.node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "ease-out" });
  };
  const veil = () => {
    const node = container?.querySelector<HTMLElement>(".messages-timeline-scroll");
    if (veilRef.current || !node) return;
    node.style.opacity = "0";
    veilRef.current = { node, timer: window.setTimeout(unveil, VEIL_LIMIT_MS) };
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases timers and listeners this dial holds when it unmounts
  useEffect(
    () => () => {
      window.clearTimeout(timers.current.open);
      window.clearTimeout(timers.current.close);
      window.clearTimeout(flashRef.current?.timer);
      window.clearTimeout(veilRef.current?.timer);
      veilRef.current?.node.style.removeProperty("opacity");
      unsubscribeRef.current?.();
      releaseRef.current?.();
      view.destroy();
    },
    [view],
  );

  const jump = (entryIndex: number, messageId: string) => {
    close();
    setFiltering(false);
    setPinned(entryIndex);
    const viewport = props.viewportRef.current;
    viewport?.navigate({ releasesFollow: true });
    unsubscribeRef.current?.();
    // The chosen tick stays put until the reader moves the timeline themselves.
    unsubscribeRef.current =
      viewport?.subscribe((navigation) => {
        if (navigation.source === "command" && navigation.releasesFollow) return;
        setPinned(null);
        setPending(null);
        unveil();
        unsubscribeRef.current?.();
        unsubscribeRef.current = null;
      }) ?? null;
    veil();
    setPending({ id: messageId, index: entryIndex });
  };

  const rowIndexOf = useEffectEvent((id: string) => rows.findIndex((row) => row.id === id));
  const land = useEffectEvent((rowIndex: number, id: string) => {
    const list = props.listRef.current;
    if (!list || !container) {
      unveil();
      return;
    }
    releaseRef.current?.();
    const release = props.viewportRef.current?.holdProgrammaticScroll() ?? null;
    releaseRef.current = release;
    const findRow = () =>
      container.querySelector<HTMLElement>(`[data-timeline-row-id="${CSS.escape(id)}"]`);
    // Rows measured after the first jump move the target, so it is corrected in place over
    // a few frames until it holds still.
    const settle = (frames: number, still: number) => {
      // The list is gone when the thread closed meanwhile.
      if (props.listRef.current !== list) return;
      const row = findRow();
      const scroller = list.getScrollableNode() as HTMLElement | null;
      if (!row && frames > 0) {
        // The first jump used estimated row heights and can miss a far target.
        const index = frames % 8 === 0 ? rowIndexOf(id) : -1;
        if (index >= 0)
          void list.scrollToIndex({ index, animated: false, viewOffset: DIAL_TARGET_OFFSET });
        requestAnimationFrame(() => settle(frames - 1, 0));
        return;
      }
      if (row && scroller && frames > 0) {
        const delta =
          row.getBoundingClientRect().top -
          scroller.getBoundingClientRect().top -
          DIAL_TARGET_OFFSET;
        const room = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
        const off = Math.abs(delta) > 2 && (delta < 0 ? scroller.scrollTop > 0 : room > 1);
        if (off) scroller.scrollTop += delta;
        if (off || still < 8) {
          requestAnimationFrame(() => settle(frames - 1, off ? 0 : still + 1));
          return;
        }
      }
      release?.();
      if (releaseRef.current === release) releaseRef.current = null;
      unveil();
      if (!row) return;
      endFlash();
      // The row spans the whole lane; only the message itself is marked.
      const node = row.querySelector<HTMLElement>("[data-user-message-bubble]") ?? row;
      void node.offsetWidth;
      node.setAttribute("data-dial-flash", "");
      flashRef.current = { node, timer: window.setTimeout(endFlash, FLASH_MS) };
    };
    void list
      .scrollToIndex({ index: rowIndex, animated: false, viewOffset: DIAL_TARGET_OFFSET })
      .then(() => requestAnimationFrame(() => settle(96, 0)));
  });

  const requestedRef = useRef<{ id: string; pages: Set<string> }>({ id: "", pages: new Set() });
  const rowIndex = pending ? rows.findIndex((row) => row.id === pending.id) : -1;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls to the jump target, first requesting earlier history pages until it is loaded
  useEffect(() => {
    if (!pending) return;
    if (rowIndex >= 0) {
      land(rowIndex, pending.id);
      // oxlint-disable-next-line react/set-state-in-effect -- The jump ends once the loaded row has been scrolled to.
      setPending(null);
      return;
    }
    if (timelineEntries.some((entry) => entry.id === pending.id)) return;
    if (historyControls?.loading) return;
    if (!historyControls?.hasMoreHistory) {
      unveil();
      setPending(null);
      return;
    }
    if (historyControls.error) {
      unveil();
      return;
    }
    if (requestedRef.current.id !== pending.id)
      requestedRef.current = { id: pending.id, pages: new Set() };
    const cursor = timelineEntries[0]?.id ?? "first";
    if (requestedRef.current.pages.has(cursor)) return;
    requestedRef.current.pages.add(cursor);
    historyControls.onLoadEarlier(pending.id);
  }, [pending, rowIndex, timelineEntries, historyControls]);
  const cancelJump = () => {
    requestedRef.current = { id: "", pages: new Set() };
    setPending(null);
    setPinned(null);
    unveil();
  };

  const step = (delta: number) => {
    if (!view.open) openOnRead();
    view.step(delta);
  };
  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey) return;
    event.preventDefault();
    if (event.deltaY === 0 || !placement) return;
    clearTimers();
    if (!view.open) openAt(slotAt(event.clientY));
    const precise = event.deltaMode === 0 && isPreciseWheel(event);
    view.scroll(
      dialWheelUnits({
        deltaY: event.deltaY,
        deltaMode: event.deltaMode,
        wheelDeltaY: (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY,
        precise,
      }),
      precise,
    );
  });
  // Only the dial and its card listen, so scrolling the messages costs nothing extra.
  const [attachWheel] = useState(() => (node: HTMLElement | null) => {
    if (!node) return;
    const listener = (event: WheelEvent) => onWheel(event);
    node.addEventListener("wheel", listener, { passive: false });
    return () => node.removeEventListener("wheel", listener);
  });

  const available = count >= 2 && !narrow;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tells the keyboard shortcut which threads have a dial
  useEffect(() => {
    if (available) return registerMessageDial(threadKey);
  }, [available, threadKey]);
  const restoreFocusRef = useRef<Element | null>(null);
  const showFilter = () => {
    close();
    restoreFocusRef.current = document.activeElement;
    setFiltering(true);
  };
  const hideFilter = () => {
    setFiltering(false);
    const target = restoreFocusRef.current;
    if (target instanceof HTMLElement && target.isConnected) target.focus({ preventScroll: true });
  };
  const onRequest = useEffectEvent(() => (filtering ? hideFilter() : showFilter()));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- answers the keyboard shortcut published through the dial store
  useEffect(
    () =>
      useMessageDialStore.subscribe((state, previous) => {
        if (state.request !== previous.request && state.request?.threadKey === threadKey)
          onRequest();
      }),
    [threadKey],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the filter on a press outside it
  useEffect(() => {
    if (!filtering) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest("[data-message-dial-layer]"))
        return;
      setFiltering(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [filtering]);

  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const threadRef = parseScopedThreadKey(threadKey);
  const findSupported =
    useAtomValue(serverEnvironment.configValueAtom(threadRef?.environmentId ?? null))
      ?.threadFind === true;

  const cardRef = useRef<HTMLDivElement | null>(null);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const describe = (entry: OutlineEntry) => {
    const { title, tag } = outlineTitle(entry, attachmentLabel);
    const reports =
      entry.reports.length > 0
        ? ` · ${gt("More task reports: {count}", { count: entry.reports.length })}`
        : "";
    return {
      title,
      tag,
      summary: outlineSummary(entry, title) || (tag ? gt("The result of your reply") : ""),
      meta: `${dayName(entry.at)} ${formatShortTimestamp(entry.at, props.timestampFormat, locale)}${reports}`,
    };
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands the latest messages and freshly rendered nodes to the animation, which writes them itself
  useLayoutEffect(() => {
    view.update(
      {
        entries,
        ticks,
        read: Math.max(0, current),
        top: placement?.top ?? 0,
        cardFloor: layout.height - props.bottomInset - 8,
        describe,
        // "12月24日周四" reads better with a space before the weekday.
        date: (at) => dayName(at).replace(/\u65e5(?=[\u5468\u9031\u661f])/, "$& "),
      },
      layerRef.current,
    );
  });
  const jumpTo = (index: number) => {
    const target = entries[index];
    if (target) jump(index, target.id);
  };
  const jumpFromCard = (event: { currentTarget: HTMLElement }) => {
    const index = event.currentTarget.dataset["dialIndex"];
    if (index !== undefined) jumpTo(Number(index));
  };

  if (count < 2 || narrow || (!shown && !filtering && !pending)) return null;

  // Beside the dial, so the filter opens where the hand already is.
  const filterRight =
    placement && layout.width - placement.right >= 320 ? Math.max(12, placement.right) : 12;
  return (
    <div
      ref={layerRef}
      className="pointer-events-none absolute inset-0 z-30"
      data-message-dial-layer
    >
      {placement ? (
        <div
          ref={(node) => {
            dialRef.current = node;
            return attachWheel(node);
          }}
          role="slider"
          tabIndex={0}
          aria-label={gt("Your messages")}
          aria-orientation="vertical"
          aria-valuemin={1}
          aria-valuemax={count}
          data-message-dial
          data-open={open || undefined}
          className="pointer-events-auto absolute cursor-pointer select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-inset"
          style={{
            right: placement.right,
            top: placement.top,
            width: placement.width,
            height: ticks * DIAL_TICK_STEP,
          }}
          onPointerEnter={clearTimers}
          onPointerMove={(event) => {
            const slot = slotAt(event.clientY);
            if (view.open) {
              // Only a pointer that really moved takes over from the wheel.
              if (event.movementY !== 0) view.point(slot);
              return;
            }
            window.clearTimeout(timers.current.open);
            if (event.buttons === 0 && !filtering)
              timers.current.open = window.setTimeout(() => openAt(slot), OPEN_DELAY_MS);
          }}
          onPointerLeave={closeSoon}
          onFocus={(event) => {
            if (
              event.target === event.currentTarget &&
              event.currentTarget.matches(":focus-visible")
            )
              openOnRead();
          }}
          onBlur={(event) => {
            if (!event.currentTarget.matches(":hover") && !cardRef.current?.matches(":hover"))
              close();
          }}
          onClick={(event) => {
            if (!view.open) openAt(slotAt(event.clientY));
            else jumpTo(view.index);
          }}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              step(event.key === "ArrowUp" ? -1 : 1);
            } else if (event.key === "Home" || event.key === "End") {
              step(event.key === "Home" ? -count : count);
            } else if (event.key === "Enter" || event.key === " ") {
              if (view.open) jumpTo(view.index);
              else openOnRead();
            } else if (event.key === "Escape" && open) {
              close();
            } else return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            {Array.from({ length: ticks + 2 }, (_, k) => (
              <span
                key={k}
                className="absolute inset-x-[12.5%] -top-px h-0.5 origin-center rounded-full bg-foreground opacity-0 will-change-[transform,opacity]"
                data-dial-tick
              />
            ))}
            <span
              className="absolute inset-x-[5%] top-0 h-[3px] rounded-full bg-foreground opacity-0 will-change-[transform,opacity]"
              data-dial-mark
            />
          </div>
          {open ? (
            <Button
              aria-label={gt("Filter your messages")}
              className="absolute inset-x-0 bottom-[calc(100%+22px)] mx-auto"
              size="icon-xs"
              variant="ghost-muted"
              onClick={(event) => {
                event.stopPropagation();
                showFilter();
              }}
            >
              <SearchIcon className="size-3.5" />
            </Button>
          ) : null}
          <span
            className="pointer-events-none absolute inset-x-0 bottom-[calc(100%+3px)] text-center text-muted-foreground text-xs tabular-nums"
            data-dial-before
          />
          <span
            className="pointer-events-none absolute inset-x-0 top-[calc(100%+3px)] text-center text-muted-foreground text-xs tabular-nums"
            data-dial-after
          />
        </div>
      ) : null}
      {placement ? (
        <div
          ref={(node) => {
            cardRef.current = node;
            return attachWheel(node);
          }}
          className={cn(
            "dropdown-glass absolute select-none overflow-hidden rounded-2xl text-popover-foreground text-sm shadow-xl shadow-black/20 transition-[opacity,visibility] duration-150 motion-reduce:transition-none",
            open ? "pointer-events-auto" : "invisible opacity-0",
          )}
          style={{
            right: placement.right + placement.width + 8,
            width: Math.min(400, layout.width - placement.right - placement.width - 24),
            height: DIAL_CARD_HEIGHT,
          }}
          data-message-dial-card
          onPointerEnter={clearTimers}
          onPointerLeave={closeSoon}
        >
          <div
            data-dial-side
            className="absolute inset-x-1.5 top-1 overflow-hidden [mask-image:linear-gradient(transparent_-30%,#000_75%,#000_calc(100%-8px),transparent_calc(100%-1px))]"
            style={{ height: DIAL_SIDE_HEIGHT }}
          >
            {SIDE_ROWS.map((row) => (
              <button
                key={row}
                type="button"
                tabIndex={-1}
                className="absolute inset-x-0 top-0 flex h-7 items-center rounded-lg px-2.5 text-left opacity-70 will-change-transform hover:bg-foreground/5 hover:opacity-100"
                onClick={jumpFromCard}
                data-dial-up
              >
                <span className="min-w-0 flex-1 truncate" data-dial-title />
              </button>
            ))}
          </div>
          <div
            className="absolute inset-x-1.5 overflow-hidden rounded-xl bg-foreground/5"
            style={{ top: DIAL_SIDE_HEIGHT + 4, height: DIAL_MAIN_HEIGHT }}
          >
            {/* Half lines fade out before the edge, inside the padding a resting row keeps clear. */}
            <div className="absolute inset-0 [mask-image:linear-gradient(transparent_2px,#000_9px,#000_calc(100%-9px),transparent_calc(100%-2px))]">
              {MAIN_ROWS.map((row) => (
                <button
                  key={row}
                  type="button"
                  tabIndex={-1}
                  className="absolute inset-x-0 top-0 flex flex-col justify-center px-2.5 text-left will-change-transform"
                  style={{ height: DIAL_MAIN_HEIGHT }}
                  onClick={jumpFromCard}
                  data-dial-main
                >
                  <span className="flex w-full items-center gap-1.5 font-semibold">
                    <span className="flex shrink-0" data-dial-tag hidden>
                      <DialTag> </DialTag>
                    </span>
                    <span className="min-w-0 flex-1 truncate" data-dial-title />
                  </span>
                  <span
                    className="mt-0.5 line-clamp-2 text-muted-foreground text-xs leading-4"
                    data-dial-summary
                  />
                  <span
                    className="mt-0.5 w-full truncate text-muted-foreground text-xs leading-4"
                    data-dial-meta
                  />
                </button>
              ))}
            </div>
            <div
              className="pointer-events-none absolute inset-0 flex items-center justify-center font-semibold text-xl tabular-nums opacity-0"
              data-dial-date
              aria-hidden
            />
          </div>
          <div
            data-dial-side
            className="absolute inset-x-1.5 bottom-1 overflow-hidden [mask-image:linear-gradient(transparent_1px,#000_8px,#000_25%,transparent_130%)]"
            style={{ height: DIAL_SIDE_HEIGHT }}
          >
            {SIDE_ROWS.map((row) => (
              <button
                key={row}
                type="button"
                tabIndex={-1}
                className="absolute inset-x-0 top-0 flex h-7 items-center rounded-lg px-2.5 text-left opacity-70 will-change-transform hover:bg-foreground/5 hover:opacity-100"
                onClick={jumpFromCard}
                data-dial-down
              >
                <span className="min-w-0 flex-1 truncate" data-dial-title />
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {pending && historyControls ? (
        <div
          role="status"
          className="dropdown-glass pointer-events-auto absolute top-2 left-1/2 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full py-1 pe-1 ps-3 text-popover-foreground text-xs shadow-lg"
          data-message-dial-loading
        >
          {historyControls.error
            ? gt("Could not load earlier messages")
            : gt("Loading earlier messages…")}
          {historyControls.error ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                requestedRef.current = { id: "", pages: new Set() };
                historyControls.onLoadEarlier(pending.id);
              }}
            >
              {gt("Retry")}
            </Button>
          ) : null}
          <Button size="xs" variant="ghost-muted" onClick={cancelJump}>
            {gt("Cancel")}
          </Button>
        </div>
      ) : null}
      {filtering ? (
        <MessageDialFilter
          entries={entries}
          currentIndex={current}
          timestampFormat={props.timestampFormat}
          maxHeight={Math.max(160, layout.height - props.bottomInset - 16)}
          width={Math.min(400, layout.width - filterRight - 12)}
          right={filterRight}
          findShortcut={shortcutLabelForCommand(keybindings, "chat.find")}
          onJump={jump}
          onFindInThread={
            findSupported
              ? (query) => {
                  setFiltering(false);
                  if (query) openThreadFindOnQuery(threadKey, { query });
                  else openThreadFind(threadKey);
                }
              : undefined
          }
          onClose={hideFilter}
        />
      ) : null}
    </div>
  );
}
