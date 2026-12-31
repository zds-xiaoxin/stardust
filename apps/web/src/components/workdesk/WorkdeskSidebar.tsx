import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { useScratchProject } from "../../hooks/useScratchProject";
import { localizedReason } from "./workdeskInbox";
import { openMobileConnect, hasMobileConnect } from "./MobileConnectDialog";
import {
  Smartphone,
  RefreshCw,
  Sparkles,
  Gauge,
  Settings,
  Ellipsis,
  type LucideIcon,
} from "lucide-react";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  ThreadId,
  type EnvironmentId,
  type OrgBot,
  type ProjectId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import * as DateTime from "effect/DateTime";
import { Atom } from "effect/reactivity";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import {
  ArchiveIcon,
  BotIcon,
  ChartNoAxesColumnIcon,
  ChevronRightIcon,
  FilterIcon,
  GitBranchIcon,
  LayersIcon,
  EllipsisIcon,
  FolderIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  Trash2Icon,
  SquarePenIcon,
} from "~/components/stardust-icons";
import { useGT } from "gt-react";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { workdeskNewThreadShortcut } from "../../keybindings";
import { useWorkdeskCopy } from "./useWorkdeskCopy";
import { useTaskBoard } from "../../taskBoard";
import { failureBrief } from "./workdeskInbox";
import {
  memo,
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { openCommandPalette } from "../../commandPaletteBus";
import { isElectron } from "../../env";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import { platformProfile } from "../../lib/PlatformProfile";
import { MOTION } from "../../lib/workbenchMotion";
import { cn, isMacPlatform } from "../../lib/utils";
import { readThreadShell, useProjects, useVisibleThreadShells } from "../../state/entities";
import { liveShellEnvironmentIdsAtom } from "../../state/shell";
import { useIssuesSupported, usePullRequestsSupported } from "../../state/environments";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";
import { useLegacyBotImport, useOrgSnapshot } from "../../state/organization";
import { useComposerDraftStore } from "../../composerDraftStore";
import { readLocalApi } from "../../localApi";
import { useThreadActions } from "../../hooks/useThreadActions";
import { environmentPresentations } from "../../state/presentation";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { toastManager } from "../ui/toast";
import { buildThreadRouteParams, resolveThreadRouteTarget } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { useWorkbenchMode } from "../../workbenchMode";
import { readIssueListPreferences } from "../issue/issueListPreferences";
import { IssueGlyph } from "../issue/issuePresentation";
import { buildProjectTitleMap } from "../orcaSidebar/orcaBotLogic";
import { useOrcaBotStore, type OrcaCommandPanel } from "../orcaSidebar/orcaBotStore";
import { formatUsd, sortBots } from "../organization/orgLogic";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import { StardustMark } from "../sidebar/StardustMark";
import { createQuotaAccountsSelector } from "../usage/quotaTopbarModel";
import { WorkbenchDisclosure } from "../sidebar/WorkbenchDisclosure";
import type { SidebarRouteReveal } from "../sidebar/routeReveal";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarTrigger, useSidebarMobileActions } from "../ui/sidebar";
import { WORKDESK_ICON } from "./WorkdeskPanelChrome";
import {
  isWorking,
  groupRowsByProject,
  isStale,
  recencyMs,
  relativeTimeZh,
  sidebarActivityTime,
  STALE_AFTER_MS,
  workThreadKey,
  type JudgmentEntry,
  type WorkRow,
} from "./workdeskLogic";
import {
  focusComposerSoon,
  leaveWorkbenchOverlays,
  openChiefDesk,
  registerWorkbenchNewSession,
  routeHasComposer,
} from "./workdeskActions";
import {
  useBotThreadOwners,
  useSidebarInbox,
  useOpenInboxEntry,
  useOpenBotThread,
  useOpenWorkThread,
} from "./useWorkdesk";
import { useWorkdeskStore } from "./workdeskStore";
import {
  rowStatusView,
  attentionStatus,
  automationRailBadge,
  PROJECT_THREAD_LIMIT,
  projectSidebarRows,
  sidebarQuotaPercentages,
  splitSidebarRows,
  unseenAutomationResults,
} from "./workdeskSidebarLogic";
import { useAssistantMascotStates } from "./AssistantAvatar";
import { SidebarAssistantAvatar } from "./SidebarAssistantAvatar";
import {
  ALL_TASKS_SLOT,
  assistantSlot,
  childSlot,
  pickSidebarSelection,
  type SidebarOpen,
  type SidebarSlot,
} from "./sidebarSelection";
import "./workdeskGrid.css";
import { StarActivity } from "../StarActivity";
import { behindWork, recentlyDone } from "./assistantMascotState";
import { createBeat, createProgressReader } from "./progressBeat";
import {
  DOT_REST,
  playSidebarBeat,
  settleSidebarMotion,
  stopSidebarMotion,
} from "./sidebarBeatMotion";
import { observeVisibleAnimation } from "../../lib/visibleAnimation";
import "./workdeskGlass.css";
import "./workdeskSidebar.css";
import "./workdeskColumns.css";
import "./deskTools.css";

const ROW = "flex h-[26px] min-w-0 flex-1 cursor-pointer items-center text-left";
const NO_CHILDREN: readonly EnvironmentThreadShell[] = [];
const NONE_WORKING: ReadonlySet<string> = new Set();
const WorkdeskThreadRow = memo(function WorkdeskThreadRow({
  thread,
  rowKey,
  judgment,
  status: sourceStatus,
  recency,
  stale,
  children,
  unfinishedChildren,
  nowMs,
  busy: atWork,
  working,
  current: isCurrent,
  activeChildKey: activeThreadKey,
  expanded,
  renaming,
  openThreadRef,
  openRowMenu,
  commitRename,
  cancelRename,
  toggleRow,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly rowKey: string;
  readonly judgment?: JudgmentEntry | undefined;
  readonly status: Parameters<typeof rowStatusView>[0];
  readonly recency: number;
  readonly stale: boolean;
  readonly children: readonly EnvironmentThreadShell[];
  readonly unfinishedChildren: readonly EnvironmentThreadShell[];
  readonly nowMs: number;
  /** Something runs on this conversation, its subtasks or the work it handed out. */
  readonly busy: boolean;
  /** For the subtask lines; empty while they are folded away. */
  readonly working: ReadonlySet<string>;
  readonly current: boolean;
  readonly activeChildKey: string | null;
  readonly expanded: boolean;
  readonly renaming: { readonly title: string; readonly at: number } | null;
  readonly openThreadRef: (environmentId: string, threadId: string) => void;
  readonly openRowMenu: (
    thread: EnvironmentThreadShell,
    key: string,
    position: { x: number; y: number },
    action?: "archive" | "delete",
  ) => Promise<void>;
  readonly commitRename: (thread: EnvironmentThreadShell, title: string) => Promise<void>;
  readonly cancelRename: () => void;
  readonly toggleRow: (key: string) => void;
}) {
  const { text: uiText, choose: deskText } = useWorkdeskCopy();
  const shownJudgmentId = useWorkdeskStore((state) => state.shownJudgmentId);
  const state = rowStatusView(sourceStatus, judgment?.tag);
  const status = state?.kind;
  // "In progress" comes from the work item too; the row only moves while something really runs.
  // A row that asks or failed says that instead.
  const busy = atWork && (!status || status === "running");
  // Nothing to report: the row keeps its date, or says it just finished.
  const quiet = !busy && (!status || status === "running");
  const done =
    quiet &&
    !isWorking(thread) &&
    thread.latestRun?.status === "completed" &&
    recentlyDone(thread.latestRun.completedAt, nowMs);
  if (renaming) {
    return (
      <div key={rowKey} className="flex flex-col">
        <input
          type="text"
          data-workdesk-rename={rowKey}
          aria-label={deskText("会话名称", "Conversation name")}
          autoFocus
          defaultValue={renaming.title}
          onFocus={(event) => event.currentTarget.select()}
          onBlur={(event) => {
            // The closing menu hands focus back to the row once; keep the field open.
            if (Date.now() - renaming.at < 400) {
              const field = event.currentTarget;
              requestAnimationFrame(() => field.focus());
              return;
            }
            void commitRename(thread, event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") void commitRename(thread, event.currentTarget.value);
            if (event.key === "Escape") {
              event.stopPropagation();
              cancelRename();
            }
          }}
          className="h-8 w-full rounded-[10px] bg-card px-2 pl-[34px] text-[13px] text-sidebar-foreground outline-none ring-2 ring-ring ring-inset"
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      <div
        data-workdesk-row-frame=""
        data-active={isCurrent || undefined}
        className="relative flex"
      >
        <button
          type="button"
          data-workdesk-row={rowKey}
          data-workdesk-judgment-row={judgment?.id}
          data-workdesk-inbox-entry={judgment?.id}
          data-judgment-current={(judgment && judgment.id === shownJudgmentId) || undefined}
          aria-label={judgment?.title}
          data-active={isCurrent ? "true" : undefined}
          aria-current={isCurrent ? "page" : undefined}
          data-stale={stale ? "true" : undefined}
          data-focus-row={status !== null ? "" : undefined}
          data-busy={busy || undefined}
          data-waiting={status === "confirm" || status === "blocked" || undefined}
          ref={busy ? observeVisibleAnimation : undefined}
          onClick={() => openThreadRef(thread.environmentId, thread.id)}
          onContextMenu={(event) => {
            event.preventDefault();
            void openRowMenu(thread, rowKey, { x: event.clientX, y: event.clientY });
          }}
          className={ROW}
        >
          {busy ? (
            <span data-workdesk-dots="" aria-hidden>
              {DOT_REST.map((rest, dot) => (
                // oxlint-disable-next-line react/no-array-index-key -- nine fixed dots
                <i key={dot} style={{ opacity: rest }} />
              ))}
            </span>
          ) : null}
          {status === "review" ? <StarActivity /> : null}
          {status === "confirm" || status === "blocked" ? (
            <span data-workdesk-waiting-dot="" aria-hidden />
          ) : null}
          {status === "failed" ? <span data-workdesk-failure-dot="" aria-hidden /> : null}
          {stale && !status ? (
            <span
              data-workdesk-stale-dot=""
              aria-label={uiText("Unfinished and idle for 3 days")}
            />
          ) : quiet ? (
            <span data-workdesk-mark={done ? "done" : "idle"} aria-hidden />
          ) : null}
          <span className="min-w-0 flex-1 truncate">
            {(judgment?.signal?.decision?.id.startsWith("org-accept:")
              ? judgment.row?.item?.title || thread.title?.trim()
              : judgment?.title) ||
              thread.title?.trim() ||
              uiText("Untitled")}
          </span>
          {status || busy ? (
            <span
              data-workdesk-judgment-tag={judgment?.tag}
              data-workdesk-row-status={status ?? "running"}
              data-workdesk-busy={busy || undefined}
              className={status === "running" && !busy ? "sr-only" : "shrink-0"}
            >
              {busy ? deskText("进行中", "Working") : state?.label}
            </span>
          ) : null}
          {quiet ? (
            <span data-workdesk-project-meta="" className="shrink-0">
              {done ? deskText("刚完成", "Just finished") : sidebarActivityTime(recency, nowMs)}
            </span>
          ) : null}
        </button>
        {children.length > 0 ? (
          <button
            type="button"
            data-workdesk-children-toggle={rowKey}
            aria-expanded={expanded}
            aria-label={uiText("Subtasks: {count}", { count: children.length })}
            onClick={() => toggleRow(rowKey)}
            className="my-auto mr-1 flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 hover:bg-sidebar-row-hover"
          >
            <GitBranchIcon aria-hidden className="size-3" weight="inline" />
            {children.length}
          </button>
        ) : null}
        <div data-quick-thread="" role="group" aria-label={uiText("Conversation actions")}>
          {(
            [
              ["archive", ArchiveIcon, uiText("Archive conversation")],
              ["delete", Trash2Icon, uiText("Delete conversation")],
              ["more", EllipsisIcon, uiText("More conversation actions")],
            ] as const
          ).map(([action, ActionIcon, hint]) => (
            <SharedTooltipTrigger
              key={action}
              label={hint}
              render={
                <button
                  type="button"
                  data-quick-action={action}
                  aria-label={hint}
                  onClick={(event) => {
                    event.stopPropagation();
                    const box = event.currentTarget.getBoundingClientRect();
                    void openRowMenu(
                      thread,
                      rowKey,
                      { x: Math.round(box.left), y: Math.round(box.bottom) },
                      action === "more" ? undefined : action,
                    );
                  }}
                >
                  <ActionIcon aria-hidden className="size-3.5" weight="inline" />
                </button>
              }
            />
          ))}
        </div>
      </div>
      {expanded && children.length > 0 ? (
        <div className="flex flex-col">
          {children.map((child) => {
            const key = workThreadKey(child);
            const activity = recencyMs(child);
            const staleChild =
              unfinishedChildren.includes(child) && nowMs - activity >= STALE_AFTER_MS;
            const busyChild = working.has(key);
            return (
              <button
                key={key}
                type="button"
                data-workdesk-child={key}
                data-active={activeThreadKey === key ? "true" : undefined}
                aria-current={activeThreadKey === key ? "page" : undefined}
                onClick={() => openThreadRef(child.environmentId, child.id)}
                className="relative isolate flex h-7 w-full cursor-pointer items-center gap-2 rounded-lg text-left hover:bg-sidebar-row-hover"
              >
                {activeThreadKey === key ? <span data-workdesk-child-fill="" aria-hidden /> : null}
                {staleChild ? (
                  <span
                    data-workdesk-stale-dot=""
                    aria-label={uiText("Unfinished and idle for 3 days")}
                    className="workdesk-child-stale"
                  />
                ) : null}
                <span
                  data-workdesk-busy-name={busyChild || undefined}
                  className="min-w-0 flex-1 truncate"
                >
                  {child.title?.trim() || deskText("子任务", "Subtask")}
                </span>
                {busyChild ? (
                  <span data-workdesk-busy="" className="shrink-0">
                    {deskText("进行中", "Working")}
                  </span>
                ) : (
                  <span data-workdesk-project-meta="" className="shrink-0">
                    {sidebarActivityTime(activity, nowMs)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
});

function SectionTitle({
  children,
  action,
}: {
  readonly children: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div
      data-workdesk-project-heading=""
      className="flex h-7 shrink-0 items-center justify-between gap-2"
    >
      <span className="flex items-center gap-1.5">{children}</span>
      {action ? <span className="flex items-center gap-0.5">{action}</span> : null}
    </div>
  );
}

function MenuRow({
  shortcut,
  icon,
  children,
  onClick,
}: {
  readonly shortcut?: "settings" | "conversations";
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-workdesk-bottom={shortcut}
      onClick={onClick}
      className="flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-[13.5px] text-foreground hover:bg-accent active:bg-accent/70"
    >
      <span className="inline-flex size-4 items-center justify-center text-muted-foreground">
        {icon}
      </span>
      {children}
    </button>
  );
}

const MENU_ICON = { className: "size-4 shrink-0", weight: "list" } as const;

function RailButton({
  id,
  icon: Icon,
  label,
  active,
  onClick,
  badge,
}: {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly label: string;
  readonly active: boolean;
  readonly onClick: () => void;
  readonly badge?: number | undefined;
}) {
  const { text: uiText, choose: deskText } = useWorkdeskCopy();
  const hint =
    id === "mobile"
      ? deskText("连手机 · 扫码在手机上用星尘", "Connect a phone · Scan to use Stardust on your phone")
      : id === "skills"
        ? uiText("Skills · Find and insert a skill")
        : id === "automations"
          ? uiText("Automations · Schedules and results")
          : id === "usage"
            ? uiText("Usage · Costs, tokens and limits")
            : uiText("Settings · Appearance and accounts");
  return (
    <SharedTooltipTrigger
      label={hint}
      render={
        <button
          type="button"
          data-workdesk-rail-button={id}
          data-workdesk-tool={id}
          data-active={active || undefined}
          aria-pressed={active}
          aria-label={
            badge ? label + " · " + uiText("{count} new results", { count: badge }) : label
          }
          onClick={onClick}
          className="workdesk-rail-button"
        >
          <Icon aria-hidden size={17} strokeWidth={1.7} />
          {badge ? <span data-workdesk-automation-new={badge} aria-hidden /> : null}
        </button>
      }
    />
  );
}

const EMPTY_MESSAGE = Atom.make(null);
const selectQuotaAccounts = createQuotaAccountsSelector();

function AssistantMessage({
  threadRef,
  chief,
  nowMs,
}: {
  readonly threadRef: ScopedThreadRef | undefined;
  readonly chief: boolean;
  readonly nowMs: number;
}) {
  const { text: uiText } = useWorkdeskCopy();
  const message = useAtomValue(
    threadRef
      ? environmentThreadShells.environmentThreadIndexAtom(threadRef.environmentId)
      : EMPTY_MESSAGE,
    (index) => (threadRef ? (index?.get(threadRef.threadId)?.latestVisibleMessage ?? null) : null),
  );
  const preview = message?.text.trim().replace(/\s+/g, " ");
  return (
    <>
      <span data-workdesk-assistant-time="" className="shrink-0">
        {message ? relativeTimeZh(DateTime.toEpochMillis(message.updatedAt), nowMs) : null}
      </span>
      <span data-workdesk-assistant-preview="" className="col-span-2 truncate">
        {preview || (chief ? uiText("Tell it your goal") : uiText("No messages yet"))}
      </span>
    </>
  );
}

function SidebarUsage({
  nowMs,
  spend,
  onClick,
}: {
  readonly nowMs: number;
  readonly spend: number | null;
  readonly onClick: () => void;
}) {
  const { text: uiText } = useWorkdeskCopy();
  const accounts = useAtomValue(
    environmentPresentations.presentationsWithProvidersAtom,
    selectQuotaAccounts,
  );
  const percentages = sidebarQuotaPercentages(accounts, nowMs);
  const [primary, ...rest] = percentages;
  if (primary === undefined) return null;
  const values = rest.map((percent) => `${Math.round(percent)}%`);
  if (spend !== null && spend > 0) values.push(formatUsd(spend));
  return (
    <button
      data-workdesk-usage-line=""
      type="button"
      onClick={onClick}
      className="flex h-8 w-full shrink-0 cursor-pointer items-center gap-1.5 text-left"
    >
      <ChartNoAxesColumnIcon aria-hidden className="size-3 shrink-0" weight="inline" />
      <span className="truncate">
        {uiText("Used {used}%", { used: Math.round(primary) })}
        {values.length > 0 ? ` · ${values.join(" · ")}` : ""}
      </span>
    </button>
  );
}

export function WorkdeskSidebar(_props: { readonly routeReveal: SidebarRouteReveal }) {
  const { text: uiText, choose: deskText, name: assistantDisplayName, locale } = useWorkdeskCopy();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const gt = useGT();
  const navigate = useNavigate();
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpenMobile } = useSidebarMobileActions();
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const { scratchWorkspaceRootFor } = useScratchProject();
  const { handleNewThread, defaultProjectRef } = useHandleNewThread();
  const routeTarget = useThreadRouteTarget();
  const activeThreadKey =
    routeTarget?.kind === "server" ? scopedThreadKey(routeTarget.threadRef) : null;
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const nowMinute = useNowMinute();
  const nowMs = Date.parse(`${nowMinute}:00Z`);
  const activePanel = useOrcaBotStore((state) => state.activePanel);
  const viewedTask = useWorkdeskStore((t) => t.viewedTask);
  const shownJudgmentId = useWorkdeskStore((state) => state.shownJudgmentId);
  const setActivePanel = useOrcaBotStore((state) => state.setActivePanel);
  const expandedRows = useWorkdeskStore((state) => state.expandedRows);
  const toggleRow = useWorkdeskStore((state) => state.toggleRow);
  const projectOpen = useWorkdeskStore((state) => state.projectOpen);
  const setProjectOpen = useWorkdeskStore((state) => state.setProjectOpen);
  const setLastItem = useWorkdeskStore((state) => state.setLastItem);
  const goalActive = useWorkdeskStore((state) => state.goalActive);
  const setChiefJudgmentTarget = useWorkdeskStore((state) => state.setChiefJudgmentTarget);
  const lastItem = useWorkdeskStore((state) => state.lastItem);
  const onlyUnfinished = useWorkdeskStore((state) => state.onlyUnfinished);
  const setOnlyUnfinished = useWorkdeskStore((state) => state.setOnlyUnfinished);
  const [moreOpen, setMoreOpen] = useState(false);
  const [completedGroupOpen, setCompletedGroupOpen] = useState(false);
  // Right after 只看没做完 is switched, the projects that join the list unfold into place instead
  // of appearing at once; any other time a project that mounts is simply there.
  const [switching, setSwitching] = useState(false);
  const [completedOpen, setCompletedOpen] = useState<Readonly<Record<string, boolean>>>({});
  const [projectShowAll, setProjectShowAll] = useState<Readonly<Record<string, boolean>>>({});
  const [renaming, setRenaming] = useState<{
    readonly key: string;
    readonly title: string;
    readonly at: number;
  } | null>(null);
  const cancelRename = useStableCallback(() => setRenaming(null));
  const navigationToken = useRef(0);
  const switchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the pending finite switch deadline when the sidebar unmounts
  useEffect(
    () => () => {
      if (switchTimer.current) clearTimeout(switchTimer.current);
    },
    [],
  );
  const { archiveThread, confirmAndDeleteThread, pinThread, unpinThread } = useThreadActions();
  const updateThreadMetadata = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const org = useOrgSnapshot();
  const openWorkThread = useOpenWorkThread();
  const openBotThread = useOpenBotThread(
    activePanel?.kind === "chief" && activePanel.botId && !activePanel.itemId && !activePanel.all
      ? "desk"
      : "conversation",
  );
  const openJudgmentThread = useOpenBotThread("conversation");
  const botOwners = useBotThreadOwners();

  const setWorkbenchMode = useWorkbenchMode((state) => state.setMode);
  const pullRequestsSupported = usePullRequestsSupported();
  const issuesSupported = useIssuesSupported();
  useLegacyBotImport();

  const currentBotId = activeThreadKey ? (botOwners.get(activeThreadKey) ?? null) : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- remembers the open work item (not a Bot's own conversation) so the next launch returns to it
  useEffect(() => {
    if (routeTarget?.kind !== "server" || currentBotId !== null) return;
    setLastItem({
      environmentId: routeTarget.threadRef.environmentId,
      threadId: routeTarget.threadRef.threadId,
    });
  }, [routeTarget, currentBotId, setLastItem]);

  const briefingOpen = activePanel?.kind === "overview";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the new-goal draft and 今日简报 live over the composer, so a page without one returns to the last work item first
  useEffect(() => {
    if ((!goalActive && !briefingOpen) || routeHasComposer(pathname)) return;
    if (lastItem) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(
          scopeThreadRef(lastItem.environmentId as never, ThreadId.make(lastItem.threadId)),
        ),
      });
    } else {
      void navigate({ to: "/" });
    }
  }, [goalActive, briefingOpen, pathname, lastItem, navigate]);

  const projectTitleByKey = useMemo(() => buildProjectTitleMap(projects), [projects]);
  const projectByKey = useMemo(
    () =>
      new Map(
        projects.map((project) => [
          scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
          project,
        ]),
      ),
    [projects],
  );
  const { inbox, rows } = useSidebarInbox();
  const openInbox = useOpenInboxEntry();
  const [folds, setFolds] = useState<Record<string, boolean>>({ running: true });
  const toggleFold = (key: string) => setFolds((prev) => ({ ...prev, [key]: !prev[key] }));
  const { running, groups } = useMemo(() => {
    const { running, project } = splitSidebarRows(rows);
    const groups = groupRowsByProject(
      project.filter((row) => !botOwners.has(row.key)),
      (thread) => scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)),
      [...projectByKey].flatMap(([key, project]) => (project.archivedAt == null ? [key] : [])),
    );
    const only = groups.length === 1 ? groups[0] : undefined;
    const candidate = only ? projectByKey.get(only.projectKey) : undefined;
    const hideEmptyScratch = candidate && !only?.all.length &&
      isScratchProject(candidate, scratchWorkspaceRootFor(candidate.environmentId));
    return { running, groups: hideEmptyScratch ? [] : groups };
  }, [rows, botOwners, projectByKey, scratchWorkspaceRootFor]);

  // One answer for every row: who has running work behind them.
  const working = useMemo(
    () => behindWork(org.snapshot, threads, botOwners, threads.map(workThreadKey)).threads,
    [org.snapshot, threads, botOwners],
  );

  const historyProjects = new Map<EnvironmentId, ProjectId[]>();
  for (const { projectKey, unfinished } of groups) {
    const loadHistory = onlyUnfinished
      ? unfinished.length === 0 && completedGroupOpen && completedOpen[projectKey]
      : projectOpen[projectKey] !== false;
    const project = projectByKey.get(projectKey);
    if (!project || !loadHistory) continue;
    const ids = historyProjects.get(project.environmentId) ?? [];
    ids.push(project.id);
    historyProjects.set(project.environmentId, ids);
  }
  const history = useOlderSettledShelf({
    scopes: [...historyProjects].map(([environmentId, projectIds]) => ({
      environmentId,
      projectIds,
    })),
    expanded: historyProjects.size > 0,
    visibleCount: Number.MAX_SAFE_INTEGER,
  });
  useOlderSettledShelfGrowth(history, []);
  const { chief, others } = sortBots(org.snapshot.bots);
  const chiefId = chief?.id ?? null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- switching into the workbench opens the chief's own conversation (else the last session) once the Bots have loaded
  useEffect(() => {
    if (!useWorkdeskStore.getState().entryRequested) return;
    const target = org.snapshot.bots.find((bot) => bot.id === chiefId);
    if (target) {
      useWorkdeskStore.getState().consumeEntry();
      void openBotThread(target);
    } else if (lastItem) {
      useWorkdeskStore.getState().consumeEntry();
      openWorkThread(lastItem.threadId, lastItem.environmentId);
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- runs when the chief appears; the openers are read at that moment
  }, [chiefId]);
  const newAutomationResults = useMemo(
    () =>
      threads.reduce(
        (count, thread) =>
          count + unseenAutomationResults(thread, localVisits[workThreadKey(thread)]),
        0,
      ),
    [threads, localVisits],
  );
  const automationBadge = automationRailBadge(newAutomationResults);
  const botThreadRefs = useMemo(() => {
    const refs = new Map<string, ScopedThreadRef>();
    for (const thread of threads) {
      const owner = botOwners.get(workThreadKey(thread));
      if (owner) refs.set(owner, scopeThreadRef(thread.environmentId, thread.id));
    }
    return refs;
  }, [threads, botOwners]);
  const closeMobile = () => {
    if (isMobile) setOpenMobile(false);
  };
  // The clicked row lights up in the same frame as the click; the conversation follows.
  const [pendingRow, setPendingRow] = useState<{
    /** The clicked conversation's key, or the clicked assistant. */
    readonly to: { readonly key: string } | { readonly botId: string };
    readonly from: string | null;
  } | null>(null);
  // Once the conversation moved on, the click is history: coming back to where it was made must
  // not light it again.
  if (pendingRow !== null && pendingRow.from !== activeThreadKey) setPendingRow(null);
  const pending =
    activePanel === null && pendingRow !== null && pendingRow.from === activeThreadKey
      ? pendingRow.to
      : null;
  const openThreadRef = (environmentId: string | null, threadId: string) => {
    closeMobile();
    const clicked = threads.find(
      (thread) =>
        thread.id === threadId &&
        (environmentId === null || thread.environmentId === environmentId),
    );
    setPendingRow({
      to: { key: clicked ? workThreadKey(clicked) : threadId },
      from: activeThreadKey,
    });
    setActivePanel(null);
    navigationToken.current += 1;
    startTransition(() => openWorkThread(threadId, environmentId));
  };
  const openChiefItem = (itemId?: string, decisionId?: string) => {
    navigationToken.current += 1;
    closeMobile();
    setPendingRow(null);
    setChiefJudgmentTarget(null);
    openChiefDesk(itemId, decisionId);
  };
  const openBot = (bot: OrgBot, judgment?: JudgmentEntry) => {
    const itemId =
      judgment?.itemId ?? (judgment?.signal?.decision ? null : judgment?.row?.item?.id);
    if (itemId) {
      openChiefItem(itemId, judgment?.signal?.decision?.id);
      return;
    }
    closeMobile();
    useWorkdeskStore.getState().setOpenSignalId(null);
    const token = ++navigationToken.current;
    // The desk already covers the conversation. Never expose the chat for a frame.
    if (!judgment) {
      setChiefJudgmentTarget(null);
      if (activePanel !== null || currentBotId === bot.id) {
        setPendingRow(null);
        void openBotThread(bot);
        return;
      }
      // Paint the selected assistant before mounting the next conversation.
      setPendingRow({ to: { botId: bot.id }, from: activeThreadKey });
      requestAnimationFrame(() =>
        setTimeout(() => {
          if (token !== navigationToken.current) return;
          void openBotThread(bot).finally(() => {
            if (token === navigationToken.current) setPendingRow(null);
          });
        }, 0),
      );
      return;
    }
    setPendingRow({ to: { botId: bot.id }, from: activeThreadKey });
    setActivePanel(null);
    requestAnimationFrame(() =>
      setTimeout(() => {
        if (token !== navigationToken.current) return;
        void openJudgmentThread(bot).then(() => {
          if (token === navigationToken.current) {
            setPendingRow(null);
            setChiefJudgmentTarget({ id: judgment.id });
          }
        });
      }, 0),
    );
  };
  /** A plain new session, as in the standard new-thread action: in the current project, else the default. */
  const startPlainThread = (projectKey?: string) => {
    const project = projectKey ? projectByKey.get(projectKey) : undefined;
    // The keyboard can arrive after navigation commits but before the sidebar
    // renders again. Read the router and the thread store at the time of input.
    const currentRoute = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    const draftRef =
      currentRoute?.kind === "draft"
        ? useComposerDraftStore.getState().getDraftSession(currentRoute.draftId)
        : null;
    const current =
      currentRoute?.kind === "server" ? readThreadShell(currentRoute.threadRef) : null;
    // The current project; else the last used one, else the default (defaultProjectRef reads
    // both); a picker only when there is no project at all.
    const targetRef = project
      ? scopeProjectRef(project.environmentId, project.id)
      : current
        ? scopeProjectRef(current.environmentId, current.projectId)
        : draftRef
          ? scopeProjectRef(draftRef.environmentId, draftRef.projectId)
          : (defaultProjectRef ??
            (projects[0] ? scopeProjectRef(projects[0].environmentId, projects[0].id) : null));
    if (!targetRef) {
      openCommandPalette({ open: projects.length > 0 ? "new-thread-in" : "add-project" });
      return;
    }
    leaveWorkbenchOverlays();
    closeMobile();
    void handleNewThread(targetRef).then(() => focusComposerSoon());
  };
  // ⌘N runs exactly this (chatRouteCommands asks the workbench first).
  const startPlainThreadStable = useStableCallback(startPlainThread);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers the common new-session action while the workbench sidebar is mounted
  useEffect(() => registerWorkbenchNewSession(startPlainThreadStable), [startPlainThreadStable]);
  const go = (to: string, search?: object) => {
    navigationToken.current += 1;
    setMoreOpen(false);
    setActivePanel(null);
    closeMobile();
    void navigate({ to, ...(search ? { search } : {}) } as never);
  };
  const goStable = useStableCallback(go);
  /** A second click on the open page returns to conversations. */
  const openPanel = (panel: OrcaCommandPanel) => {
    navigationToken.current += 1;
    setMoreOpen(false);
    closeMobile();
    setActivePanel(
      activePanel?.kind === panel?.kind &&
        !(panel?.kind === "automations" && panel.taskId) &&
        !(panel?.kind === "team" && panel.create)
        ? null
        : panel,
    );
  };
  const threadRefOf = (environmentId: string, threadId: string) =>
    scopeThreadRef(environmentId as never, ThreadId.make(threadId));
  const commitRename = async (thread: EnvironmentThreadShell, title: string) => {
    setRenaming(null);
    const trimmed = title.trim();
    if (!trimmed || trimmed === (thread.title ?? "").trim()) return;
    const result = await updateThreadMetadata({
      environmentId: thread.environmentId,
      input: { threadId: thread.id, title: trimmed },
    });
    if (result._tag === "Failure") toastManager.add({ type: "error", title: deskText("没能改名", "Could not rename the conversation") });
  };
  /** Right-click on a session: 重命名, 置顶, 归档, 删除 (as the classic sidebar offers them). */
  const openRowMenu = async (
    thread: EnvironmentThreadShell,
    key: string,
    position: { readonly x: number; readonly y: number },
    action?: "archive" | "delete",
  ) => {
    const api = readLocalApi();
    if (!api) return;
    const pinned = thread.pinnedAt != null;
    const clicked =
      action ??
      (await api.contextMenu.show(
        [
          { id: "rename", label: deskText("重命名", "Rename") },
          { id: "pin", label: pinned ? deskText("取消置顶", "Unpin") : deskText("置顶", "Pin") },
          { id: "archive", label: deskText("归档", "Archive") },
          { id: "delete", label: deskText("删除", "Delete"), destructive: true, icon: "trash" },
        ] as const,
        position,
      ));
    const ref = threadRefOf(thread.environmentId, thread.id);
    if (clicked === "rename")
      setRenaming({ key, title: thread.title?.trim() ?? "", at: Date.now() });
    else if (clicked === "pin") void (pinned ? unpinThread(ref) : pinThread(ref));
    else if (clicked === "archive") void archiveThread(ref);
    else if (clicked === "delete") void confirmAndDeleteThread(ref, thread.title ?? undefined);
  };

  const openRow = useStableCallback(openThreadRef);
  const openAttentionRow = useStableCallback((environmentId: string | null, threadId: string) => {
    const request = inbox.actions.find(
      ({ row }) => row?.thread.environmentId === environmentId && row.thread.id === threadId,
    );
    if (request?.signal?.decision && chief) openBot(chief, request);
    else if (request?.itemId) openChiefItem(request.itemId);
    else openThreadRef(environmentId, request?.signal?.threadId ?? threadId);
  });
  const renameRow = useStableCallback(commitRename);
  const showRowMenu = useStableCallback(openRowMenu);
  const renderRow = (
    row: WorkRow<EnvironmentThreadShell>,
    attention: boolean,
    slotId: string,
    judgment?: JudgmentEntry,
  ) => {
    const childPrefix = childSlot(slotId, "");
    return (
      <WorkdeskThreadRow
        key={row.key}
        rowKey={row.key}
        judgment={judgment}
        thread={row.thread}
        status={
          attention
            ? row.item?.status === "reviewing" ||
              row.item?.status === "blocked" ||
              row.item?.status === "waiting_user"
              ? row.item.status
              : attentionStatus(row)
            : null
        }
        recency={row.recencyMs}
        stale={!attention && isStale(row, nowMs)}
        children={row.children.length > 0 ? row.children : NO_CHILDREN}
        unfinishedChildren={expandedRows[row.key] ? row.unfinishedChildren : NO_CHILDREN}
        nowMs={nowMs}
        busy={[row.thread, ...row.children].some((thread) => working.has(workThreadKey(thread)))}
        working={expandedRows[row.key] ? working : NONE_WORKING}
        current={selected === slotId}
        activeChildKey={
          selected?.startsWith(childPrefix) ? selected.slice(childPrefix.length) : null
        }
        expanded={Boolean(expandedRows[row.key])}
        renaming={renaming?.key === row.key ? renaming : null}
        openThreadRef={attention ? openAttentionRow : openRow}
        openRowMenu={showRowMenu}
        commitRename={renameRow}
        cancelRename={cancelRename}
        toggleRow={toggleRow}
      />
    );
  };

  const projectHeading = (
    <SectionTitle
      action={
        <>
          <SharedTooltipTrigger
            label={uiText("Only unfinished")}
            render={
              <button
                type="button"
                role="switch"
                data-workdesk-only-unfinished=""
                aria-label={uiText("Only unfinished")}
                aria-checked={onlyUnfinished}
                onClick={() => {
                  setOnlyUnfinished(!onlyUnfinished);
                  setSwitching(true);
                  if (switchTimer.current) clearTimeout(switchTimer.current);
                  switchTimer.current = setTimeout(() => setSwitching(false), MOTION.expand + 60);
                }}
                className="workdesk-heading-action"
              >
                <FilterIcon {...MENU_ICON} />
              </button>
            }
          />
          <SharedTooltipTrigger
            label={uiText("New project")}
            render={
              <button
                type="button"
                aria-label={uiText("New project")}
                className="workdesk-heading-action"
                onClick={() => openCommandPalette({ open: "add-project" })}
              >
                <PlusIcon {...MENU_ICON} />
              </button>
            }
          />
        </>
      }
    >
      {uiText("Projects")}
    </SectionTitle>
  );
  const completedGroups = onlyUnfinished ? groups.filter((group) => !group.unfinished.length) : [];
  const activeGroups = onlyUnfinished ? groups.filter((group) => group.unfinished.length) : groups;
  const projectView = (group: (typeof groups)[number]) => {
    const key = group.projectKey;
    const completed = onlyUnfinished && group.unfinished.length === 0;
    const open = completed ? Boolean(completedOpen[key]) : (projectOpen[key] ?? true);
    const unfinished = onlyUnfinished && !completed;
    const eligible = unfinished ? group.unfinished : group.all;
    const showAll = Boolean(projectShowAll[key]);
    const shown = projectSidebarRows(eligible, showAll);
    return { completed, open, eligible, showAll, shown };
  };
  const renderProject = (group: (typeof groups)[number]) => {
    const key = group.projectKey;
    const rawTitle = projectTitleByKey.get(key);
    const title = !rawTitle || rawTitle === "No project" ? uiText("Uncategorized") : rawTitle;
    const newInProject = uiText("New conversation in {project}", { project: title });
    const { completed, open, eligible, showAll, shown } = projectView(group);
    const firstRows = projectSidebarRows(eligible, false);
    const extraRows = shown.slice(firstRows.length);
    const listedCount = open ? shown.length : group.all.length;
    return (
      <section
        key={key}
        data-workdesk-project={key}
        data-completed={completed || undefined}
        className="flex flex-col"
      >
        <div className="group/project relative flex h-8 items-center">
          <button
            type="button"
            data-workdesk-project-toggle=""
            aria-expanded={open}
            onClick={() => {
              if (completed) setCompletedOpen((previous) => ({ ...previous, [key]: !open }));
              else setProjectOpen(key, !open);
            }}
            className="flex h-full min-w-0 flex-1 cursor-pointer items-center rounded-lg text-left hover:bg-sidebar-row-hover active:bg-sidebar-row-active"
          >
            <FolderIcon className="size-4 shrink-0" weight="list" />
            <span className="min-w-0 flex-1 truncate">{title}</span>
            <span
              data-workdesk-project-meta=""
              className="shrink-0 group-hover/project:opacity-0 group-focus-within/project:opacity-0"
            >
              {open && listedCount !== group.all.length
                ? `${listedCount} / ${group.all.length}`
                : listedCount}
            </span>
          </button>
          <SharedTooltipTrigger
            render={
              <button
                type="button"
                aria-label={newInProject}
                onClick={() => startPlainThread(key)}
                className="absolute right-1 inline-flex size-6 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground opacity-0 transition-opacity group-hover/project:opacity-100 hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:opacity-100"
              >
                <SquarePenIcon {...WORKDESK_ICON} className="size-3.5" />
              </button>
            }
            label={newInProject}
            side="right"
          />
        </div>
        <WorkbenchDisclosure open={open} appear={switching}>
          <div className="flex flex-col">
            {open ? firstRows.map((row) => renderRow(row, false, `project:${row.key}`)) : null}
            {open && extraRows.length > 0 ? (
              <div data-workdesk-project-overflow="">
                {extraRows.map((row) => renderRow(row, false, `project:${row.key}`))}
              </div>
            ) : null}
            {open && eligible.length > PROJECT_THREAD_LIMIT ? (
              <button
                type="button"
                data-workdesk-project-more=""
                aria-expanded={showAll}
                onClick={() => setProjectShowAll((previous) => ({ ...previous, [key]: !showAll }))}
                className="h-[26px] cursor-pointer text-left hover:text-sidebar-foreground"
              >
                {uiText(showAll ? "Collapse" : "Show more")}
              </button>
            ) : null}
          </div>
        </WorkbenchDisclosure>
      </section>
    );
  };

  const mascotStates = useAssistantMascotStates();
  useSidebarBeat(threads, rows, org.snapshot, botOwners);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancels DOM animations on rows that stopped working
  useLayoutEffect(settleSidebarMotion);
  const assistantRow = (bot: OrgBot) => {
    const active = selected === assistantSlot(bot.id);
    const mascot = mascotStates.get(bot.id);
    const busy = mascot === "working";
    const notice = mascot === "waiting" || mascot === "done" ? mascot : null;
    return (
      <button
        key={bot.id}
        type="button"
        data-workdesk-assistant={bot.id}
        data-workdesk-chief={bot.isChief ? bot.id : undefined}
        data-active={active || undefined}
        data-busy={busy || undefined}
        data-waiting={notice === "waiting" || undefined}
        aria-current={active ? "page" : undefined}
        onClick={() => openBot(bot)}
        className="flex h-[38px] w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg text-left hover:bg-sidebar-row-hover"
      >
        <span
          data-workdesk-assistant-avatar=""
          ref={busy ? observeVisibleAnimation : undefined}
          className="relative flex size-7 shrink-0"
        >
          <SidebarAssistantAvatar bot={bot} state={mascot} />
          {notice ? <span data-workdesk-mark={notice} aria-hidden /> : null}
        </span>
        <span className="min-w-0 flex-1 truncate">
          <span data-workdesk-assistant-name="" className="truncate">
            {assistantDisplayName(bot)}
          </span>
          <span className="sr-only">
            <AssistantMessage
              threadRef={botThreadRefs.get(bot.id)}
              chief={bot.isChief}
              nowMs={nowMs}
            />
          </span>
        </span>
        {busy ? (
          <span data-workdesk-busy="" className="shrink-0">
            {deskText("进行中", "Working")}
          </span>
        ) : null}
        {notice ? (
          <span data-workdesk-assistant-notice={notice} className="shrink-0">
            {notice === "waiting"
              ? deskText("等你", "Waiting")
              : deskText("刚完成", "Just finished")}
          </span>
        ) : null}
        {activePanel?.kind === "chief" && activePanel.botId === bot.id ? (
          <LayoutGridIcon
            aria-hidden
            className="mr-2 size-3.5 shrink-0 text-sidebar-muted-foreground"
          />
        ) : null}
      </button>
    );
  };
  const waitingCount = inbox.actions.length;
  // Native notifications run outside React. Publish only the count, never task details.
  useEffect(() => {
    useTaskBoard.setState({ deskWaiting: waitingCount });
  }, [waitingCount]);
  useEffect(
    () => () => {
      useTaskBoard.setState({ deskWaiting: null });
    },
    [],
  );
  const sendingFailures = useRef(false);
  const [sentBrief, setSentBrief] = useState("");
  const brief = failureBrief(inbox.failures);
  const askChief = async () => {
    if (!chief || sendingFailures.current || sentBrief === brief) return;
    sendingFailures.current = true;
    try {
      await openJudgmentThread(chief, undefined, brief);
      setSentBrief(brief);
    } catch {
      toastManager.add({ type: "error", title: deskText("没能交给总管家，请再试一次", "Could not send this to the chief. Try again.") });
    }
    sendingFailures.current = false;
  };
  const visibleRunning = running.filter(
    (row) =>
      !inbox.occupied.has(row.key) && (!botOwners.has(row.key) || row.children.some(isWorking)),
  );
  /** A waiting entry is drawn as its conversation's row when that row says the same thing. */
  function inboxEntryRow({ id, row, signal }: (typeof inbox.actions)[number]) {
    return !id.startsWith("failed:") &&
      row &&
      !botOwners.has(row.key) &&
      attentionStatus(row) &&
      (signal?.decision || signal?.threadId === row.thread.id) &&
      inbox.actions.find((e) => e.row?.key === row.key)?.id === id
      ? row
      : null;
  }
  const rowSlot = (id: string, row: WorkRow<EnvironmentThreadShell>, itemId?: string | null) => ({
    id,
    rowKey: row.key,
    childKeys: row.children.map(workThreadKey),
    expanded: Boolean(expandedRows[row.key]),
    itemId: itemId ?? row.item?.id ?? null,
  });
  const taskSlot = (id: string, itemId: string | null | undefined) => ({
    id,
    rowKey: null,
    childKeys: [],
    expanded: false,
    itemId: itemId ?? null,
  });
  // The lines on screen, in the order they are drawn below.
  const slots: SidebarSlot[] = [
    ...(folds.more ? inbox.actions : inbox.actions.slice(0, 3)).map((entry) => {
      const id = `waiting:${entry.id}`;
      const row = inboxEntryRow(entry);
      return row
        ? rowSlot(id, row, entry.signal?.decision ? entry.itemId : null)
        : taskSlot(id, entry.itemId);
    }),
    ...(folds.running ? visibleRunning : []).map((row) => rowSlot(`running:${row.key}`, row)),
    ...(folds.later ? inbox.later : []).map((entry) =>
      taskSlot(`later:${entry.id}`, entry.itemId),
    ),
    ...[...activeGroups, ...(completedGroupOpen ? completedGroups : [])].flatMap((group) => {
      const view = projectView(group);
      return view.open ? view.shown.map((row) => rowSlot(`project:${row.key}`, row)) : [];
    }),
  ];
  const openKey = pending ? ("key" in pending ? pending.key : null) : activeThreadKey;
  const openThread = openKey ? threads.find((t) => workThreadKey(t) === openKey) : undefined;
  const sidebarOpen: SidebarOpen | null =
    activePanel?.kind === "chief"
      ? {
          kind: "desk",
          botId: activePanel.botId ?? null,
          itemId: viewedTask,
          all: activePanel.all === true,
        }
      : activePanel !== null
        ? null
        : pending && "botId" in pending
          ? { kind: "assistant", botId: pending.botId }
          : openKey && (pending || !goalActive)
            ? {
                kind: "thread",
                key: openKey,
                assignedBotId:
                  openThread?.lineage?.assignedBotId ??
                  org.snapshot.workItems.find((item) => item.threadId === openThread?.id)?.botId ??
                  null,
              }
            : null;
  const selected = pickSidebarSelection(sidebarOpen, {
    assistants: new Set(org.snapshot.bots.map((bot) => bot.id)),
    owners: botOwners,
    rows: rows.map((row) => ({ key: row.key, childKeys: row.children.map(workThreadKey) })),
    slots,
  });
  function inboxButton(entry: (typeof inbox.actions)[number], deferred = false) {
    const { signal } = entry;
    const slotId = `${deferred ? "later" : "waiting"}:${entry.id}`;
    const row = deferred ? null : inboxEntryRow(entry);
    if (row) return renderRow(row, true, slotId, signal?.decision ? entry : undefined);
    const decision = signal?.decision;
    const title = entry.itemId
      ? org.snapshot.workItems.find((w) => w.id === entry.itemId)?.title || entry.title
      : entry.title;
    const badge = rowStatusView("needs-you", entry.tag);
    return (
      <button
        key={entry.id}
        type="button"
        data-active={selected === slotId ? "true" : undefined}
        aria-current={selected === slotId ? "page" : undefined}
        data-workdesk-inbox-entry={entry.id}
        data-judgment-current={entry.id === shownJudgmentId || undefined}
        data-workdesk-judgment-row={decision ? entry.id : undefined}
        data-workdesk-dispatch-failure={entry.automationId}
        data-focus-row=""
        aria-label={entry.title}
        onClick={() => {
          if (deferred) useWorkdeskStore.getState().restoreJudgment(entry.id);
          if (entry.itemId) openChiefItem(entry.itemId, decision?.id);
          else if (decision && chief) openBot(chief, entry);
          else {
            closeMobile();
            openInbox(entry);
          }
        }}
        className={cn(ROW, "relative w-full hover:bg-sidebar-row-hover")}
      >
        <span data-workdesk-waiting-dot="" aria-hidden />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span
          data-workdesk-judgment-tag={entry.tag}
          data-workdesk-row-status={badge?.kind}
          className="shrink-0"
        >
          {badge?.label}
        </span>
      </button>
    );
  }

  function fold(key: string, title: string, count: number, children: ReactNode) {
    if (!count) return null;
    const expanded = !!folds[key];
    return (
      <section data-workdesk-attention={key} aria-label={title}>
        <button
          type="button"
          data-inbox-fold={key}
          aria-expanded={expanded}
          onClick={() => toggleFold(key)}
          className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-left text-xs font-medium text-sidebar-muted-foreground hover:bg-sidebar-row-hover"
        >
          <ChevronRightIcon
            aria-hidden
            className={cn(
              "size-3.5 transition-transform duration-(--motion-expand) ease-standard motion-reduce:transition-none",
              expanded && "rotate-90",
            )}
          />
          {title}
          <span data-workdesk-attention-count="">{count}</span>
        </button>
        <WorkbenchDisclosure open={expanded}>{children}</WorkbenchDisclosure>
      </section>
    );
  }

  const onConversations = () => {
    setMoreOpen(false);
    setPendingRow(null);
    if (activePanel !== null) {
      openPanel(null);
    } else if (!routeHasComposer(pathname)) {
      if (lastItem) openThreadRef(lastItem.environmentId, lastItem.threadId);
      else if (chief) openBot(chief);
      else go("/");
    }
  };
  const railPages = [
    { kind: "automations", icon: RefreshCw, label: uiText("Automations") },
    { kind: "skills", icon: Sparkles, label: uiText("Skills") },
  ] as const;

  const macDesktop = isElectron && isMacPlatform(platformProfile.platform);

  return (
    <div data-workdesk-sidebar="" className="relative flex h-full min-h-0 w-full flex-col">
      {/* The top row: the window's traffic lights, 星宝 + Stardust, then the toggle and search. */}
      <div
        ref={markWorkdeskHeader}
        data-workdesk-top-row=""
        className={cn(
          "flex h-[54px] shrink-0 items-center gap-1 pr-2.5 pl-3",
          isElectron && "drag-region",
          macDesktop && "pl-[max(70px,var(--desktop-window-controls-inset,90px))]",
        )}
      >
        <span data-workdesk-brand="" className="flex min-w-0 flex-1 items-center gap-1.5 pl-1">
          <StardustMark className="size-[26px] shrink-0" />
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-sidebar-foreground">
            {uiText("Stardust")}
          </span>
        </span>
        <SharedTooltipTrigger
          render={
            <SidebarTrigger
              data-workdesk-sidebar-toggle=""
              aria-label={gt("Toggle main sidebar")}
              className="[-webkit-app-region:no-drag]"
            />
          }
          label={gt("Toggle main sidebar")}
          side="bottom"
        />
        <SharedTooltipTrigger
          render={
            <button
              type="button"
              data-workdesk-search-toggle=""
              aria-label={uiText("Search chats, projects and assistants")}
              // Straight to the full search (⌘K), the way a toolbar search button opens Spotlight:
              // no second field in the sidebar to type into first.
              onClick={() => openCommandPalette({ query: "" })}
              className={cn(
                "inline-flex size-7 cursor-pointer items-center justify-center text-sidebar-muted-foreground transition-[color,background-color,scale] duration-100 hover:bg-sidebar-row-hover hover:text-sidebar-foreground enabled:active:bg-sidebar-row-active enabled:active:scale-[0.97] enabled:active:transition-none motion-reduce:enabled:active:scale-100 [-webkit-app-region:no-drag]",
              )}
            >
              <SearchIcon className="size-[17px]" weight="nav" />
            </button>
          }
          label={uiText("Search chats, projects and assistants")}
          side="bottom"
        />
      </div>
      <div data-workdesk-sidebar-content="" className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="mx-3 flex shrink-0 flex-col pt-2">
          <button
            type="button"
            data-workdesk-new-thread=""
            onClick={() => startPlainThread()}
            className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[11px] bg-card px-2.5 text-left transition-[background-color,box-shadow] active:shadow-none"
          >
            <SquarePenIcon className="size-4 shrink-0 text-sidebar-foreground" weight="nav" />
            <span className="flex-1 text-[13px] font-semibold text-sidebar-foreground">{uiText("New conversation")}</span>
            <span className="text-[11px] font-medium tabular-nums text-sidebar-muted-foreground">
              {workdeskNewThreadShortcut(keybindings)}
            </span>
          </button>
        </div>
        <nav
          aria-label={deskText("我的事", "My tasks")}
          data-workdesk-list="work"
          data-workdesk-panel="work"
          className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3"
        >
          <section data-workdesk-assistants="">
            <SectionTitle
              action={
                <>
                  <SharedTooltipTrigger
                    label={uiText("Team")}
                    render={
                      <button
                        type="button"
                        data-workdesk-tool="team"
                        className="workdesk-heading-action"
                        aria-label={uiText("Team")}
                        aria-pressed={activePanel?.kind === "team"}
                        onClick={() => openPanel({ kind: "team" })}
                      >
                        <BotIcon {...MENU_ICON} />
                      </button>
                    }
                  />
                  <SharedTooltipTrigger
                    label={uiText("New assistant")}
                    render={
                      <button
                        type="button"
                        aria-label={uiText("New assistant")}
                        className="workdesk-heading-action"
                        onClick={() => openPanel({ kind: "team", create: true })}
                      >
                        <PlusIcon {...MENU_ICON} />
                      </button>
                    }
                  />
                </>
              }
            >
              {uiText("Assistants")}
            </SectionTitle>
            {chief ? assistantRow(chief) : null}
            {others.map(assistantRow)}
          </section>
          {inbox.failures.length > 0 && (
            <section data-desk-failures="" className="space-y-1 px-1.5 py-1 text-xs">
              <div className="font-medium">{inbox.failures.length === 1 ? uiText("One task failed") : uiText("{count} tasks failed", { count: inbox.failures.length })}</div>
              <div className="text-sidebar-muted-foreground">
                {[...new Set(inbox.failures.map((e) => localizedReason(e.title)))].join(locale === "en" ? ", " : "、")}
              </div>
              <button
                type="button"
                className="-ml-2 h-7 rounded-lg bg-sidebar-accent px-2 hover:bg-sidebar-row-hover"
                disabled={!chief || sentBrief === brief}
                onClick={() => void askChief()}
              >
                {sentBrief === brief ? uiText("Sent to the chief") : uiText("Ask the chief to help")}
              </button>
            </section>
          )}
          {waitingCount > 0 ? (
            <section data-workdesk-attention="waiting" aria-label={uiText("My action items")}>
              <SectionTitle>
                {uiText("My action items")}
                <span data-workdesk-attention-count="">{waitingCount}</span>
              </SectionTitle>
              {inbox.actions.slice(0, 3).map((entry) => inboxButton(entry))}
              {waitingCount > 3 &&
                fold(
                  "more",
                  uiText("More"),
                  waitingCount - 3,
                  inbox.actions.slice(3).map((entry) => inboxButton(entry)),
                )}
            </section>
          ) : null}
          {fold(
            "running",
            uiText("Tasks in progress"),
            visibleRunning.length,
            visibleRunning.map((row) => renderRow(row, true, `running:${row.key}`)),
          )}
          {fold(
            "later",
            deskText("放着的", "On hold"),
            inbox.later.length,
            inbox.later.map((entry) => inboxButton(entry, true)),
          )}
          {fold(
            "suggestions",
            uiText("Chief suggestions"),
            inbox.suggestions.length,
            inbox.suggestions.map((entry) => (
              <button
                type="button"
                key={entry.id}
                data-chief-suggestion={entry.id}
                onClick={() => (chief ? openBot(chief, entry) : openInbox(entry))}
                className="flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-xs hover:bg-sidebar-row-hover"
              >
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                {uiText("Continue")}
              </button>
            )),
          )}
          {projectHeading}
          <div data-workdesk-projects="" className="flex flex-col">
            {activeGroups.map(renderProject)}
            {completedGroups.length > 0 ? (
              <section className="mt-1 flex flex-col">
                <button
                  type="button"
                  data-workdesk-completed-projects=""
                  aria-expanded={completedGroupOpen}
                  onClick={() => setCompletedGroupOpen((open) => !open)}
                  className="flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-lg px-1.5 text-left font-medium text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover"
                >
                  <ChevronRightIcon
                    aria-hidden
                    className={cn(
                      "size-3.5 shrink-0 transition-transform duration-(--motion-expand) ease-standard motion-reduce:transition-none",
                      completedGroupOpen && "rotate-90",
                    )}
                    strokeWidth={1.75}
                  />
                  {completedGroups.length === 1 ? uiText("1 other project") : uiText("{count} other projects", {
                    count: completedGroups.length,
                  })}
                </button>
                <WorkbenchDisclosure open={completedGroupOpen}>
                  {completedGroups.map(renderProject)}
                </WorkbenchDisclosure>
              </section>
            ) : null}
          </div>
          <button
            type="button"
            data-workdesk-all-tasks=""
            aria-current={selected === ALL_TASKS_SLOT ? "page" : undefined}
            className="mt-3 flex h-9 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-left text-[13px] text-sidebar-muted-foreground hover:bg-sidebar-row-hover"
            onClick={() => openChiefItem()}
          >
            <LayersIcon {...MENU_ICON} /> {uiText("All tasks")}
            <ChevronRightIcon className="ml-auto size-3.5" aria-hidden />
          </button>
          {history.loading ? (
            <p role="status" className="px-1.5 py-2 text-xs text-sidebar-muted-foreground">
              {uiText("Loading completed conversations…")}
            </p>
          ) : null}
          {history.failed ? (
            <button
              type="button"
              onClick={history.retry}
              className="self-start px-1.5 py-2 text-xs text-sidebar-muted-foreground underline"
            >
              {uiText("Couldn’t load completed conversations. Retry")}
            </button>
          ) : null}
        </nav>
      </div>
      <nav
        aria-label={deskText("工作台入口", "Workbench tools")}
        data-workdesk-tools=""
        data-workdesk-rail=""
        className="mx-3 flex shrink-0 items-center gap-1 border-t border-sidebar-border py-2"
      >
        {railPages.map(({ kind, icon, label }) => (
          <RailButton
            key={kind}
            id={kind}
            icon={icon}
            label={label}
            active={activePanel?.kind === kind}
            onClick={() => openPanel({ kind })}
            badge={kind === "automations" ? automationBadge : undefined}
          />
        ))}
        <RailButton
          id="usage"
          icon={Gauge}
          label={uiText("Usage")}
          active={pathname.startsWith("/usage")}
          onClick={() => goStable("/usage")}
        />
        {hasMobileConnect() && (
          <RailButton
            id="mobile"
            icon={Smartphone}
            label={deskText("连手机", "Connect phone")}
            active={false}
            onClick={openMobileConnect}
          />
        )}
        <RailButton
          id="settings"
          icon={Settings}
          label={uiText("Settings")}
          active={pathname.startsWith("/settings")}
          onClick={() => goStable("/settings")}
        />
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <SharedTooltipTrigger
            label={uiText("More · Conversations, briefing and archive")}
            render={
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    data-workdesk-bottom="more"
                    aria-label={uiText("More")}
                    className="workdesk-rail-account"
                  >
                    <Ellipsis aria-hidden size={17} strokeWidth={1.7} />
                  </button>
                }
              />
            }
          />
          <PopoverPopup
            side="top"
            align="end"
            sideOffset={6}
            className="max-h-[var(--available-height)] w-56 overflow-y-auto"
            padding="compact"
          >
            <div
              role="menu"
              aria-label={uiText("More")}
              data-workdesk-more-menu=""
              className="flex flex-col"
            >
              <MenuRow
                shortcut="conversations"
                icon={<LayersIcon {...MENU_ICON} />}
                onClick={onConversations}
              >
                {uiText("Conversations")}
              </MenuRow>
              <MenuRow
                icon={<LayoutDashboardIcon {...MENU_ICON} />}
                onClick={() => openPanel({ kind: "overview" })}
              >
                {deskText("今日简报", "Daily briefing")}
              </MenuRow>
              {pullRequestsSupported ? (
                <MenuRow
                  icon={<PullRequestGlyph.pullRequest className="size-4" />}
                  onClick={() => go("/pull-requests", readPullRequestListPreferences())}
                >
                  {deskText("拉取请求", "Pull requests")}
                </MenuRow>
              ) : null}
              {issuesSupported ? (
                <MenuRow
                  icon={<IssueGlyph.issue className="size-4" />}
                  onClick={() => go("/issues", readIssueListPreferences())}
                >
                  {deskText("议题", "Issues")}
                </MenuRow>
              ) : null}
              <MenuRow
                icon={<ArchiveIcon {...MENU_ICON} />}
                onClick={() => go("/settings/archived")}
              >
                {deskText("历史与归档", "History and archive")}
              </MenuRow>
              <MenuRow icon={<ChartNoAxesColumnIcon {...MENU_ICON} />} onClick={() => go("/usage")}>
                {deskText("用量", "Usage")}
              </MenuRow>
              <SidebarUsage
                nowMs={nowMs}
                spend={
                  org.live
                    ? org.snapshot.userUsdToday +
                      org.snapshot.usage.reduce((sum, row) => sum + row.usdToday, 0)
                    : null
                }
                onClick={() => goStable("/usage")}
              />
              <div className="mx-2 my-1 h-px bg-border/70" />
              <MenuRow
                shortcut="settings"
                icon={<SettingsIcon {...MENU_ICON} />}
                onClick={() => goStable("/settings")}
              >
                {uiText("Settings")}
              </MenuRow>
              <MenuRow
                icon={<BotIcon {...MENU_ICON} />}
                onClick={() => {
                  setMoreOpen(false);
                  setActivePanel(null);
                  setWorkbenchMode("custom");
                }}
              >
                {gt("Turn off assistant mode")}
              </MenuRow>
            </div>
          </PopoverPopup>
        </Popover>
      </nav>
    </div>
  );
}

/** Moves the rows that really took a step, together and at most every five seconds. */
function useSidebarBeat(
  threads: readonly EnvironmentThreadShell[],
  rows: readonly WorkRow<EnvironmentThreadShell>[],
  snapshot: Parameters<typeof behindWork>[0],
  botOwners: ReadonlyMap<string, string>,
) {
  const live = useAtomValue(liveShellEnvironmentIdsAtom);
  const [read] = useState(createProgressReader);
  const [beat] = useState(() => createBeat(playSidebarBeat));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- holds the beat timer and animations until unmount
  useEffect(
    () => () => {
      beat.dispose();
      stopSidebarMotion();
    },
    [beat],
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- feeds new steps to the beat timer, which moves DOM rows
  useEffect(() => {
    const progressed = read(threads, live);
    if (progressed.size === 0) return;
    const behind = behindWork(snapshot, threads, botOwners, progressed);
    if (behind.threads.size === 0) return;
    const targets: string[] = [];
    for (const row of rows) {
      if (
        [row.thread, ...row.children].some((thread) => behind.threads.has(workThreadKey(thread)))
      ) {
        targets.push(`row:${row.key}`);
      }
    }
    for (const bot of behind.bots) targets.push(`bot:${bot}`);
    beat.add(targets);
  }, [threads, live, rows, snapshot, botOwners, read, beat]);
}

function markWorkdeskHeader(header: HTMLDivElement | null) {
  const wrapper = header?.closest('[data-slot="sidebar-wrapper"]');
  if (!wrapper) return;
  wrapper.setAttribute("data-workdesk-header", "");
  return () => wrapper.removeAttribute("data-workdesk-header");
}
