import { EnvironmentId, MessageId } from "@t3tools/contracts";
import { type LegendListRef } from "@legendapp/list/react";
import { createRef, useState, type ComponentProps } from "react";
import { describe, expect, it, onTestFinished, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { act, fakeTimers, render } from "../../../../test/render";
import { MessagesTimeline } from "../MessagesTimeline";
import { toggleMessageDialFilter } from "./messageDialStore";

const server = vi.hoisted(() => ({ outline: null as unknown }));
vi.mock(import("./useThreadOutline"), async (original) => {
  const actual = await original();
  return {
    useThreadOutline: ((input) => {
      const loaded = actual.useThreadOutline(input);
      return server.outline ?? loaded;
    }) as typeof actual.useThreadOutline,
  };
});

const wholeOutline = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    id: MessageId.make(`user-${at}`),
    at: CREATED_AT,
    words: `第 ${at} 个需求要处理一下`,
    conclusion: `第 ${at} 个做完了`,
    summary: `结论：第 ${at} 个做完了。`,
    reports: [],
  }));

type TimelineProps = ComponentProps<typeof MessagesTimeline>;
type Entry = TimelineProps["timelineEntries"][number];
const CREATED_AT = "2026-12-30T10:00:00.000Z";

function message(id: string, role: "user" | "assistant", text: string): Entry {
  return {
    id,
    kind: "message",
    createdAt: CREATED_AT,
    message: {
      id: MessageId.make(id),
      role,
      text,
      runId: null,
      createdAt: CREATED_AT,
      updatedAt: CREATED_AT,
      streaming: false,
    },
  };
}

const turns = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, offset) => {
    const at = from + offset;
    return [
      message(`user-${at}`, "user", `第 ${at} 个需求要处理一下`),
      message(`reply-${at}`, "assistant", `结论：第 ${at} 个做完了。\n\n${"细节。\n\n".repeat(6)}`),
    ];
  }).flat();

const threadKey = () => `environment-local:thread-${Math.random().toString(36).slice(2)}`;

function baseProps(): Omit<TimelineProps, "timelineEntries"> {
  return {
    isWorking: false,
    listRef: createRef<LegendListRef | null>(),
    latestRun: null,
    turnDiffSummaries: [],
    runs: [],
    routeThreadKey: threadKey(),
    onOpenThread: () => {},
    onForkFromRun: async () => {},
    supportsConversationRollback: false,
    onRevertToTurnCount: () => {},
    isRevertingCheckpoint: false,
    onImageExpand: () => {},
    activeThreadEnvironmentId: EnvironmentId.make("environment-local"),
    markdownCwd: undefined,
    resolvedTheme: "light",
    timestampFormat: "locale",
    workspaceRoot: undefined,
    anchorMessageId: null,
    onAnchorReady: () => {},
    onAnchorSizeChanged: () => {},
    contentInsetEndAdjustment: 0,
    emptyPlaceholderInset: 0,
    liveFollowEnabled: false,
    onIsAtEndChange: () => {},
  };
}

async function show(element: React.ReactElement, width = 1000) {
  const container = document.createElement("div");
  container.style.cssText = `height: 700px; width: ${width}px; display: flex; flex-direction: column;`;
  const screen = await render(element, { container });
  const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
    container.querySelector<T>(selector);
  return Object.assign(screen, { container, find });
}

const dialOf = (screen: Awaited<ReturnType<typeof show>>) =>
  vi.waitFor(() => {
    const dial = screen.find("[data-message-dial]");
    expect(dial).not.toBeNull();
    return dial!;
  });

const wheel = (node: HTMLElement, deltaY: number) =>
  act(() => {
    const box = node.getBoundingClientRect();
    const event = new WheelEvent("wheel", {
      deltaY,
      // The pointer rests at the foot of the strip, on the tick for the newest message.
      clientY: box.bottom - 2,
      bubbles: true,
      cancelable: true,
    });
    // Chrome reports a mouse notch as a multiple of 120 unrelated to deltaY.
    Object.defineProperty(event, "wheelDeltaY", { value: -Math.sign(deltaY) * 120 });
    node.dispatchEvent(event);
  });

const selected = (dial: HTMLElement) => Number(dial.getAttribute("aria-valuenow"));
const rowTop = (screen: Awaited<ReturnType<typeof show>>, id: string) => {
  const row = screen.find(`[data-timeline-row-id="${id}"]`);
  return row
    ? row.getBoundingClientRect().top -
        row.closest(".messages-timeline-scroll")!.getBoundingClientRect().top
    : null;
};

describe("MessageDial", () => {
  it("steps with the wheel without moving the messages, then jumps from the card", async () => {
    const props = baseProps();
    await using screen = await show(<MessagesTimeline {...props} timelineEntries={turns(0, 30)} />);
    const dial = await dialOf(screen);
    const viewport = props.listRef.current!.getScrollableNode()!;
    await vi.waitFor(() => expect(selected(dial)).toBe(30));
    const scrollTop = viewport.scrollTop;

    await wheel(dial, -100);
    await wheel(dial, -100);
    expect(selected(dial)).toBe(28);
    expect(viewport.scrollTop).toBe(scrollTop);
    const card = screen.find("[data-message-dial-card]")!;
    const main = () =>
      Array.from(card.querySelectorAll<HTMLElement>("[data-dial-main]")).find(
        (node) => node.style.transform === "translateY(0px)",
      );
    await vi.waitFor(() => expect(main()?.textContent).toContain("第 27 个需求要处理一下"));

    await act(() => main()!.click());
    await vi.waitFor(() => expect(rowTop(screen, "user-27")).toBeCloseTo(24, -1));
    await vi.waitFor(() =>
      expect(
        screen.find('[data-timeline-row-id="user-27"] [data-user-message-bubble][data-dial-flash]'),
      ).not.toBeNull(),
    );
    // The timeline is hidden only while the jump is on its way.
    expect(viewport.style.opacity).toBe("");
    expect(selected(dial)).toBe(28);
  });

  it("slides the ticks, not the card, and only counts what is left to read", async () => {
    await using screen = await show(
      <MessagesTimeline {...baseProps()} timelineEntries={turns(0, 60)} />,
    );
    const dial = await dialOf(screen);
    await vi.waitFor(() => expect(selected(dial)).toBe(60));
    const card = screen.find("[data-message-dial-card]")!;
    await wheel(dial, -100);
    const top = card.style.top;
    for (let notch = 0; notch < 9; notch++) await wheel(dial, -100);
    expect(selected(dial)).toBe(50);
    expect(screen.find("[data-dial-before]")!.textContent).toBe("49");
    expect(screen.find("[data-dial-after]")!.textContent).toBe("10");
    expect(card.style.top).toBe(top);
    expect(card.offsetHeight).toBe(264);
  });

  it("shows the date large only while the wheel keeps running fast", async () => {
    await using screen = await show(
      <MessagesTimeline {...baseProps()} timelineEntries={turns(0, 300)} />,
    );
    const dial = await dialOf(screen);
    await vi.waitFor(() => expect(selected(dial)).toBe(300));
    const date = screen.find("[data-dial-date]")!;
    let peak = 0;
    using _timers = fakeTimers();
    // A fast notched wheel, one event a frame.
    const scroll = async (events: number) => {
      for (let event = 0; event < events; event++) {
        dial.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -240,
            clientY: dial.getBoundingClientRect().bottom - 2,
            bubbles: true,
            cancelable: true,
          }),
        );
        await vi.advanceTimersByTimeAsync(16);
        peak = Math.max(peak, Number(date.style.opacity));
      }
    };
    await act(() => scroll(2));
    expect(peak).toBe(0);
    await act(() => scroll(50));
    expect(peak).toBeGreaterThan(0.5);
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    expect(date.style.opacity).toBe("0");
  });

  it("gives a short thread one still tick per message and moves the marker", async () => {
    await using screen = await show(
      <MessagesTimeline {...baseProps()} timelineEntries={turns(0, 5)} />,
    );
    const dial = await dialOf(screen);
    await vi.waitFor(() => expect(selected(dial)).toBe(5));
    const ticks = () =>
      Array.from(dial.querySelectorAll<HTMLElement>("[data-dial-tick]")).slice(0, 5);
    const at = () => ticks().map((node) => node.style.transform.split(" scaleX")[0]);
    const resting = at();
    const mark = dial.querySelector<HTMLElement>("[data-dial-mark]")!;
    await wheel(dial, -100);
    const marked = mark.style.transform;
    await wheel(dial, -100);
    await vi.waitFor(() => expect(mark.style.transform).not.toBe(marked));
    expect(at()).toEqual(resting);
    expect(selected(dial)).toBe(3);
  });

  it("pages back to a message that is not loaded, then stays on it", async () => {
    server.outline = wholeOutline(30);
    onTestFinished(() => {
      server.outline = null;
    });
    const props = baseProps();
    const requests: Array<string | undefined> = [];
    function Paged() {
      const [from, setFrom] = useState(20);
      return (
        <MessagesTimeline
          {...props}
          timelineEntries={turns(from, 30)}
          historyControls={{
            hasMoreHistory: from > 0,
            loading: false,
            error: null,
            onLoadEarlier: (through) => {
              requests.push(through);
              setTimeout(() => setFrom((value) => Math.max(0, value - 8)), 30);
            },
          }}
        />
      );
    }
    await using screen = await show(<Paged />);
    const dial = await dialOf(screen);
    await vi.waitFor(() => expect(selected(dial)).toBe(30));
    dial.focus();
    await userEvent.keyboard("{Home}{Enter}{Enter}");
    // The first message cannot be scrolled any lower than the top of the thread.
    await vi.waitFor(() => expect(rowTop(screen, "user-0")).toBeGreaterThanOrEqual(0), {
      timeout: 5_000,
    });
    expect(rowTop(screen, "user-0")).toBeLessThanOrEqual(30);
    expect(props.listRef.current!.getScrollableNode()!.scrollTop).toBeLessThan(60);
    // One request per page, each naming the target.
    expect(requests).toEqual(["user-0", "user-0", "user-0"]);
    expect(selected(dial)).toBe(1);
    expect(screen.find("[data-message-dial-loading]")).toBeNull();
  });

  it("stops asking for pages once the jump is cancelled", async () => {
    server.outline = wholeOutline(30);
    onTestFinished(() => {
      server.outline = null;
    });
    const onLoadEarlier = vi.fn();
    const props = baseProps();
    await using screen = await show(
      <MessagesTimeline
        {...props}
        timelineEntries={turns(20, 30)}
        historyControls={{ hasMoreHistory: true, loading: false, error: null, onLoadEarlier }}
      />,
    );
    const dial = await dialOf(screen);
    dial.focus();
    await userEvent.keyboard("{Home}{Enter}{Enter}");
    const loading = await vi.waitFor(() => {
      const found = screen.find("[data-message-dial-loading]");
      expect(found).not.toBeNull();
      return found!;
    });
    const viewport = props.listRef.current!.getScrollableNode()!;
    const scrollTop = viewport.scrollTop;
    await act(() => loading.querySelector("button")!.click());
    expect(screen.find("[data-message-dial-loading]")).toBeNull();
    expect(onLoadEarlier).toHaveBeenCalledTimes(1);
    expect(viewport.scrollTop).toBe(scrollTop);
  });

  it("filters from the shortcut, jumps with Enter and gives focus back", async () => {
    const props = baseProps();
    await using screen = await show(
      <>
        <textarea aria-label="composer" defaultValue="草稿" />
        <MessagesTimeline {...props} timelineEntries={turns(0, 30)} />
      </>,
    );
    await dialOf(screen);
    const composer = screen.find<HTMLTextAreaElement>("textarea")!;
    composer.focus();
    await vi.waitFor(() =>
      expect(act(() => toggleMessageDialFilter(props.routeThreadKey))).resolves.toBe(true),
    );
    const input = await vi.waitFor(() => {
      const found = screen.find<HTMLInputElement>("[data-message-dial-filter] input");
      expect(document.activeElement).toBe(found);
      return found!;
    });
    await userEvent.type(input, "第 3 个");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(rowTop(screen, "user-3")).toBeCloseTo(24, -1));
    expect(screen.find("[data-message-dial-filter]")).toBeNull();
    expect(composer.value).toBe("草稿");
  });

  it("closes the filter with Escape and returns focus", async () => {
    const props = baseProps();
    await using screen = await show(
      <>
        <textarea aria-label="composer" />
        <MessagesTimeline {...props} timelineEntries={turns(0, 5)} />
      </>,
    );
    await dialOf(screen);
    const composer = screen.find<HTMLTextAreaElement>("textarea")!;
    composer.focus();
    await vi.waitFor(() =>
      expect(act(() => toggleMessageDialFilter(props.routeThreadKey))).resolves.toBe(true),
    );
    await vi.waitFor(() => expect(document.activeElement).not.toBe(composer));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(document.activeElement).toBe(composer));
  });

  it("is absent with one turn and in a chat narrower than 440px", async () => {
    await using single = await show(
      <MessagesTimeline {...baseProps()} timelineEntries={turns(0, 1)} />,
    );
    await using narrow = await show(
      <MessagesTimeline {...baseProps()} timelineEntries={turns(0, 8)} />,
      420,
    );
    await vi.waitFor(() => expect(narrow.find("[data-timeline-row-id]")).not.toBeNull());
    expect(single.find("[data-message-dial]")).toBeNull();
    expect(narrow.find("[data-message-dial]")).toBeNull();
  });

  it.each([480, 640, 900])("never covers the message column at %ipx", async (width) => {
    await using screen = await show(
      <div data-chat-canvas style={{ display: "flex", flexDirection: "column", height: 700 }}>
        <MessagesTimeline {...baseProps()} timelineEntries={turns(0, 8)} />
      </div>,
      width,
    );
    const dial = await dialOf(screen);
    expect(dial.getBoundingClientRect().left).toBeGreaterThanOrEqual(
      screen.find("[data-timeline-root]")!.getBoundingClientRect().right,
    );
  });
});
