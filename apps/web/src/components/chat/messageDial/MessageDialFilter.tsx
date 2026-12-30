import { useLocale, useGT } from "gt-react";
import { useRef, useState } from "react";
import { outlineTitle } from "@t3tools/shared/threadOutline";

import { ChevronDownIcon, ChevronUpIcon, SearchIcon, XIcon } from "~/components/stardust-icons";
import { cn } from "~/lib/utils";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { formatShortTimestamp } from "~/timestampFormat";

import { Button } from "../../ui/button";
import {
  dialFilterRows,
  dialHighlight,
  filterRowHeight,
  isFilterChoice,
  stepFilterRow,
  type OutlineEntry,
} from "./messageDialLogic";
import { useDayName } from "./useDayName";

const OVERSCAN_PX = 160;
const LIST_PADDING = 4;
// Field, count row, footer and borders around the list.
const CHROME_HEIGHT = 108;

export function MessageDialFilter({
  entries,
  currentIndex,
  timestampFormat,
  maxHeight,
  width,
  right,
  findShortcut,
  onJump,
  onFindInThread,
  onClose,
}: {
  entries: ReadonlyArray<OutlineEntry>;
  currentIndex: number;
  timestampFormat: TimestampFormat;
  maxHeight: number;
  width: number;
  right: number;
  findShortcut: string | null;
  onJump: (entryIndex: number, messageId: string) => void;
  onFindInThread: ((query: string) => void) | undefined;
  onClose: () => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const dayName = useDayName();
  const attachmentLabel = gt("Attachment");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const rows = dialFilterRows(entries, query, expanded, attachmentLabel);
  const tops: number[] = [];
  let height = LIST_PADDING;
  for (const row of rows) {
    tops.push(height);
    height += filterRowHeight(row);
  }
  height += LIST_PADDING;
  const listHeight = Math.max(32, Math.min(height, maxHeight - CHROME_HEIGHT));
  const currentRow = rows.findIndex((row) => row.kind === "entry" && row.index === currentIndex);
  const [selectedKey, setSelectedKey] = useState<string | null>(
    () => rows[currentRow]?.key ?? null,
  );
  const selected = Math.max(
    rows.findIndex((row) => row.key === selectedKey),
    rows.findIndex(isFilterChoice),
  );
  const [scrollTop, setScrollTop] = useState(() =>
    Math.max(0, (tops[currentRow] ?? 0) - listHeight / 2 + 16),
  );
  const listRef = useRef<HTMLDivElement | null>(null);
  const attachList = (node: HTMLDivElement | null) => {
    // Once per panel: it opens with the message being read in view.
    if (node && listRef.current !== node) {
      listRef.current = node;
      node.scrollTop = scrollTop;
    }
  };
  const reveal = (at: number) => {
    const row = rows[at];
    const list = listRef.current;
    if (!list || !row) return;
    const top = tops[at]!;
    const bottom = top + filterRowHeight(row);
    if (top < list.scrollTop + LIST_PADDING) list.scrollTop = top - LIST_PADDING;
    else if (bottom > list.scrollTop + list.clientHeight)
      list.scrollTop = bottom - list.clientHeight;
  };
  const move = (direction: -1 | 1) => {
    const next = stepFilterRow(rows, selected, direction);
    setSelectedKey(rows[next]?.key ?? null);
    reveal(next);
  };
  const choose = (at: number) => {
    const row = rows[at];
    if (row?.kind === "entry") onJump(row.index, entries[row.index]!.id);
    else if (row?.kind === "report") onJump(row.index, row.id);
  };
  const choices = rows.filter(isFilterChoice);
  const chosen = rows[selected];
  const position = isFilterChoice(chosen) ? choices.indexOf(chosen) + 1 : 0;
  const marked = (text: string) => {
    const { before, match, after } = dialHighlight(text, query);
    return match ? (
      <>
        {before}
        <mark className="rounded-xs text-inherit">{match}</mark>
        {after}
      </>
    ) : (
      before
    );
  };

  return (
    <div
      role="dialog"
      aria-label={gt("Filter your messages")}
      className="dropdown-glass pointer-events-auto absolute top-2 flex flex-col overflow-hidden rounded-2xl text-popover-foreground text-sm shadow-xl shadow-black/20"
      style={{ width, maxHeight, right }}
      data-message-dial-filter
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          move(event.key === "ArrowDown" ? 1 : -1);
        } else if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          choose(selected);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (query) setQuery("");
          else onClose();
        }
      }}
    >
      <label className="mx-2 mt-2 flex h-8 shrink-0 items-center gap-2 rounded-lg bg-foreground/5 px-2 text-muted-foreground focus-within:ring-2 focus-within:ring-ring/70 focus-within:ring-inset">
        <SearchIcon className="size-3.5 shrink-0" />
        <input
          autoFocus
          className="min-w-0 flex-1 appearance-none border-0 bg-transparent! p-0 text-foreground shadow-none! outline-none"
          placeholder={gt("Filter your messages")}
          aria-label={gt("Filter your messages")}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setSelectedKey(null);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
        />
      </label>
      <div className="flex shrink-0 items-center gap-0.5 pe-2 ps-3 pt-1 text-muted-foreground text-xs">
        <span className="flex-1 truncate tabular-nums" aria-live="polite">
          {!query.trim()
            ? gt("Messages: {count}", { count: entries.length })
            : choices.length === 0
              ? gt("No matches")
              : gt("Match {position} of {total}", { total: choices.length, position })}
        </span>
        <Button
          aria-label={gt("Previous match")}
          size="icon-micro"
          variant="ghost-muted"
          onClick={() => move(-1)}
        >
          <ChevronUpIcon className="size-3.5" />
        </Button>
        <Button
          aria-label={gt("Next match")}
          size="icon-micro"
          variant="ghost-muted"
          onClick={() => move(1)}
        >
          <ChevronDownIcon className="size-3.5" />
        </Button>
        <Button aria-label={gt("Close")} size="icon-micro" variant="ghost-muted" onClick={onClose}>
          <XIcon className="size-3.5" />
        </Button>
      </div>
      <div
        ref={attachList}
        role="listbox"
        aria-label={gt("Your messages")}
        className="relative mx-1 min-h-0 overflow-y-auto overscroll-contain"
        style={{ height: listHeight }}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <div className="relative" style={{ height }}>
          {rows.map((row, at) => {
            const top = tops[at]!;
            if (top + 32 < scrollTop - OVERSCAN_PX || top > scrollTop + listHeight + OVERSCAN_PX)
              return null;
            const style = { top, height: filterRowHeight(row) };
            if (row.kind === "day" || row.kind === "replies" || row.kind === "empty")
              return (
                <div
                  key={row.key}
                  className="absolute inset-x-1 flex items-end px-2 pb-1 font-semibold text-muted-foreground text-xs"
                  style={style}
                >
                  {row.kind === "day"
                    ? dayName(row.at)
                    : row.kind === "replies"
                      ? gt("More in replies: {count}", { count: row.count })
                      : gt("Nothing found. Try another word.")}
                </div>
              );
            const entry = entries[row.index]!;
            const { title, tag } = outlineTitle(entry, attachmentLabel);
            const current = row.kind === "entry" && row.index === currentIndex;
            return (
              <div
                key={row.key}
                role="option"
                aria-selected={at === selected}
                className={cn(
                  "absolute inset-x-1 flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-2 hover:bg-foreground/5",
                  row.kind === "report" && "ps-6 text-muted-foreground",
                  current && "font-semibold",
                  at === selected && "hover:bg-transparent",
                )}
                style={style}
                onClick={() => choose(at)}
              >
                {current ? (
                  <span
                    aria-hidden
                    data-dial-current
                    className="absolute inset-y-2 left-0 w-0.5 rounded-full"
                  />
                ) : null}
                {row.kind === "report" ? (
                  <span className="min-w-0 flex-1 truncate">{marked(row.label)}</span>
                ) : (
                  <>
                    {tag && !row.inReply ? <DialTag>{tag}</DialTag> : null}
                    <span className="min-w-0 flex-1 truncate">
                      {marked(row.inReply ? entry.summary || entry.conclusion : title)}
                    </span>
                    {entry.reports.length > 0 ? (
                      <button
                        type="button"
                        tabIndex={-1}
                        className="shrink-0 rounded-md bg-foreground/5 px-1.5 py-0.5 font-normal text-muted-foreground text-xs hover:text-foreground"
                        aria-expanded={expanded.has(entry.id)}
                        aria-label={gt("Task reports: {count}", { count: entry.reports.length })}
                        onClick={(event) => {
                          event.stopPropagation();
                          const next = new Set(expanded);
                          if (!next.delete(entry.id)) next.add(entry.id);
                          setExpanded(next);
                        }}
                      >
                        +{entry.reports.length}
                      </button>
                    ) : null}
                    <span className="shrink-0 font-normal text-muted-foreground text-xs tabular-nums">
                      {formatShortTimestamp(entry.at, timestampFormat, locale)}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 overflow-hidden whitespace-nowrap border-t px-3 py-1.5 text-muted-foreground text-xs">
        <span className="truncate">{gt("↑↓ select · Enter jump · Esc close")}</span>
        {onFindInThread ? (
          <button
            type="button"
            className="shrink-0 rounded font-semibold text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => onFindInThread(query.trim())}
          >
            {gt("Search full text")}
            {findShortcut ? ` ${findShortcut}` : ""}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function DialTag({ children }: { children: string }) {
  return (
    <span className="max-w-14 shrink-0 truncate rounded border border-border px-1 font-normal text-muted-foreground text-xs">
      {children}
    </span>
  );
}
