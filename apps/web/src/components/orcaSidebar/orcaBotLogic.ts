import type { OrgBotLook } from "@t3tools/contracts";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { inboxHoldsBackgroundWork, inboxReason } from "../../workbenchInbox";
import { attentionReason, sortedAttentionThreads } from "../../sidebarInboxPresentation";

export type AutoShelfHoursOption = 0 | 24 | 48 | 72 | 168;

export const DEFAULT_AUTO_SHELF_HOURS: AutoShelfHoursOption = 48;

export const AUTO_SHELF_HOURS_OPTIONS: readonly AutoShelfHoursOption[] = [24, 48, 72, 168, 0];

export type BotAccent = "blue" | "amber" | "emerald" | "violet" | "rose";

export interface OrcaBot {
  readonly id: string;
  readonly name: string;
  readonly avatar: string;
  readonly accent: BotAccent;
  /** The picked avatar; absent or null is the automatic one. */
  readonly look?: OrgBotLook | null;
  readonly isChief?: boolean;
  readonly primaryThreadKey?: string | null;
  readonly role: string;
  readonly soul: string;
  readonly memory: string;
  readonly projectKeys: readonly string[];
  readonly keywords: readonly string[];
  readonly threadKeys: readonly string[];
  readonly excludedThreadKeys: readonly string[];
  readonly collapsed: boolean;
  readonly createdAt: string;
}

export type ThreadWorkPhase = "needs_you" | "working" | "idle" | "settled";

export interface BotThreadStats {
  readonly active: readonly EnvironmentThreadShell[];
  readonly visibleActive: readonly EnvironmentThreadShell[];
  readonly shelved: readonly EnvironmentThreadShell[];
  readonly settled: readonly EnvironmentThreadShell[];
  readonly needsYouCount: number;
  readonly workingCount: number;
  readonly hiddenActiveCount: number;
}

export interface TaskBuckets {
  readonly needsYou: readonly EnvironmentThreadShell[];
  readonly working: readonly EnvironmentThreadShell[];
  readonly doneToday: readonly EnvironmentThreadShell[];
  readonly activeIdle: readonly EnvironmentThreadShell[];
  readonly shelved: readonly EnvironmentThreadShell[];
  readonly recent: readonly EnvironmentThreadShell[];
}

const ACTIVE_RUNTIME_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function isThreadWorking(thread: EnvironmentThreadShell): boolean {
  if (thread.deletedAt || thread.archivedAt) return false;
  return (
    ACTIVE_RUNTIME_STATUSES.has(thread.runtime?.status ?? "") || inboxHoldsBackgroundWork(thread)
  );
}

export function isThreadSettledOrHidden(thread: EnvironmentThreadShell): boolean {
  return (
    Boolean(thread.deletedAt) || Boolean(thread.archivedAt) || thread.settledOverride === "settled"
  );
}

export function threadPhase(
  thread: EnvironmentThreadShell,
  localVisits: Readonly<Record<string, string>>,
  nowIso: string,
): ThreadWorkPhase {
  if (isThreadSettledOrHidden(thread)) return "settled";
  if (effectiveSnoozed(thread, { now: nowIso })) return "idle";
  const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  if (inboxReason(thread, localVisits[key]) !== null) return "needs_you";
  if (isThreadWorking(thread)) return "working";
  return "idle";
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesKeywordInTitle(titleLower: string, rawKeyword: string): boolean {
  const kw = rawKeyword.trim().toLowerCase();
  if (!kw) return false;
  if (/^[a-z0-9._-]+$/i.test(kw)) {
    const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(kw)}([^a-z0-9]|$)`, "i");
    return re.test(titleLower);
  }
  return titleLower.includes(kw);
}

export function threadBelongsToBot(
  bot: OrcaBot,
  thread: EnvironmentThreadShell,
  _projectTitleByKey: ReadonlyMap<string, string>,
): boolean {
  if (thread.deletedAt || thread.archivedAt) return false;
  if (thread.lineage.relationshipToParent === "subagent") return false;
  const tKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  if (bot.excludedThreadKeys.includes(tKey)) return false;
  if (bot.primaryThreadKey && bot.primaryThreadKey === tKey) return false;
  if (bot.isChief) return true;
  if (bot.threadKeys.includes(tKey)) return true;

  const pKey = scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId));
  if (bot.projectKeys.includes(pKey)) return true;

  if (bot.keywords.length === 0) return false;
  const titleLower = (thread.title ?? "").toLowerCase();
  return bot.keywords.some((kw) => matchesKeywordInTitle(titleLower, kw));
}

/**
 * Resolves a single owning specialist Bot for a thread (excluding the Chief Butler).
 * Priority: explicit threadKeys -> projectKeys -> whole-word title keyword.
 */
export function resolveThreadOwnerBot(
  bots: readonly OrcaBot[],
  thread: EnvironmentThreadShell,
): OrcaBot | null {
  if (thread.deletedAt || thread.archivedAt) return null;
  if (thread.lineage.relationshipToParent === "subagent") return null;
  const specialists = bots.filter((bot) => !bot.isChief);
  const tKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  const pKey = scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId));
  const titleLower = (thread.title ?? "").toLowerCase();

  for (const bot of specialists) {
    if (bot.excludedThreadKeys.includes(tKey)) continue;
    if (bot.threadKeys.includes(tKey)) return bot;
  }
  for (const bot of specialists) {
    if (bot.excludedThreadKeys.includes(tKey)) continue;
    if (bot.projectKeys.includes(pKey)) return bot;
  }
  for (const bot of specialists) {
    if (bot.excludedThreadKeys.includes(tKey)) continue;
    if (bot.keywords.some((kw) => matchesKeywordInTitle(titleLower, kw))) return bot;
  }
  return null;
}

export function threadRecencyMs(thread: EnvironmentThreadShell): number {
  const candidates = [
    thread.latestRun?.completedAt,
    thread.latestRun?.startedAt,
    thread.settledAt,
    thread.updatedAt,
    thread.createdAt,
  ];
  for (const value of candidates) {
    if (!value) continue;
    const ms = Date.parse(value);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

export function isThreadExemptFromAutoShelf(input: {
  readonly thread: EnvironmentThreadShell;
  readonly localVisits?: Readonly<Record<string, string>> | undefined;
  readonly acknowledgedErrors?: Readonly<Record<string, string>> | undefined;
}): boolean {
  const { thread } = input;
  if (isThreadWorking(thread)) return true;
  if (thread.hasPendingApprovals || thread.hasPendingUserInput) return true;
  if (thread.pinnedAt) return true;
  const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
  return attentionReason(thread, input.acknowledgedErrors ?? {}, input.localVisits?.[key]) !== null;
}

export function isThreadAutoShelved(input: {
  readonly thread: EnvironmentThreadShell;
  readonly nowIso: string;
  readonly autoShelfHours?: number | undefined;
  readonly localVisits?: Readonly<Record<string, string>> | undefined;
  readonly acknowledgedErrors?: Readonly<Record<string, string>> | undefined;
}): boolean {
  if (isThreadSettledOrHidden(input.thread)) return false;
  const hours = input.autoShelfHours ?? DEFAULT_AUTO_SHELF_HOURS;
  if (!Number.isFinite(hours) || hours <= 0) return false;
  if (isThreadExemptFromAutoShelf(input)) return false;
  const nowMs = Date.parse(input.nowIso);
  const recencyMs = threadRecencyMs(input.thread);
  if (!Number.isFinite(nowMs) || recencyMs <= 0) return false;
  return nowMs - recencyMs > hours * 60 * 60 * 1000;
}

export function classifyThreadsForBot(input: {
  readonly bot: OrcaBot;
  readonly allBots?: readonly OrcaBot[] | undefined;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly projectTitleByKey: ReadonlyMap<string, string>;
  readonly localVisits: Readonly<Record<string, string>>;
  readonly acknowledgedErrors?: Readonly<Record<string, string>> | undefined;
  readonly nowIso: string;
  readonly maxVisibleActive?: number | undefined;
  readonly autoShelfHours?: number | undefined;
}): BotThreadStats {
  const maxVisible = input.maxVisibleActive ?? 6;
  const matched = input.threads.filter((thread) => {
    if (input.bot.isChief) {
      return threadBelongsToBot(input.bot, thread, input.projectTitleByKey);
    }
    if (input.allBots && input.allBots.length > 0) {
      const owner = resolveThreadOwnerBot(input.allBots, thread);
      return owner?.id === input.bot.id;
    }
    return threadBelongsToBot(input.bot, thread, input.projectTitleByKey);
  });

  const active: EnvironmentThreadShell[] = [];
  const shelved: EnvironmentThreadShell[] = [];
  const settled: EnvironmentThreadShell[] = [];
  let needsYouCount = 0;
  let workingCount = 0;

  for (const thread of matched) {
    const phase = threadPhase(thread, input.localVisits, input.nowIso);
    if (phase === "settled") {
      settled.push(thread);
      continue;
    }
    if (
      isThreadAutoShelved({
        thread,
        nowIso: input.nowIso,
        autoShelfHours: input.autoShelfHours,
        localVisits: input.localVisits,
        acknowledgedErrors: input.acknowledgedErrors,
      })
    ) {
      shelved.push(thread);
      continue;
    }
    if (phase === "needs_you") needsYouCount += 1;
    if (phase === "working") workingCount += 1;
    active.push(thread);
  }

  const phaseRank = (thread: EnvironmentThreadShell): number => {
    const phase = threadPhase(thread, input.localVisits, input.nowIso);
    if (phase === "needs_you") return 0;
    if (phase === "working") return 1;
    return 2;
  };

  active.sort((a, b) => phaseRank(a) - phaseRank(b) || threadRecencyMs(b) - threadRecencyMs(a));
  shelved.sort((a, b) => threadRecencyMs(b) - threadRecencyMs(a));
  settled.sort((a, b) => threadRecencyMs(b) - threadRecencyMs(a));

  const visibleActive = active.slice(0, maxVisible);
  return {
    active,
    visibleActive,
    shelved,
    settled,
    needsYouCount,
    workingCount,
    hiddenActiveCount: Math.max(0, active.length - visibleActive.length),
  };
}

export function bucketAllThreads(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly acknowledgedErrors: Readonly<Record<string, string>>;
  readonly localVisits: Readonly<Record<string, string>>;
  readonly nowIso: string;
  readonly autoShelfHours?: number | undefined;
}): TaskBuckets {
  const nowMs = Date.parse(input.nowIso);
  const topLevel = input.threads.filter(
    (thread) =>
      !thread.deletedAt && !thread.archivedAt && thread.lineage.relationshipToParent !== "subagent",
  );

  const needsYou = sortedAttentionThreads(
    topLevel,
    input.acknowledgedErrors,
    input.localVisits,
  ).filter((thread) => !effectiveSnoozed(thread, { now: input.nowIso }));

  const needsYouKeys = new Set(
    needsYou.map((thread) => scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))),
  );

  const todayStr = new Date(nowMs).toDateString();
  const working: EnvironmentThreadShell[] = [];
  const doneToday: EnvironmentThreadShell[] = [];
  const activeIdle: EnvironmentThreadShell[] = [];
  const shelved: EnvironmentThreadShell[] = [];
  const recentCandidates: EnvironmentThreadShell[] = [];

  for (const thread of topLevel) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    if (needsYouKeys.has(key)) continue;
    const recency = threadRecencyMs(thread);

    if (thread.settledOverride === "settled") {
      if (thread.settledAt && new Date(thread.settledAt).toDateString() === todayStr) {
        doneToday.push(thread);
      }
      if (thread.pinnedAt || (Number.isFinite(nowMs) && nowMs - recency <= SEVEN_DAYS_MS)) {
        recentCandidates.push(thread);
      }
      continue;
    }
    if (isThreadWorking(thread)) {
      working.push(thread);
    } else if (!effectiveSnoozed(thread, { now: input.nowIso })) {
      if (
        isThreadAutoShelved({
          thread,
          nowIso: input.nowIso,
          autoShelfHours: input.autoShelfHours,
          localVisits: input.localVisits,
          acknowledgedErrors: input.acknowledgedErrors,
        })
      ) {
        shelved.push(thread);
      } else {
        activeIdle.push(thread);
      }
      if (thread.pinnedAt || (Number.isFinite(nowMs) && nowMs - recency <= SEVEN_DAYS_MS)) {
        recentCandidates.push(thread);
      }
    }
  }

  working.sort((a, b) => threadRecencyMs(b) - threadRecencyMs(a));
  doneToday.sort((a, b) => Date.parse(b.settledAt ?? "") - Date.parse(a.settledAt ?? ""));
  activeIdle.sort((a, b) => threadRecencyMs(b) - threadRecencyMs(a));
  shelved.sort((a, b) => threadRecencyMs(b) - threadRecencyMs(a));
  recentCandidates.sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinnedAt)) - Number(Boolean(a.pinnedAt));
    if (pinDiff !== 0) return pinDiff;
    return threadRecencyMs(b) - threadRecencyMs(a);
  });

  return { needsYou, working, doneToday, activeIdle, shelved, recent: recentCandidates };
}

export function buildProjectTitleMap(
  projects: readonly EnvironmentProject[],
): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const project of projects) {
    const key = scopedProjectKey(scopeProjectRef(project.environmentId, project.id));
    map.set(key, project.title);
  }
  return map;
}

export function buildBotDispatchPrompt(bot: OrcaBot, goal: string): string {
  const cleanGoal = goal.trim();
  const sections: string[] = [`[BOT: ${bot.name}]`];
  if (bot.role.trim()) sections.push(`职责：${bot.role.trim()}`);
  if (bot.soul.trim()) sections.push(`行动准则（SOUL）：\n${bot.soul.trim()}`);
  if (bot.memory.trim()) sections.push(`长期记忆（MEMORY）：\n${bot.memory.trim()}`);
  sections.push(`本轮目标：\n${cleanGoal}`);
  return sections.join("\n\n");
}

export function buildButlerBootstrapPrompt(
  bot: OrcaBot,
  snapshot: { readonly needsYouCount: number; readonly workingCount: number },
): string {
  const sections: string[] = [
    `[大管家常驻主控台 · ${bot.name}]`,
    `你现在是我的「${bot.name}」常驻主控对话。请记住以下职责、行动准则与长期记忆，后续我会直接在这里给你下达大目标，由你统筹拆解、调用子任务或派发线程并向我汇报关键卡点。`,
  ];
  if (bot.role.trim()) sections.push(`职责：${bot.role.trim()}`);
  if (bot.soul.trim()) sections.push(`行动准则（SOUL）：\n${bot.soul.trim()}`);
  if (bot.memory.trim()) sections.push(`长期记忆（MEMORY）：\n${bot.memory.trim()}`);
  sections.push(
    `当前名下态势：待我处理 ${snapshot.needsYouCount} 项，执行中 ${snapshot.workingCount} 项。先简短确认就位，等我给你布置下一步。`,
  );
  return sections.join("\n\n");
}
