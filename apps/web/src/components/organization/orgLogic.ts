import type {
  OrgBot,
  OrgBotAccent,
  OrgDecision,
  OrgDuty,
  OrgDispatchResult,
  OrgRoundStatus,
  OrgSnapshot,
  OrgWorkItem,
  OrgWorkStatus,
} from "@t3tools/contracts";
import type { BotAccent, OrcaBot } from "../orcaSidebar/orcaBotLogic";

/**
 * Pure derivations for the organization pages. Everything here reads an `OrgSnapshot` and
 * returns display data, so pages stay thin and every rule has a unit test.
 */

export function emptyOrgSnapshot(generatedAt = new Date(0).toISOString()): OrgSnapshot {
  return {
    bots: [],
    duties: [],
    workItems: [],
    decisions: [],
    rounds: [],
    usage: [],
    userUsdToday: 0,
    totalBotBudgetUsd: null,
    generatedAt,
  };
}

// ── Bots ────────────────────────────────────────────────────────────────────────────────────

const LEGACY_ACCENT: Record<BotAccent, OrgBotAccent> = {
  violet: "violet",
  blue: "blue",
  amber: "orange",
  emerald: "green",
  rose: "pink",
};

/** Bots edited in older builds live in browser storage; the server imports them once. */
export function legacyBotToOrgBot(bot: OrcaBot, nowIso: string): OrgBot {
  return {
    id: bot.id,
    name: bot.name,
    avatar: bot.avatar,
    accent: LEGACY_ACCENT[bot.accent] ?? "gray",
    ...(bot.look ? { look: bot.look } : {}),
    isChief: bot.isChief === true,
    role: bot.role,
    soul: bot.soul,
    memory: bot.memory,
    modelSelection: null,
    authority: "",
    dailyBudgetUsd: null,
    projectIds: bot.projectKeys.map((key) => key.split(":").at(-1) ?? key).filter(Boolean),
    createdAt: bot.createdAt,
    updatedAt: nowIso,
  };
}

/** The chief first, then the rest in their stored order. */
export function sortBots(bots: readonly OrgBot[]): { chief: OrgBot | null; others: OrgBot[] } {
  const chief = bots.find((bot) => bot.isChief) ?? null;
  return { chief, others: bots.filter((bot) => bot !== chief) };
}

/** "claude-opus-5-5" → "Opus 5.5", for when the provider catalog has not loaded. */
export function prettyModelSlug(slug: string): string {
  const words = slug
    .replace(/^claude-/i, "")
    .replace(/-(\d+)-(\d+)(?=$|-)/, " $1.$2")
    .split(/[-\s]+/)
    .filter(Boolean);
  return words.map((word) => (/^[a-z]/.test(word) ? word[0]!.toUpperCase() + word.slice(1) : word)).join(" ");
}

/** "星尘总管家" → "总管家", "巡检与雷达" → "巡检": the name a sub-line has room for. */
export function botShortName(bot: Pick<OrgBot, "name" | "isChief">): string {
  if (bot.isChief) return "总管家";
  const trimmed = bot.name.replace(/^星尘/, "");
  return trimmed.split(/与|和|·/)[0]?.trim() || bot.name;
}

const ACTIVE_STATUSES: ReadonlySet<OrgWorkStatus> = new Set(["queued", "running", "reviewing"]);
const WAITING_STATUSES: ReadonlySet<OrgWorkStatus> = new Set(["waiting_user", "blocked"]);

export function isActiveItem(item: OrgWorkItem): boolean {
  return ACTIVE_STATUSES.has(item.status);
}

export function openDecisions(snapshot: OrgSnapshot): OrgDecision[] {
  return snapshot.decisions.filter((decision) => decision.status === "open");
}

export interface BotStatusLine {
  readonly working: number;
  readonly waiting: number;
  /** Plain text for the sidebar row. */
  readonly parts: ReadonlyArray<{ readonly text: string; readonly tone: "muted" | "warn" }>;
}

export function botStatusLine(bot: OrgBot, snapshot: OrgSnapshot, nowMs: number): BotStatusLine {
  const working = snapshot.workItems.filter(
    (item) => item.botId === bot.id && isActiveItem(item),
  ).length;
  const decisions = openDecisions(snapshot).filter((decision) => decision.botId === bot.id);
  const waiting = decisions.length;
  const help = decisions.find((decision) => decision.kind === "help");
  if (working === 0 && help && waiting === 1) {
    return { working, waiting, parts: [{ text: "需要你帮忙", tone: "warn" }] };
  }
  if (working > 0 || waiting > 0) {
    return {
      working,
      waiting,
      parts: [
        ...(working > 0 ? [{ text: `在做 ${working}`, tone: "muted" as const }] : []),
        ...(waiting > 0 ? [{ text: `等你 ${waiting}`, tone: "warn" as const }] : []),
      ],
    };
  }
  const nextDuty = snapshot.duties
    .filter((duty) => duty.botId === bot.id && duty.active && duty.nextWakeAt)
    .toSorted((a, b) => Date.parse(a.nextWakeAt!) - Date.parse(b.nextWakeAt!))[0];
  if (nextDuty) {
    const wake = dutyWakeLabel(nextDuty, nowMs);
    const soon = Date.parse(nextDuty.nextWakeAt!) - nowMs < 24 * 3_600_000;
    return {
      working,
      waiting,
      parts: [{ text: soon ? `${wake} 醒来` : `空闲 · ${wake}`, tone: "muted" }],
    };
  }
  return { working, waiting, parts: [{ text: "空闲", tone: "muted" }] };
}

// ── Time and money ──────────────────────────────────────────────────────────────────────────

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function startOfDay(ms: number): number {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** When a duty wakes next, in the words of the sidebar: 今晚 01:00 · 每天 09:30 · 周日. */
export function dutyWakeLabel(duty: OrgDuty, nowMs: number): string {
  if (!duty.active) return "已暂停";
  const next = duty.nextWakeAt ? Date.parse(duty.nextWakeAt) : Number.NaN;
  if (Number.isFinite(next)) {
    const date = new Date(next);
    const hour = date.getHours();
    const withinDay = next - nowMs < 24 * 3_600_000 && next >= nowMs - 60_000;
    if (withinDay && (hour >= 18 || hour < 6)) return `今晚 ${hhmm(date)}`;
  }
  if (duty.schedule.type === "fixed_time") return `每天 ${duty.schedule.timeOfDay}`;
  if (Number.isFinite(next)) {
    const date = new Date(next);
    if (next - nowMs < 24 * 3_600_000) return hhmm(date);
    if (next - nowMs < 7 * 24 * 3_600_000) return WEEKDAYS[date.getDay()]!;
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  const hours = duty.schedule.everyMs / 3_600_000;
  return hours >= 24 ? `每 ${Math.round(hours / 24)} 天` : `每 ${Math.max(1, Math.round(hours))} 小时`;
}

/** $3.2 · $0.82 · $10: two decimals under a dollar, whole numbers bare. */
export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  const abs = Math.abs(value);
  if (abs === 0) return "$0";
  if (abs < 1) return `$${value.toFixed(2)}`;
  if (Number.isInteger(value)) return `$${value}`;
  return `$${value.toFixed(1)}`;
}

export function greeting(nowMs: number): string {
  const hour = new Date(nowMs).getHours();
  if (hour >= 5 && hour < 11) return "早上好";
  if (hour >= 11 && hour < 13) return "中午好";
  if (hour >= 13 && hour < 18) return "下午好";
  return "晚上好";
}

// ── Overview ────────────────────────────────────────────────────────────────────────────────

export interface AwaySummary {
  readonly done: number;
  readonly running: number;
  readonly needYou: number;
}

/** "你离开的这段时间": work finished since the last visit (or since midnight), what still runs. */
export function awaySummary(snapshot: OrgSnapshot, sinceMs: number): AwaySummary {
  return {
    done: snapshot.workItems.filter(
      (item) => item.status === "done" && Date.parse(item.updatedAt) >= sinceMs,
    ).length,
    running: snapshot.workItems.filter(isActiveItem).length,
    needYou: openDecisions(snapshot).length,
  };
}

export interface ProgressEntry {
  readonly id: string;
  readonly title: string;
  readonly sub: string;
  readonly state: "done" | "running";
  readonly threadId: string | null;
}

export interface OverviewLanes {
  readonly decide: readonly OrgDecision[];
  readonly help: readonly OrgDecision[];
  readonly progress: readonly ProgressEntry[];
}

function itemOwnerLabel(item: OrgWorkItem, botsById: ReadonlyMap<string, OrgBot>): string {
  if (item.dutyId) return "值班";
  const bot = botsById.get(item.botId);
  return bot ? botShortName(bot) : "";
}

/** The three overview lanes; progress lists results today, then what is still running. */
export function overviewLanes(snapshot: OrgSnapshot, nowMs: number, limit = 6): OverviewLanes {
  const open = openDecisions(snapshot).toSorted(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const decide = [
    ...open.filter((decision) => decision.kind === "decision"),
    ...open.filter((decision) => decision.kind === "challenge"),
  ];
  const help = open.filter((decision) => decision.kind === "help");
  const botsById = new Map(snapshot.bots.map((bot) => [bot.id, bot]));
  const today = startOfDay(nowMs);
  const done = snapshot.workItems
    .filter((item) => item.status === "done" && Date.parse(item.updatedAt) >= today)
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const running = snapshot.workItems
    .filter((item) => item.status === "running" || item.status === "reviewing")
    .toSorted((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const progress: ProgressEntry[] = [
    ...done.map((item) => ({
      id: item.id,
      title: item.title,
      sub: [itemOwnerLabel(item, botsById), item.workerLabel, item.resultSummary]
        .filter(Boolean)
        .join(" · "),
      state: "done" as const,
      threadId: item.threadId,
    })),
    ...running.map((item) => ({
      id: item.id,
      title: item.title,
      sub: [itemOwnerLabel(item, botsById), item.workerLabel, "进行中"].filter(Boolean).join(" · "),
      state: "running" as const,
      threadId: item.threadId,
    })),
  ].slice(0, limit);
  return { decide, help, progress };
}

export interface OverviewFooter {
  readonly running: number;
  readonly children: number;
  readonly spentToday: number;
  readonly budget: number | null;
}

export function overviewFooter(snapshot: OrgSnapshot): OverviewFooter {
  const running = snapshot.workItems.filter(isActiveItem);
  return {
    running: running.filter((item) => item.parentItemId === null).length,
    children: running.filter((item) => item.parentItemId !== null).length,
    spentToday: snapshot.usage.reduce((sum, row) => sum + row.usdToday, 0),
    budget: snapshot.totalBotBudgetUsd,
  };
}

/** The decision card's meta line: who raised it and how much it holds up. */
export function decisionMeta(decision: OrgDecision, snapshot: OrgSnapshot): string {
  const bot = snapshot.bots.find((candidate) => candidate.id === decision.botId);
  const who = bot ? botShortName(bot) : "Bot";
  if (decision.kind === "challenge") return `值班 · 方向质疑`;
  if (decision.kind === "help") return who;
  return decision.workItemId ? `${who} · 只卡住 1 项，其余照常` : who;
}

// ── Bot page ────────────────────────────────────────────────────────────────────────────────

export type LedgerTab = "all" | "duties" | "running" | "waiting" | "done";

export const LEDGER_TABS: ReadonlyArray<{ readonly id: LedgerTab; readonly label: string }> = [
  { id: "all", label: "全部台账" },
  { id: "duties", label: "职责" },
  { id: "running", label: "进行中" },
  { id: "waiting", label: "等你" },
  { id: "done", label: "已完成" },
];

const STATUS_ORDER: Record<OrgWorkStatus, number> = {
  running: 0,
  reviewing: 0,
  waiting_user: 1,
  blocked: 1,
  queued: 2,
  done: 3,
  cancelled: 4,
};

export interface BotLedger {
  readonly counts: Record<LedgerTab, number>;
  readonly duties: readonly OrgDuty[];
  readonly items: Record<Exclude<LedgerTab, "duties">, readonly OrgWorkItem[]>;
}

export function botLedger(snapshot: OrgSnapshot, botId: string): BotLedger {
  const ownIds = new Set(
    snapshot.workItems.filter((item) => item.botId === botId).map((item) => item.id),
  );
  // Split-off children show as 「拆成 n 个子任务」 on their parent, not as rows of their own.
  const mine = snapshot.workItems
    .filter(
      (item) =>
        item.botId === botId &&
        item.status !== "cancelled" &&
        (item.parentItemId === null || !ownIds.has(item.parentItemId)),
    )
    .toSorted(
      (a, b) =>
        STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    );
  const duties = snapshot.duties.filter((duty) => duty.botId === botId);
  const running = mine.filter(isActiveItem);
  const waiting = mine.filter((item) => WAITING_STATUSES.has(item.status));
  const done = mine.filter((item) => item.status === "done");
  const all = [...running, ...waiting, ...done.slice(0, 5)];
  return {
    counts: {
      all: running.length + waiting.length + duties.filter((duty) => duty.active).length,
      duties: duties.length,
      running: running.length,
      waiting: waiting.length,
      done: done.length,
    },
    duties,
    items: { all, running, waiting, done },
  };
}

export type PillTone = "info" | "warn" | "success" | "danger" | "muted";

export function workStatusPill(item: OrgWorkItem): { label: string; tone: PillTone } {
  const steps = item.progress ? ` · ${item.progress.done}/${item.progress.total}` : "";
  switch (item.status) {
    case "running":
      return { label: `进行中${steps}${item.progress ? " 步" : ""}`, tone: "info" };
    case "reviewing":
      return { label: "复核中", tone: "info" };
    case "queued":
      return { label: "排队中", tone: "muted" };
    case "waiting_user":
      return { label: "等你决定", tone: "warn" };
    case "blocked":
      return { label: "卡住了", tone: "danger" };
    case "done":
      return { label: item.acceptance ? "已完成 · 已验收" : "已完成", tone: "success" };
    case "cancelled":
      return { label: "已撤回", tone: "muted" };
  }
}

export function workSourceLabel(item: OrgWorkItem, snapshot: OrgSnapshot): string {
  if (item.source === "user") return "你派发";
  if (item.source === "duty") return "值班发现";
  const bot = snapshot.bots.find((candidate) => candidate.id === item.botId);
  return `${bot ? botShortName(bot) : "Bot"}提出`;
}

export function workItemSub(item: OrgWorkItem, snapshot: OrgSnapshot): string {
  if (item.status === "waiting_user") return "其余工作不受影响";
  const duty = item.dutyId ? snapshot.duties.find((candidate) => candidate.id === item.dutyId) : null;
  const children = snapshot.workItems.filter((child) => child.parentItemId === item.id).length;
  return [
    duty ? `属于：${duty.title}` : null,
    children > 0 ? `拆成 ${children} 个子任务` : null,
    item.resultSummary,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function workItemAction(item: OrgWorkItem): { label: string; tone: "warn" | "muted" } {
  if (WAITING_STATUSES.has(item.status)) return { label: "去决定", tone: "warn" };
  if (item.status === "done") return { label: "看结果", tone: "muted" };
  return { label: "打开会话", tone: "muted" };
}

export function dutyCardLine(duty: OrgDuty, nowMs: number): string {
  return [
    `${duty.schedule.type === "fixed_time" ? `每晚 ${duty.schedule.timeOfDay}` : dutyWakeLabel(duty, nowMs)} 醒来`,
    "子任务完成或你回复时也会醒",
    duty.lastRoundSummary ? `上一轮：${duty.lastRoundSummary}` : null,
    "撤销前一直有效",
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface DispatchReceipt {
  readonly kind: "task" | "duty";
  readonly kindLabel: string;
  readonly kindNote: string;
  readonly who: string;
  readonly done: string;
  readonly convertLabel: string;
}

export function dispatchReceipt(result: OrgDispatchResult, bot: OrgBot | null): DispatchReceipt {
  const duty = result.interpretedKind === "duty";
  const lead = bot ? `${botShortName(bot)}统筹` : "Bot 统筹";
  return {
    kind: result.interpretedKind,
    kindLabel: duty ? "长期职责" : "一次性任务",
    kindNote: duty ? "撤销前一直有效，按时醒来" : "做完即结束",
    who: result.workItem.workerLabel ?? `${lead} → ${result.modelLabel}`,
    done:
      result.workItem.acceptance ??
      (duty ? "每轮交「本轮状态」，结果进「成果」" : "做完交「本轮状态」，结果进「成果」"),
    convertLabel: duty ? "改成一次性任务" : "改成长期职责",
  };
}

// ── Bot thread ──────────────────────────────────────────────────────────────────────────────

export interface OrgThreadContext {
  readonly bot: OrgBot;
  readonly kind: "task" | "duty" | "chat";
  readonly title: string;
  readonly goal: string;
  readonly item: OrgWorkItem | null;
  readonly duty: OrgDuty | null;
  /** Oldest first. */
  readonly rounds: readonly OrgRoundStatus[];
  readonly decisions: readonly OrgDecision[];
  /** Work this thread started: delegated children and items a round queued. */
  readonly workItems: readonly OrgWorkItem[];
  readonly roundNumber: number;
}

/** Finds the Bot work a thread belongs to; null for the user's own threads. */
export function threadOrgContext(
  snapshot: OrgSnapshot,
  threadId: string | null | undefined,
): OrgThreadContext | null {
  if (!threadId) return null;
  const duty = snapshot.duties.find((candidate) => candidate.threadId === threadId) ?? null;
  const item =
    duty === null
      ? (snapshot.workItems.find((candidate) => candidate.threadId === threadId) ?? null)
      : null;
  const rounds = snapshot.rounds
    .filter((round) => round.threadId === threadId)
    .toSorted((a, b) => Date.parse(a.reportedAt) - Date.parse(b.reportedAt));
  const botId = duty?.botId ?? item?.botId ?? rounds[0]?.botId ?? null;
  const bot = botId ? snapshot.bots.find((candidate) => candidate.id === botId) : undefined;
  if (!bot) return null;
  const startedIds = new Set(
    rounds.flatMap((round) => round.started.flatMap((entry) => entry.workItemId ?? [])),
  );
  const workItems = snapshot.workItems.filter(
    (candidate) =>
      candidate.threadId !== threadId &&
      ((item !== null && candidate.parentItemId === item.id) ||
        (duty !== null && candidate.dutyId === duty.id) ||
        startedIds.has(candidate.id)),
  );
  const decisions = snapshot.decisions.filter(
    (decision) =>
      decision.threadId === threadId ||
      (item !== null && decision.workItemId === item.id) ||
      rounds.some((round) => round.decisionIds.includes(decision.id)),
  );
  return {
    bot,
    kind: duty ? "duty" : item ? "task" : "chat",
    title: duty?.title ?? item?.title ?? bot.name,
    goal: duty?.goal ?? item?.goal ?? "",
    item,
    duty,
    rounds,
    decisions,
    workItems,
    roundNumber: duty ? Math.max(duty.roundCount, rounds.length) : rounds.length,
  };
}

export function threadKindPill(context: OrgThreadContext): string {
  if (context.kind === "duty") {
    return context.roundNumber > 0 ? `长期职责 · 第 ${context.roundNumber} 轮` : "长期职责";
  }
  if (context.kind === "task") return "任务";
  return "商量";
}

/** The long dispatch prompt (header, rules, memory, goal) folds to one line in the timeline. */
export function isDispatchPrompt(text: string, context: OrgThreadContext | null): boolean {
  if (!context || context.goal.trim().length === 0) return false;
  const goal = context.goal.trim();
  return text.includes(goal) && text.trim().length > goal.length + 40;
}

export interface RoundCardModel {
  readonly completed: readonly string[];
  readonly started: ReadonlyArray<{ readonly title: string; readonly worker: string | null }>;
  readonly nextWake: string | null;
  readonly waitingNote: string | null;
  readonly missing: boolean;
}

export function roundCardModel(round: OrgRoundStatus, snapshot: OrgSnapshot): RoundCardModel {
  const itemsById = new Map(snapshot.workItems.map((item) => [item.id, item]));
  const started = round.started.map((entry) => {
    const item = entry.workItemId ? itemsById.get(entry.workItemId) : undefined;
    return { title: entry.title, worker: item?.workerLabel ?? null };
  });
  const waiting = round.decisionIds.filter((id) =>
    snapshot.decisions.some((decision) => decision.id === id && decision.status === "open"),
  ).length;
  return {
    completed: round.completed,
    started,
    nextWake: round.nextWake,
    waitingNote:
      waiting > 0
        ? `等你决定 ${waiting} 项，见下方。${started.length > 0 ? `不影响上面 ${started.length} 项继续` : "其余工作照常"}`
        : null,
    missing: round.missing,
  };
}

export interface ThreadStatsSegment {
  readonly runningChildren: number;
  readonly roundCost: number;
  readonly budget: number | null;
  readonly budgetLabel: string;
}

export function threadStatsSegment(context: OrgThreadContext): ThreadStatsSegment {
  const latest = context.rounds.at(-1);
  return {
    runningChildren: context.workItems.filter(isActiveItem).length,
    roundCost: latest?.costUsd ?? context.item?.costUsd ?? 0,
    budget: context.duty?.budgetUsdPerRound ?? context.bot.dailyBudgetUsd,
    budgetLabel: context.duty?.budgetUsdPerRound != null ? "职责预算" : "预算",
  };
}

// ── Usage ───────────────────────────────────────────────────────────────────────────────────

export interface OrgUsageSummary {
  readonly overnight: number;
  readonly botsToday: number;
  readonly budget: number | null;
  readonly rows: ReadonlyArray<{ readonly id: string; readonly label: string; readonly usd: number }>;
}

export function orgUsageSummary(snapshot: OrgSnapshot): OrgUsageSummary {
  const botsById = new Map(snapshot.bots.map((bot) => [bot.id, bot]));
  const botRows = snapshot.usage
    .filter((row) => row.usdToday > 0)
    .toSorted((a, b) => b.usdToday - a.usdToday)
    .map((row) => ({
      id: row.botId,
      label: botsById.get(row.botId)?.name ?? row.botId,
      usd: row.usdToday,
    }));
  return {
    overnight: snapshot.usage.reduce((sum, row) => sum + row.usdOvernight, 0),
    botsToday: snapshot.usage.reduce((sum, row) => sum + row.usdToday, 0),
    budget: snapshot.totalBotBudgetUsd,
    rows: [{ id: "user", label: "你自己的会话", usd: snapshot.userUsdToday }, ...botRows],
  };
}

export function botUsageToday(snapshot: OrgSnapshot, botId: string): number {
  return snapshot.usage.find((row) => row.botId === botId)?.usdToday ?? 0;
}
