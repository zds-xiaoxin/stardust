import { useWorkdeskCopy } from "../workdesk/useWorkdeskCopy";
import { isSkipped } from "../workdesk/workdeskInbox";
import { SidebarAssistantAvatar } from "../workdesk/SidebarAssistantAvatar";
import { botRoleText } from "../workdesk/botRoleText";
import { useMessages } from "gt-react";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import {
  presentThreadShell,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import type { OrgBot, ScheduledTask } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  CheckIcon,
  Clock3Icon,
  InboxIcon,
  PlusIcon,
  XIcon,
} from "~/components/stardust-icons";
import { useEffect, useState } from "react";
import { useClientSettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useThreadActions } from "../../hooks/useThreadActions";
import { cn } from "../../lib/utils";
import { useArchivedThreadSnapshots } from "../../lib/archivedThreadsState";
import { uiText } from "../../i18n";
import { useUiText } from "../../i18n/useUiText";
import { sidebarRelativeTime } from "../../sidebarInboxPresentation";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { inboxReason } from "../../workbenchInbox";
import { useWorkbenchInboxStore } from "../../workbenchInboxStore";
import { useOrgSnapshot } from "../../state/organization";
import { formatDayAwareTimestamp, formatUpcomingTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { WorkdeskAutomationCard } from "./WorkdeskAutomationCard";
import "../workdesk/workdeskStyleC.css";
import {
  bucketAllThreads,
  buildProjectTitleMap,
  classifyThreadsForBot,
  resolveThreadOwnerBot,
  type OrcaBot,
} from "./orcaBotLogic";
import { useOrcaBotStore } from "./orcaBotStore";
import { useWorkdeskStore } from "../workdesk/workdeskStore";
import { useOpenBotThread, useScheduledTasks, useWorkbenchSkills } from "../workdesk/useWorkdesk";
import { botShortState, dutyTaskId } from "../workdesk/workdeskTeamLogic";
import { legacyBotToOrgBot, sortBots } from "../organization/orgLogic";
import { AssistantAvatar, useAssistantMascotStates } from "../workdesk/AssistantAvatar";
import { useOrgCommands } from "../../state/organization";
import { toastManager } from "../ui/toast";
import { ChiefDesk } from "../workdesk/ChiefDesk";
import { OrcaBotEditorDialog } from "./OrcaBotEditorDialog";
import { AssistantSettingsDialog } from "../workdesk/AssistantSettingsDialog";
import { WorkdeskBriefing } from "../workdesk/WorkdeskBriefing";
import { WorkdeskSkillsPage } from "../workdesk/WorkdeskSkillsPage";
import { recencyMs, workThreadKey } from "../workdesk/workdeskLogic";
import { isAutomationThread, unseenAutomationResults } from "../workdesk/workdeskSidebarLogic";

const SURFACE_CARD_CLASS =
  "rounded-2xl bg-card p-4 shadow-[0_0_0_0.5px_var(--border),0_6px_20px_rgb(0_0_0/5%)] dark:shadow-[inset_0_0.5px_0_0_rgb(255_255_255/8%),0_0_0_0.5px_var(--border),0_8px_24px_rgb(0_0_0/28%)]";

const GLASS_PILL_BAR_CLASS =
  "inline-flex shrink-0 items-center gap-0.5 rounded-full bg-card/80 p-1 shadow-[0_0_0_0.5px_var(--border),0_4px_12px_rgb(0_0_0/6%)] backdrop-blur-xl";

export function OrcaCommandOverlay() {
  const text = useUiText();
  const mascotStates = useAssistantMascotStates();
  const m = useMessages();
  const { locale, choose, name: displayName, text: copyText } = useWorkdeskCopy();
  const activePanel = useOrcaBotStore((state) => state.activePanel);
  const setActivePanel = useOrcaBotStore((state) => state.setActivePanel);
  const bots = useOrcaBotStore((state) => state.bots);
  const assignThreadToBot = useOrcaBotStore((state) => state.assignThreadToBot);

  const navigate = useNavigate();
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { settleThread } = useThreadActions();
  const acknowledgedErrors = useWorkbenchInboxStore((state) => state.acknowledgedErrors);
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const nowMinute = useNowMinute();
  const nowIso = `${nowMinute}:00Z`;
  const nowMs = Date.parse(nowIso);

  const org = useOrgSnapshot();
  const openBotThread = useOpenBotThread();
  const [botFilterId, setBotFilterId] = useState<string>("all");
  const [settingsBotId, setSettingsBotId] = useState<string | null>(null);

  const createLocalBot = useOrcaBotStore((state) => state.createBot);
  const orgCommands = useOrgCommands();
  const automationsOpen = activePanel?.kind === "automations";
  const focusedAutomation = automationsOpen ? activePanel.taskId : undefined;
  const {
    tasks: userTasks,
    allTasks,
    environmentId: automationEnvironmentId,
  } = useScheduledTasks(automationsOpen);
  const [showAutomationHistory, setShowAutomationHistory] = useState(false);
  useEffect(() => {
    if (!automationsOpen || focusedAutomation) setShowAutomationHistory(false);
  }, [automationsOpen, focusedAutomation]);
  const historyEnvironmentIds =
    automationsOpen && showAutomationHistory
      ? [...new Set(projects.map((project) => project.environmentId))]
      : [];
  const automationHistory = useOlderSettledShelf({
    scopes: historyEnvironmentIds.map((environmentId) => ({ environmentId, projectIds: null })),
    expanded: historyEnvironmentIds.length > 0,
    visibleCount: Number.MAX_SAFE_INTEGER,
  });
  const archives = useArchivedThreadSnapshots(historyEnvironmentIds);
  useOlderSettledShelfGrowth(automationHistory, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- takes a dispatch failure from the sidebar to its task card after it loads
  useEffect(() => {
    if (!focusedAutomation) return;
    document
      .querySelector<HTMLElement>(
        `[data-workdesk-automation-row="task:${CSS.escape(focusedAutomation)}"]`,
      )
      ?.focus();
  }, [focusedAutomation, userTasks.length, allTasks.length]);
  const skills = useWorkbenchSkills();
  const [inboxFilter, setInboxFilter] = useState<"all" | "approval">("all");

  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "orca automation toggle",
  });
  const runTaskNow = useAtomCommand(serverEnvironment.runScheduledTaskNow, {
    label: "orca automation run now",
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Close the command overlay on Escape when no nested dialog handles it.
  useEffect(() => {
    if (!activePanel) return;
    // Captured on the window, so a popover that just closed (···) or a composer under the page
    // cannot swallow it; a dialog, menu or popover still open takes its own Escape first.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      const target = event.target as HTMLElement | null;
      // The sidebar's search field closes itself first.
      if (target?.closest("[data-workdesk-search]")) return;
      // The skills search clears its text first; a second Esc (empty field) leaves the page.
      if (
        target instanceof HTMLInputElement &&
        target.matches("[data-workdesk-skills-search]") &&
        target.value
      )
        return;
      if (
        target?.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-popup"]',
        ) ||
        document.querySelector(
          '[data-orca-command-overlay] :is([role="menu"], [role="listbox"], [data-slot="popover-popup"]), [role="dialog"][aria-modal="true"], [role="alertdialog"]',
        )
      )
        return;
      setActivePanel(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [activePanel, setActivePanel]);

  // A Bot is its own ongoing conversation now; a request for its old page opens that.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- turns a request for a Bot's page into its conversation
  useEffect(() => {
    if (activePanel?.kind !== "bot") return;
    setActivePanel(null);
    const target = activePanel.botId
      ? org.snapshot.bots.find((candidate) => candidate.id === activePanel.botId)
      : undefined;
    if (target) void openBotThread(target);
    else setActivePanel({ kind: "team" });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- runs once per request; the Bot list and opener are read when it arrives
  }, [activePanel, setActivePanel]);

  if (!activePanel || activePanel.kind === "bot") return null;

  if (activePanel.kind === "chief") {
    return <ChiefDesk key={JSON.stringify(activePanel)} panel={activePanel} />;
  }
  const projectTitleByKey = buildProjectTitleMap(projects);
  const buckets = bucketAllThreads({
    threads,
    acknowledgedErrors,
    localVisits,
    nowIso,
  });

  const openThread = (thread: EnvironmentThreadShell) => {
    setActivePanel(null);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  };

  const projectNameFor = (thread: EnvironmentThreadShell) => {
    const pKey = scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId));
    return projectTitleByKey.get(pKey) ?? "未分组项目";
  };

  const owningBotFor = (thread: EnvironmentThreadShell): OrcaBot | null =>
    resolveThreadOwnerBot(bots, thread);

  /**
   * Every page in the main column has the same header, one 44px row on the top row's line: the
   * title, the page's own actions, and a close button on the right (Esc does the same). It spans
   * the page even where the list below sits in a centred column, so the actions stay in the
   * top right corner, beside the window controls, on every width.
   */
  const renderHeader = (title: string, subtitle: string | null, extra?: React.ReactNode) => (
    <div data-workdesk-page-header="" className="flex shrink-0 flex-col px-6">
      <div className="flex h-11 w-full items-center gap-3">
        <h1
          className={cn(
            "min-w-0 truncate font-semibold text-foreground",
            automationsOpen ? "text-xl" : "text-[15px]",
          )}
        >
          {title}
        </h1>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {extra}
          <button
            type="button"
            data-workdesk-page-back=""
            aria-label={choose("返回", "Back")}
            title={choose("返回（Esc）", "Back (Esc)")}
            onClick={() => setActivePanel(null)}
            className="grid size-7 cursor-pointer place-items-center rounded-full bg-[var(--lg-chip,var(--muted))] text-muted-foreground transition-colors hover:text-foreground"
          >
            <XIcon className="size-3.5" strokeWidth={2.25} />
          </button>
        </div>
      </div>
      {subtitle ? (
        <p
          className={cn(
            "w-full pb-2 text-muted-foreground",
            automationsOpen ? "text-xs" : "text-[11px]",
          )}
        >
          {subtitle}
        </p>
      ) : null}
    </div>
  );

  const renderInbox = () => {
    const visibleItems =
      inboxFilter === "approval"
        ? buckets.needsYou.filter((t) => t.hasPendingApprovals || t.hasPendingUserInput)
        : buckets.needsYou;

    return (
      <>
        {renderHeader(
          "待我处理",
          "所有 BOT 与项目中卡住等你拍板的事项，清零即收工。",
          <div className={GLASS_PILL_BAR_CLASS}>
            <button
              type="button"
              onClick={() => setInboxFilter("all")}
              className={cn(
                "cursor-pointer whitespace-nowrap rounded-full px-3 py-1 text-xs transition-colors",
                inboxFilter === "all"
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              全部 ({buckets.needsYou.length})
            </button>
            <button
              type="button"
              onClick={() => setInboxFilter("approval")}
              className={cn(
                "cursor-pointer whitespace-nowrap rounded-full px-3 py-1 text-xs transition-colors",
                inboxFilter === "approval"
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              仅审批
            </button>
          </div>,
        )}

        <div className="flex-1 overflow-y-auto px-7 py-3">
          {visibleItems.length === 0 ? (
            <div className={cn(SURFACE_CARD_CLASS, "mx-auto max-w-xl p-7 text-center")}>
              <InboxIcon className="mx-auto size-7 text-success" weight="nav" />
              <p className="mt-3 text-sm font-semibold text-foreground">全部清零</p>
              <p className="mt-1 text-xs text-muted-foreground">
                当前没有卡住等你拍板的任务。后台有 {buckets.working.length} 个任务正在安静推进。
              </p>
              <div className="mt-4 flex justify-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setActivePanel({ kind: "tasks" })}
                >
                  查看任务总览
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setActivePanel(null)}>
                  返回会话
                </Button>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-3">
              {visibleItems.map((thread) => {
                const tKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
                const reason = inboxReason(thread, localVisits[tKey]) ?? "待处理";
                const bot = owningBotFor(thread);
                const ts = thread.latestRun?.completedAt ?? thread.updatedAt ?? thread.createdAt;
                return (
                  <div
                    key={tKey}
                    data-slot="card"
                    className={cn(SURFACE_CARD_CLASS, "flex flex-col gap-2")}
                  >
                    <div className="flex items-center gap-2">
                      <span className="size-1.5 shrink-0 rounded-full bg-warning" />
                      <span className="truncate text-sm font-semibold text-foreground">
                        {thread.title?.trim() || "未命名任务"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pl-3.5 text-xs text-muted-foreground">
                      <span>{reason}</span>
                      <span>·</span>
                      <span>{projectNameFor(thread)}</span>
                      {bot ? (
                        <>
                          <span>·</span>
                          <span>{displayName(bot)}</span>
                        </>
                      ) : null}
                      {ts ? (
                        <>
                          <span>·</span>
                          <span>{sidebarRelativeTime(ts, nowMs)}</span>
                        </>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-3.5 pt-2">
                      <div className="flex items-center gap-2">
                        <Button size="sm" onClick={() => openThread(thread)}>
                          进任务现场
                          <ArrowRightIcon className="size-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            void settleThread(scopeThreadRef(thread.environmentId, thread.id))
                          }
                        >
                          <CheckIcon className="size-3.5" />
                          标为已结
                        </Button>
                      </div>
                      {bots.length > 0 ? (
                        <select
                          aria-label="归属给 BOT"
                          value={bot?.id ?? ""}
                          onChange={(e) => {
                            if (e.target.value) assignThreadToBot(e.target.value, tKey);
                          }}
                          className="h-7 rounded-lg bg-muted/70 px-2.5 text-xs text-muted-foreground outline-none hover:text-foreground"
                        >
                          <option value="">归入 BOT…</option>
                          {bots.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </>
    );
  };

  const renderTasks = () => {
    const filterByBot = (list: readonly EnvironmentThreadShell[]) => {
      if (botFilterId === "all") return list;
      const targetBot = bots.find((b) => b.id === botFilterId);
      if (!targetBot) return list;
      const matched = classifyThreadsForBot({
        bot: targetBot,
        threads: list,
        projectTitleByKey,
        localVisits,
        nowIso,
        maxVisibleActive: 999,
      });
      return [...matched.active, ...matched.settled];
    };

    const cols = [
      {
        title: "等我拍板",
        dot: "bg-warning",
        items: filterByBot(buckets.needsYou),
        empty: "暂无等待拍板的工单",
      },
      {
        title: "执行中",
        dot: "bg-muted-foreground/50",
        items: filterByBot(buckets.working),
        empty: "当前没有正在运行的任务",
      },
      {
        title: "活跃待续 / 今日已结",
        dot: "bg-muted-foreground/30",
        items: [
          ...filterByBot(buckets.activeIdle).slice(0, 10),
          ...filterByBot(buckets.doneToday).slice(0, 8),
        ],
        empty: "今日暂无其他工单",
      },
    ];

    return (
      <>
        {renderHeader(
          "任务总览",
          "跨 BOT、跨项目横向看清所有活跃工单，不再上下滚动翻找。",
          <div className={GLASS_PILL_BAR_CLASS}>
            <button
              type="button"
              onClick={() => setBotFilterId("all")}
              className={cn(
                "cursor-pointer whitespace-nowrap rounded-full px-3 py-1 text-xs transition-colors",
                botFilterId === "all"
                  ? "bg-muted font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              全部
            </button>
            {bots.map((bot) => (
              <button
                key={bot.id}
                type="button"
                onClick={() => setBotFilterId(bot.id)}
                className={cn(
                  "cursor-pointer whitespace-nowrap rounded-full px-3 py-1 text-xs transition-colors",
                  botFilterId === bot.id
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {displayName(bot)}
              </button>
            ))}
          </div>,
        )}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto px-7 py-3 lg:grid-cols-3">
          {cols.map((col) => (
            <div
              key={col.title}
              data-slot="card"
              className={cn(SURFACE_CARD_CLASS, "flex min-h-60 flex-col")}
            >
              <div className="mb-3 flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-foreground">
                  <span className={cn("size-1.5 rounded-full", col.dot)} />
                  {col.title}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {col.items.length}
                </span>
              </div>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
                {col.items.length === 0 ? (
                  <div className="rounded-xl bg-muted/40 p-4 text-center text-xs text-muted-foreground">
                    {col.empty}
                  </div>
                ) : (
                  col.items.map((thread) => {
                    const tKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
                    const bot = owningBotFor(thread);
                    return (
                      <button
                        key={tKey}
                        type="button"
                        onClick={() => openThread(thread)}
                        className="flex cursor-pointer flex-col gap-1 rounded-xl bg-muted/55 p-3 text-left transition-colors hover:bg-muted"
                      >
                        <span className="line-clamp-2 text-xs font-medium text-foreground">
                          {thread.title?.trim() || "未命名任务"}
                        </span>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span className="truncate">{projectNameFor(thread)}</span>
                          {bot ? <span className="shrink-0">{displayName(bot)}</span> : null}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ))}
        </div>
      </>
    );
  };

  const renderAutomations = () => {
    const tasks: readonly ScheduledTask[] = [
      ...userTasks,
      ...allTasks.filter(
        (task) =>
          task.id === focusedAutomation && !userTasks.some((userTask) => userTask.id === task.id),
      ),
    ];
    const duties = org.snapshot.duties.filter((duty) => dutyTaskId(duty.id) !== focusedAutomation);
    const dutyTasks = new Map(allTasks.map((task) => [String(task.id), task]));
    const attention = (task: ScheduledTask | undefined) =>
      task?.blockedByPolicy ||
      (task?.lastRunStatus === "failed" &&
      !isSkipped(task.lastRunError) &&
      !task.lastRunError?.startsWith("等待自动重试（")
        ? task.lastRunError || text("The last run did not finish.")
        : undefined);
    const activeCount =
      tasks.filter((task) => task.enabled && !task.blockedByPolicy).length +
      duties.filter((duty) => duty.active && !dutyTasks.get(dutyTaskId(duty.id))?.blockedByPolicy)
        .length;
    const attentionCount =
      tasks.filter((task) => task.enabled && attention(task)).length +
      duties.filter((duty) => duty.active && attention(dutyTasks.get(dutyTaskId(duty.id)))).length;
    const { chief } = sortBots(org.snapshot.bots);
    const localChief = bots.find((candidate) => candidate.isChief);
    const chiefBot = chief ?? (localChief ? legacyBotToOrgBot(localChief, nowIso) : null);
    const createAutomation = () => {
      setActivePanel(null);
      void navigate({ to: "/settings/scheduled-tasks", search: { create: true } });
    };
    const findRunThread = (threadId: string | null | undefined) =>
      threads.find(
        (thread) =>
          thread.environmentId === automationEnvironmentId &&
          thread.id === threadId &&
          !thread.deletedAt,
      );
    const timeline = (enabled: boolean, next: string | null, previous: string) => {
      if (!enabled) return text("Paused");
      const upcoming = next ? uiText("Next run {time}", { time: next }) : text("Not scheduled");
      return previous === text("Not run yet") ? upcoming : `${upcoming} · ${previous}`;
    };
    const nextTime = (value: string | null | undefined) =>
      value ? formatUpcomingTimestamp(value, timestampFormat, nowMs) : null;
    const previousTime = (value: string | null | undefined) =>
      value ? formatDayAwareTimestamp(value, timestampFormat, nowMs) : null;
    const runNow = (id: ScheduledTask["id"]) =>
      automationEnvironmentId
        ? async () => {
            const result = await runTaskNow({
              environmentId: automationEnvironmentId,
              input: { id },
            });
            if (result._tag === "Success")
              toastManager.add({ type: "success", title: text("Run requested") });
          }
        : undefined;
    const boundTaskThreads = new Set(
      allTasks.flatMap((task) => (task.threadId ? [task.threadId] : [])),
    );
    const archivedRuns = archives.snapshots.flatMap(({ environmentId, snapshot }) =>
      snapshot.threads
        .filter(
          (thread) => thread.scheduledTaskId !== undefined || thread.workflowRun !== undefined,
        )
        .map((thread) => presentThreadShell(environmentId, thread)),
    );
    const results = [
      ...threads.filter(
        (thread) =>
          !thread.archivedAt &&
          !thread.deletedAt &&
          (isAutomationThread(thread) ||
            (thread.environmentId === primaryEnvironmentId && boundTaskThreads.has(thread.id)) ||
            unseenAutomationResults(thread, localVisits[workThreadKey(thread)]) > 0),
      ),
      ...archivedRuns,
    ].toSorted((left, right) => recencyMs(right) - recencyMs(left));
    return (
      <>
        {renderHeader(
          text("Automations"),
          null,
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-shelf-action=""
              onClick={() => {
                setActivePanel(null);
                void navigate({ to: "/settings/scheduled-tasks" });
              }}
            >
              {text("Advanced")}
            </button>
            <button
              type="button"
              data-shelf-action="new"
              aria-label={text("New automation")}
              onClick={createAutomation}
            >
              <PlusIcon aria-hidden className="size-3.5" />
              {uiText("Create automation")}
            </button>
          </div>,
        )}
        <div
          data-workdesk-automations=""
          className="scrollbar-gutter-both flex-1 overflow-y-auto px-6 py-3"
        >
          <div data-desk-tabs="" role="group" aria-label={text("Automations")}>
            <button
              type="button"
              data-shelf-tasks=""
              aria-pressed={!showAutomationHistory}
              onClick={() => setShowAutomationHistory(false)}
            >
              {uiText("Automation tasks")}
            </button>
            <button
              type="button"
              data-shelf-history=""
              aria-pressed={showAutomationHistory}
              onClick={() => setShowAutomationHistory(true)}
            >
              {uiText("Run history")}
            </button>
          </div>
          {!showAutomationHistory && (
            <>
              <p data-desk-count="">
                {uiText("Enabled {active} · Paused {paused}", {
                  active: activeCount,
                  paused:
                    tasks.filter((t) => !t.enabled).length + duties.filter((d) => !d.active).length,
                })}
                {attentionCount > 0 && (
                  <span> · {uiText("{count} need your attention", { count: attentionCount })}</span>
                )}
              </p>
              <div data-desk-schedules="">
                {tasks.map((task) => {
                  const error = task.enabled ? attention(task) : undefined;
                  const thread =
                    findRunThread(task.threadId) ??
                    results.find(
                      (result) =>
                        result.environmentId === automationEnvironmentId &&
                        result.source.scheduledTaskId === task.id,
                    );
                  const status = isSkipped(task.lastRunError)
                    ? "已跳过"
                    : task.lastRunError?.startsWith("等待自动重试（")
                      ? task.lastRunError
                      : {
                          never: text("Not run yet"),
                          running: text("Currently running"),
                          succeeded: text("Run complete"),
                          failed: text("Run failed"),
                        }[task.lastRunStatus];
                  return (
                    <WorkdeskAutomationCard
                      key={task.id}
                      id={`task:${task.id}`}
                      focusable={focusedAutomation === task.id}
                      title={task.title}
                      enabled={task.enabled}
                      kind={task.schedule.type}
                      state={!task.enabled ? "disabled" : error ? "failed" : "ok"}
                      attention={[previousTime(task.lastRunAt), error].filter(Boolean).join(" · ")}
                      timeline={timeline(
                        task.enabled,
                        task.schedule.type === "webhook"
                          ? text("On incoming request")
                          : nextTime(task.nextRunAt),
                        status,
                      )}
                      detail={task.enabled ? task.prompt : task.lastRunError || task.prompt}
                      onToggle={
                        automationEnvironmentId
                          ? (enabled) =>
                              setTaskEnabled({
                                environmentId: automationEnvironmentId,
                                input: { id: task.id, enabled },
                              })
                          : undefined
                      }
                      onRetry={
                        task.blockedByPolicy || task.lastRunStatus === "running"
                          ? undefined
                          : runNow(task.id)
                      }
                      openLabel={thread ? uiText("View results") : text("View task")}
                      onOpen={
                        thread
                          ? () => openThread(thread)
                          : () => {
                              setActivePanel(null);
                              void navigate({
                                to: "/settings/scheduled-tasks",
                                search: automationEnvironmentId
                                  ? { environmentId: automationEnvironmentId, taskId: task.id }
                                  : { taskId: task.id },
                              });
                            }
                      }
                    />
                  );
                })}
                {duties.map((duty) => {
                  const task = dutyTasks.get(dutyTaskId(duty.id));
                  const error = duty.active ? attention(task) : undefined;
                  const thread = findRunThread(duty.threadId);
                  const bot = org.snapshot.bots.find((candidate) => candidate.id === duty.botId);
                  return (
                    <WorkdeskAutomationCard
                      key={duty.id}
                      id={`duty:${duty.id}`}
                      title={duty.title}
                      enabled={duty.active}
                      kind={duty.schedule.type}
                      state={!duty.active ? "disabled" : error ? "failed" : "ok"}
                      attention={error}
                      timeline={timeline(
                        duty.active,
                        nextTime(task?.nextRunAt ?? duty.nextWakeAt),
                        error
                          ? text("Run failed")
                          : (previousTime(duty.lastRoundAt) ?? text("Not run yet")),
                      )}
                      detail={duty.lastRoundSummary || duty.goal}
                      onToggle={async (enabled) => {
                        const result = await orgCommands.setDutyActive(duty.id, enabled);
                        if (!result.ok)
                          toastManager.add({
                            type: "error",
                            title: text("Could not update this automation"),
                          });
                      }}
                      onRetry={
                        task && !task.blockedByPolicy && task.lastRunStatus !== "running"
                          ? runNow(task.id)
                          : undefined
                      }
                      openLabel={thread ? uiText("View results") : uiText("View assistant")}
                      onOpen={
                        thread
                          ? () => openThread(thread)
                          : bot
                            ? () => void openBotThread(bot)
                            : undefined
                      }
                    />
                  );
                })}
              </div>
            </>
          )}
          {showAutomationHistory ? (
            <section className="mx-auto mb-4 flex max-w-3xl flex-col gap-2">
              <h2 className="px-1 text-xs font-semibold text-muted-foreground">
                {uiText("Automation run results")}
              </h2>
              {results.map((thread) => {
                const key = workThreadKey(thread);
                const unread = unseenAutomationResults(thread, localVisits[key]);
                return (
                  <button
                    key={key}
                    type="button"
                    data-workdesk-automation-result={key}
                    onClick={() => openThread(thread)}
                    className={cn(
                      SURFACE_CARD_CLASS,
                      "flex cursor-pointer items-center gap-3 text-left hover:bg-accent/40",
                    )}
                  >
                    <Clock3Icon
                      className="size-4 shrink-0 text-muted-foreground"
                      strokeWidth={1.75}
                    />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                      {thread.title}
                    </span>
                    {unread > 0 ? (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {uiText("{count} new results", { count: unread })}
                      </span>
                    ) : null}
                    <ArrowRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  </button>
                );
              })}
              {automationHistory.loading || archives.isLoading ? (
                <p role="status" className="text-xs text-muted-foreground">
                  {uiText("Loading automation history…")}
                </p>
              ) : null}
              {automationHistory.failed || archives.error ? (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    automationHistory.retry();
                    archives.refresh();
                  }}
                >
                  {uiText("Retry loading automation history")}
                </Button>
              ) : null}
            </section>
          ) : null}
          {showAutomationHistory &&
            !results.length &&
            !automationHistory.loading &&
            !archives.isLoading && <p data-desk-count="">{uiText("No results yet")}</p>}
          {!showAutomationHistory && chiefBot && (
            <section data-chief-help="">
              <SidebarAssistantAvatar bot={chiefBot} state={mascotStates.get(chiefBot.id)} />
              <span>
                <strong>{uiText("Want to schedule something?")}</strong>
                <small>
                  {uiText(
                    "Tell the chief when and what to do. Review the draft before scheduling.",
                  )}
                </small>
              </span>
              <button
                type="button"
                data-shelf-action=""
                onClick={() =>
                  void openBotThread(
                    chiefBot,
                    uiText(
                      "Help me draft a recurring task. Ask about the schedule and content first.",
                    ),
                  )
                }
              >
                {uiText("Delegate to the chief")}
              </button>
            </section>
          )}
        </div>
      </>
    );
  };

  const skillChief = sortBots(org.snapshot.bots).chief;
  const renderSkills = () => (
    <>
      {renderHeader(text("Skills"), null)}
      <WorkdeskSkillsPage
        skills={skills}
        onInserted={() => setActivePanel(null)}
        help={
          skillChief && (
            <section data-chief-help="">
              <SidebarAssistantAvatar bot={skillChief} state={mascotStates.get(skillChief.id)} />
              <strong>{uiText("Still looking for the right skill?")}</strong>
              <button
                type="button"
                data-shelf-action=""
                onClick={() =>
                  void openBotThread(skillChief, uiText("Help me find a skill for this task."))
                }
              >
                {uiText("Ask chief for help")}
              </button>
            </section>
          )
        }
        environmentId={primaryEnvironmentId}
        projects={[...projectTitleByKey].map(([key, title]) => ({ key, title }))}
      />
    </>
  );

  const renderTeam = () => {
    const { chief, others } = sortBots(org.snapshot.bots);
    const settingsBot = org.snapshot.bots.find((bot) => bot.id === settingsBotId);
    const botRow = (bot: OrgBot) => (
      <div key={bot.id} className="flex items-center gap-2">
      <button
        type="button"
        data-workdesk-team-bot={bot.id}
        onClick={() => {
          setActivePanel(null);
          void openBotThread(bot);
        }}
        className="flex h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-3 text-left transition-colors hover:bg-accent/50 active:bg-accent/80"
      >
        <AssistantAvatar bot={bot} state={mascotStates.get(bot.id)} size={34} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-foreground">
            {displayName(bot)}
          </span>
          {bot.role.trim() ? (
            <span className="block truncate text-[12px] text-muted-foreground">
              {botRoleText(bot.role.trim(), m).split("\n")[0]}
            </span>
          ) : null}
        </span>
        <span
          data-workdesk-team-bot-state=""
          className="shrink-0 text-[12px] text-muted-foreground tabular-nums"
        >
          {botShortState(bot, org.snapshot, nowMs, mascotStates.get(bot.id))}
        </span>
      </button>
      <button
        type="button"
        data-workdesk-team-bot-settings={bot.id}
        aria-label={`${copyText("Configure assistant")} ${displayName(bot)}`}
        onClick={() => setSettingsBotId(bot.id)}
        className="h-7 shrink-0 cursor-pointer rounded-lg border border-border/70 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground active:bg-accent"
      >
        {copyText("Configure assistant")}
      </button>
      </div>
    );
    return (
      <>
        {renderHeader(
          choose("团队", "Team"),
          null,
          <button
            type="button"
            data-workdesk-create-bot=""
            onClick={() => setActivePanel({ kind: "team", create: true })}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-2 text-[13px] text-muted-foreground transition-colors hover:bg-[rgb(120_120_128/10%)] hover:text-foreground active:bg-[rgb(120_120_128/18%)]"
          >
            <PlusIcon className="size-3.5" strokeWidth={2} />
            {choose("新建助手", "New assistant")}
          </button>,
        )}
        <div data-workdesk-team-page="" className="flex-1 overflow-y-auto px-7 py-3">
          <div className="mx-auto flex max-w-3xl flex-col gap-1">
            {chief ? botRow(chief) : null}
            {others.map(botRow)}
          </div>
        </div>
        {settingsBot ? (
          <AssistantSettingsDialog
            key={settingsBot.id}
            bot={settingsBot}
            onClose={() => setSettingsBotId(null)}
          />
        ) : null}
        {activePanel.kind === "team" && activePanel.create ? (
          <OrcaBotEditorDialog
            open
            onOpenChange={(open) => setActivePanel({ kind: "team", create: open })}
            initialBot={null}
            projects={projects}
            onSubmit={(input, org) => {
              // The local copy shows at once; the server copy is the one Bots run from.
              const created = createLocalBot(input);
              void orgCommands
                .upsertBot({ ...legacyBotToOrgBot(created, new Date().toISOString()), ...org })
                .then((result) => {
                  if (!result.ok) return;
                  useWorkdeskStore.getState().selectBot(created.id);
                  if (created.role && created.soul) return;
                  void orgCommands.draftBot({botId: created.id, language: locale, applyOnCreate: true}).then((draft) => {
                    const local = useOrcaBotStore.getState();
                    const current = local.bots.find((b) => b.id === created.id);
                    if (draft && current && current.name === created.name && current.role === created.role && current.soul === created.soul) {
                      local.updateBot(created.id, draft);
                    }
                  });
                });
            }}
          />
        ) : null}
      </>
    );
  };

  return (
    <div
      data-orca-command-overlay=""
      data-workdesk-page={activePanel.kind}
      className="absolute inset-0 isolate z-[45] flex flex-col bg-background"
    >
      {activePanel.kind === "overview" ? (
        <>
          {renderHeader(choose("今日简报", "Daily briefing"), null)}
          <WorkdeskBriefing />
        </>
      ) : activePanel.kind === "inbox" ? (
        renderInbox()
      ) : activePanel.kind === "tasks" ? (
        renderTasks()
      ) : activePanel.kind === "skills" ? (
        renderSkills()
      ) : activePanel.kind === "team" ? (
        renderTeam()
      ) : (
        renderAutomations()
      )}
    </div>
  );
}
