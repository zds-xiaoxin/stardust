import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { buildThreadOutline } from "@t3tools/shared/threadOutline";
import { useEffect, useEffectEvent, useState } from "react";

import type { TimelineEntry } from "~/session-logic";
import { orchestrationEnvironment } from "~/state/orchestration";
import { serverEnvironment } from "~/state/server";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";

import type { OutlineEntry } from "./messageDialLogic";

const CACHED_THREADS = 8;
// Returning to a thread shows its dial at once; the next read only fetches the tail.
const outlines = new Map<string, ReadonlyArray<OutlineEntry>>();

function remember(key: string, entries: ReadonlyArray<OutlineEntry>) {
  outlines.delete(key);
  outlines.set(key, entries);
  const oldest = outlines.keys().next();
  if (outlines.size > CACHED_THREADS && !oldest.done) outlines.delete(oldest.value);
}

function outlineOfLoaded(timelineEntries: ReadonlyArray<TimelineEntry>) {
  return buildThreadOutline(
    timelineEntries.flatMap((entry) => {
      if (entry.kind !== "message") return [];
      const message = entry.message;
      return [
        {
          id: message.id,
          role: message.role,
          text: message.text,
          at: message.createdAt,
          streaming: message.streaming,
          createdBy: message.createdBy,
          scheduledTaskId: message.scheduledTaskId,
          senderThreadId: message.senderThreadId,
          linkedSender: message.linkedSender,
          attachmentCount: message.attachments?.length ?? 0,
        },
      ];
    }),
  );
}

/**
 * The whole thread's outline from the server, read again from its last entry when a message
 * arrives or a run changes state. An older server has none, so the loaded messages stand in.
 */
export function useThreadOutline(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly timelineEntries: ReadonlyArray<TimelineEntry>;
  /** Changes when a run starts or settles, which is when a reply gets its conclusion. */
  readonly runRevision: string;
}): ReadonlyArray<OutlineEntry> {
  const { threadRef, timelineEntries, runRevision } = input;
  const supported =
    useAtomValue(serverEnvironment.configValueAtom(threadRef?.environmentId ?? null))
      ?.threadOutline === true;
  const read = useAtomQueryRunner(orchestrationEnvironment.threadOutline, {
    reportFailure: false,
    refresh: true,
  });
  const key = threadRef ? scopedThreadKey(threadRef) : null;
  const lastMessageId = timelineEntries.findLast(
    (entry) => entry.kind === "message" && entry.message.role === "user",
  )?.id;
  const revision = `${lastMessageId ?? ""}|${runRevision}`;
  const [remote, setRemote] = useState<{
    key: string | null;
    entries: ReadonlyArray<OutlineEntry> | null;
    failed: boolean;
  }>({ key: null, entries: null, failed: false });
  const environmentId = threadRef?.environmentId;
  const threadId = threadRef?.threadId;
  // A new message or run state changes this, and so starts the next read.
  const readKey = supported && key ? `${key}|${revision}` : null;
  const load = useEffectEvent((_readKey: string) => {
    if (!key || !environmentId || !threadId) return;
    let stale = false;
    const held = outlines.get(key);
    const afterId = held?.at(-1)?.id;
    void read({
      environmentId,
      input: { threadId, ...(afterId === undefined ? {} : { afterId }) },
    }).then((result) => {
      if (stale) return;
      if (result._tag !== "Success") {
        setRemote({ key, entries: held ?? null, failed: held === undefined });
        return;
      }
      const { complete, entries } = result.value;
      const from = held?.findIndex((entry) => entry.id === entries[0]?.id) ?? -1;
      const next =
        !complete && held && from >= 0 ? [...held.slice(0, from), ...entries] : [...entries];
      remember(key, next);
      setRemote({ key, entries: next, failed: false });
    });
    return () => {
      stale = true;
    };
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the outline from the server when the thread, its messages or its runs change
  useEffect(() => (readKey === null ? undefined : load(readKey)), [readKey]);
  const fallback = !supported || (remote.key === key && remote.failed);
  const loaded = fallback ? outlineOfLoaded(timelineEntries) : null;
  if (loaded) return loaded;
  if (key === null) return [];
  return (remote.key === key ? remote.entries : null) ?? outlines.get(key) ?? [];
}
