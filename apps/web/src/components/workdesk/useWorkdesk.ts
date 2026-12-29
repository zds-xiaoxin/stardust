import { deskText } from "./deskText";
import {
  parseScopedThreadKey,
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  CommandId,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  ThreadId,
  type EnvironmentId,
  type ModelSelection,
  type OrgBot,
  type ScheduledTask,
  type ServerProvider,
} from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { isPersonalSkillPath } from "./workdeskSkillsLogic";
import {
  resolveProviderSkillSourceKind,
  resolveProviderSkillsForCwd,
} from "@t3tools/client-runtime/providerSkills";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useLocale, useMessages } from "gt-react";
import { useMemo } from "react";

import { useWorkflowEnvironmentIds } from "../workflows/useWorkflowEnvironmentIds";
import { workflowAttention } from "../workflows/workflowAttention";
import { useNowMinute } from "../../hooks/useNowMinute";
import { assistantOwnerAtom, findAssistantConversation, isAssistantTask } from "./assistantUse";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useOrgSnapshot } from "../../state/organization";
import { useEnvironmentQuery } from "../../state/query";
import { primaryServerProvidersAtom, serverEnvironment } from "../../state/server";
import { environmentThreadShells, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  composerDraftHasUserContent,
  useComposerDraftStore,
  type ComposerThreadTarget,
} from "../../composerDraftStore";
import { newThreadId, newMessageId } from "../../lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { useScratchProject } from "../../hooks/useScratchProject";
import { toastManager } from "../ui/toast";
import { uiText as text } from "../../i18n";
import { useHandleNewThread } from "../../hooks/useHandleNewThread";
import { useSnoozeWakeClock } from "../Sidebar.logic";
import type { OrcaBot } from "../orcaSidebar/orcaBotLogic";
import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { focusTaskBoardItem, requestTaskBoardCard, useTaskBoard } from "../../taskBoard";
import { useRightPanelStore } from "../../rightPanelStore";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import { projectInbox, type DeskEntry } from "./workdeskInbox";
import { openChiefDesk, routeHasComposer } from "./workdeskActions";
import { buildWorkRows, inWorkWindow, workdeskAttentionInput, type WorkRow } from "./workdeskLogic";
import { isDutyTask } from "./workdeskTeamLogic";
import { activeDeferrals, useWorkdeskStore, type WorkRef } from "./workdeskStore";

/** The work rows every workbench surface reads, from the same threads and org snapshot. */
export function useWorkdeskRows(attention = false, includeHistory = false): {
  readonly rows: WorkRow<EnvironmentThreadShell>[];
  readonly nowMs: number;
  readonly snapshot: ReturnType<typeof useOrgSnapshot>["snapshot"];
} {
  const threads = useVisibleThreadShells();
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const nowMinute = useNowMinute();
  const snoozeWakeClock = useSnoozeWakeClock(attention ? threads : []);
  const nowMs = Math.max(Date.parse(`${nowMinute}:00Z`), snoozeWakeClock);
  const { snapshot } = useOrgSnapshot();
  return useMemo(() => {
    const input = attention
      ? workdeskAttentionInput(threads, snapshot, nowMs)
      : { threads, snapshot };
    return {
      rows: buildWorkRows({ ...input, localVisits, nowMs, includeHistory }),
      nowMs,
      snapshot: input.snapshot,
    };
  }, [attention, threads, snapshot, nowMs, localVisits, includeHistory]);
}

/** Project titles by `environmentId:projectId`. */
export function useProjectTitle(): (
  thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">,
) => string {
  const projects = useProjects();
  const titles = new Map(
    projects.map((project) => [
      scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
      project.title,
    ]),
  );
  return (thread) =>
    titles.get(scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId))) ?? "";
}

/**
 * Opens a thread by id, closing any overlay page and returning the rail to 工作 (a thread is
 * always a piece of work); falls back to the primary environment.
 */
export function useOpenWorkThread(): (threadId: string, environmentId?: string | null) => void {
  const navigate = useNavigate();
  const threads = useVisibleThreadShells();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const setActivePanel = useOrcaBotStore((state) => state.setActivePanel);
  return (threadId, environmentId) => {
    const target =
      environmentId ??
      threads.find((candidate) => candidate.id === threadId)?.environmentId ??
      primaryEnvironmentId;
    if (!target) return;
    setActivePanel(null);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(target as never, ThreadId.make(threadId))),
    });
  };
}

export const threadKeyOf = (environmentId: string, threadId: string) =>
  scopedThreadKey(scopeThreadRef(environmentId as never, ThreadId.make(threadId)));

/** The scheduled tasks the user made (duties' own wake-up tasks are left out), live. */
export function useScheduledTasks(enabled = true): {
  readonly tasks: readonly ScheduledTask[];
  readonly allTasks: readonly ScheduledTask[];
  readonly environmentId: ReturnType<typeof usePrimaryEnvironmentId>;
} {
  const messages = useMessages();
  const environmentId = usePrimaryEnvironmentId();
  const query = useEnvironmentQuery(
    enabled && environmentId
      ? serverEnvironment.scheduledTasksLive({ environmentId, input: {} })
      : null,
    messages,
  );
  const allTasks = query.data?.tasks ?? [];
  return { tasks: allTasks.filter((task) => !isDutyTask(task)), allTasks, environmentId };
}

/**
 * Brings the main column back to a page with the chat column: settings, usage and the other full
 * pages have none. Returns to the last work item, else home.
 */
export function useEnsureChatRoute(): () => void {
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const setActivePanel = useOrcaBotStore((state) => state.setActivePanel);
  return () => {
    setActivePanel(null);
    if (routeHasComposer(pathname)) return;
    const lastItem = useWorkdeskStore.getState().lastItem;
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
  };
}

/** `environmentId:threadId` of every Bot's own conversation, mapped to its Bot id. */
export function useBotThreadOwners(): ReadonlyMap<string, string> {
  const { snapshot, live } = useOrgSnapshot();
  const botThreads = useWorkdeskStore((state) => state.botThreads);
  const localBots = useOrcaBotStore((state) => state.bots);
  const ownersAtom = useMemo(() => {
    const owners = new Map<string, string>();
    for (const bot of localBots) {
      if (bot.primaryThreadKey) owners.set(bot.primaryThreadKey, bot.id);
    }
    for (const [botId, ref] of Object.entries(botThreads)) {
      owners.set(threadKeyOf(ref.environmentId, ref.threadId), botId);
    }
    if (live)
      for (const [key, id] of owners)
        if (!snapshot.bots.some((b) => b.id === id)) owners.delete(key);
    return assistantOwnerAtom(owners, (key) => {
      const ref = parseScopedThreadKey(key);
      return ref ? environmentThreadShells.quietThreadShellAtom(ref) : null;
    });
  }, [botThreads, localBots, live, snapshot.bots]);
  return useAtomValue(ownersAtom);
}

/** The Bot whose own conversation this thread is, or null for work and plain threads. */
export function useBotOfThread(
  ref: { readonly environmentId: string; readonly threadId: string } | null,
): OrgBot | null {
  const owners = useBotThreadOwners();
  const { snapshot } = useOrgSnapshot();
  if (!ref) return null;
  const botId = owners.get(threadKeyOf(ref.environmentId, ref.threadId));
  return botId ? (snapshot.bots.find((bot) => bot.id === botId) ?? null) : null;
}

/**
 * A model the Bot's conversation is created with: its own; the chief's when that provider is
 * there; the project's default; a running provider's first model; else any provider's, or the
 * model the latest conversation in that project used. Creating the thread starts no run, so a
 * provider that is switched off still names a valid model (the sandbox and a fresh install have
 * every provider off, and the Bot must still get its own titled thread, never a draft).
 */
function botModelSelection(
  bot: OrgBot,
  providers: readonly ServerProvider[],
  projectDefault: ModelSelection | null,
  recent: readonly { readonly modelSelection: ModelSelection }[],
): ModelSelection | null {
  if (bot.modelSelection) return bot.modelSelection;
  const withModels = providers.filter((provider) => provider.models.length > 0);
  const usable = withModels.filter((provider) => provider.enabled);
  const ready = usable.filter(
    (provider) => provider.status === "ready" && provider.auth?.status !== "unauthenticated",
  );
  if (projectDefault && (!ready.length || ready.some((p) => p.instanceId === projectDefault.instanceId))) {
    return projectDefault;
  }
  const first = ready[0] ?? usable[0] ?? withModels[0];
  if (first) return { instanceId: first.instanceId, model: first.models[0]!.slug } as never;
  return recent[0]?.modelSelection ?? null;
}

/**
 * Opens a Bot's own ongoing conversation in the main column. Every Bot, the chief included, has
 * exactly one: the first open creates it as a real conversation titled with the Bot's name (not a
 * draft, so it is there to come back to), and every later click returns to that same thread. The
 * composer stays empty unless the caller opens it with a draft. Preserve any unsent user content.
 */
export function useOpenBotThread(
  destination: "desk" | "conversation" = "conversation",
): (bot: OrgBot, draft?: string, request?: string) => Promise<void> {
  const navigate = useNavigate();
  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const providers = useAtomValue(primaryServerProvidersAtom);
  const { handleNewThread, defaultProjectRef } = useHandleNewThread();
  const { scratchEnvironmentId, openScratchProject } = useScratchProject();
  const localBots = useOrcaBotStore((state) => state.bots);
  const { snapshot } = useOrgSnapshot();
  const createThread = useAtomCommand(threadEnvironment.create, { reportFailure: false });
  const remember = (botId: string, ref: WorkRef) => {
    useWorkdeskStore.getState().setBotThread(botId, ref);
    useOrcaBotStore
      .getState()
      .setBotPrimaryThread(botId, threadKeyOf(ref.environmentId, ref.threadId));
  };
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  return async (bot, draft, request) => {
    if (destination === "desk" && draft === undefined && !request) {
      useWorkdeskStore.getState().selectBot(bot.id);
      useOrcaBotStore.getState().setActivePanel({ kind: "chief", botId: bot.id });
      return;
    }
    const prefillDraft = (target: ComposerThreadTarget) => {
      if (!draft) return;
      const composer = useComposerDraftStore.getState();
      if (!composerDraftHasUserContent(composer.getComposerDraft(target))) {
        composer.setPrompt(target, draft);
      }
    };
    const openRef = async (ref: WorkRef, newModel?: ModelSelection) => {
      const target = scopeThreadRef(
        ref.environmentId as EnvironmentId,
        ThreadId.make(ref.threadId),
      );
      if (request) {
        const shell = threads.find(
          (t) => t.id === ref.threadId && t.environmentId === ref.environmentId,
        );
        const modelSelection = shell?.modelSelection ?? newModel;
        if (!modelSelection) throw new Error(deskText("没有可用模型", "No model available"));
        const result = await startTurn({
          environmentId: target.environmentId,
          input: {
            threadId: target.threadId,
            message: {
              messageId: newMessageId(),
              role: "user",
              text: request,
              attachments: [],
              ...(bot.isChief
                ? { context: { version: 1, records: [], chiefConversation: true } }
                : {}),
            },
            modelSelection,
            runtimeMode: shell?.runtimeMode ?? DEFAULT_RUNTIME_MODE,
            interactionMode: shell?.interactionMode ?? DEFAULT_PROVIDER_INTERACTION_MODE,
            dispatchMode: "queue",
            createdAt: new Date().toISOString(),
          },
        });
        if (result._tag !== "Success") throw new Error(deskText("提交失败", "Could not submit"));
      }
      prefillDraft(target);
      return navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(target),
      });
    };
    const store = useWorkdeskStore.getState();
    store.selectBot(bot.id);
    useOrcaBotStore.getState().setActivePanel(null);
    const local = localBots.find((candidate) => candidate.id === bot.id) ?? null;
    const available = (ref: WorkRef) => {
      const key = threadKeyOf(ref.environmentId, ref.threadId);
      return (
        !ref.threadId.startsWith("org-") &&
        !snapshot.workItems.some(
          (item) => item.threadId === ref.threadId || item.reviewThreadId === ref.threadId,
        ) &&
        !Object.entries(store.botThreads).some(
          ([id, other]) =>
            id !== bot.id && threadKeyOf(other.environmentId, other.threadId) === key,
        ) &&
        !localBots.some((other) => other.id !== bot.id && other.primaryThreadKey === key)
      );
    };
    const candidates = [
      store.botThreads[bot.id] ?? null,
      parseThreadKey(local?.primaryThreadKey ?? null),
    ].filter((ref): ref is WorkRef => ref !== null);
    const own = findAssistantConversation(threads, bot.name, candidates, available);
    if (own) {
      const ref = { environmentId: own.environmentId, threadId: own.id };
      const saved = store.botThreads[bot.id];
      if (
        saved?.threadId !== own.id ||
        saved.environmentId !== own.environmentId ||
        (local && local.primaryThreadKey !== threadKeyOf(own.environmentId, own.id))
      ) {
        remember(bot.id, ref);
      }
      await openRef(ref);
      return;
    }
    const live = projects.filter((project) => project.archivedAt == null);
    let project =
      live.find((candidate) => bot.projectIds.includes(candidate.id)) ??
      live.find(
        (candidate) =>
          defaultProjectRef !== null &&
          candidate.environmentId === defaultProjectRef.environmentId &&
          candidate.id === defaultProjectRef.projectId,
      ) ??
      live[0] ??
      null;
    if (!project) {
      // Open only the workspace. The normal bot flow below owns the conversation.
      const environmentId = scratchEnvironmentId(null);
      const failure = text("Reconnect to this device to start a conversation.");
      if (!environmentId) {
        if (request) throw new Error(failure);
        toastManager.add({ type: "error", title: failure });
        return;
      }
      project = await openScratchProject(environmentId, failure);
      if (!project) {
        if (request) throw new Error(failure);
        return;
      }
      if (!request && useWorkdeskStore.getState().teamBotId !== bot.id) return;
    }
    const recent = threads
      .filter((thread) => !thread.deletedAt && !isAssistantTask(thread) && thread.modelSelection)
      .toSorted(
        (a, b) =>
          Number(b.projectId === project.id) - Number(a.projectId === project.id) ||
          (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0),
      );
    const modelSelection = botModelSelection(
      bot,
      providers,
      (project as { readonly defaultModelSelection?: ModelSelection | null })
        .defaultModelSelection ?? null,
      recent,
    );
    if (modelSelection) {
      const threadId = newThreadId();
      const result = await createThread({
        environmentId: project.environmentId,
        input: {
          commandId: CommandId.make(`workdesk-bot:${bot.id}:${threadId}`),
          threadId,
          projectId: project.id,
          title: bot.name,
          modelSelection,
          runtimeMode: DEFAULT_RUNTIME_MODE,
          interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
          branch: null,
          worktreePath: null,
          createdAt: new Date().toISOString(),
        } as never,
      });
      if (result._tag === "Success") {
        const ref = { environmentId: project.environmentId, threadId };
        remember(bot.id, ref);
        if (
          useWorkdeskStore.getState().teamBotId !== bot.id ||
          useOrcaBotStore.getState().activePanel
        )
          return;
        await openRef(ref, modelSelection);
        return;
      }
    }
    if (request) throw new Error(deskText("无法打开总管家", "Could not open the chief"));
    // No model can start a conversation here (every provider is off): an empty draft, still
    // remembered as the Bot's, still with nothing in the composer.
    const created = await handleNewThread(scopeProjectRef(project.environmentId, project.id), {
      forceNew: true,
    });
    if (!created) return;
    prefillDraft(created.draftId);
    remember(bot.id, { environmentId: project.environmentId, threadId: created.threadId });
  };
}

/** The skills `$` can call, by name: every running provider's own, without duplicates. */
export interface WorkbenchSkill {
  readonly name: string;
  readonly description: string | null;
  readonly displayName: string | null;
  readonly path: string;
  readonly source: ReturnType<typeof resolveProviderSkillSourceKind>;
  /** The agents that can run it, e.g. ["Claude", "Codex"]. */
  readonly agents: readonly string[];
}

export function useWorkbenchSkills(): ReadonlyArray<WorkbenchSkill> {
  const providers = useAtomValue(primaryServerProvidersAtom);
  const byName = new Map<string, WorkbenchSkill>();
  for (const provider of providers) {
    if (!provider.enabled) continue;
    const agent = provider.displayName ?? provider.driver;
    for (const skill of resolveProviderSkillsForCwd(provider, null)) {
      if (!skill.enabled || skill.userInvocable === false) continue;
      const known = byName.get(skill.name);
      if (known) {
        if (!known.agents.includes(agent))
          byName.set(skill.name, { ...known, agents: [...known.agents, agent] });
        continue;
      }
      byName.set(skill.name, {
        name: skill.name,
        description: skill.shortDescription ?? skill.description ?? null,
        displayName: skill.displayName ?? null,
        path: skill.path,
        source: isPersonalSkillPath(skill.path)
          ? "personal"
          : resolveProviderSkillSourceKind(skill),
        agents: [agent],
      });
    }
  }
  return [...byName.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

function parseThreadKey(key: string | null): WorkRef | null {
  if (!key) return null;
  const split = key.indexOf(":");
  if (split <= 0) return null;
  return { environmentId: key.slice(0, split), threadId: key.slice(split + 1) };
}

/** The local copy of an org Bot the settings dialog and the standing brief read. */
export function legacyBotOf(orgBot: OrgBot, local: readonly OrcaBot[]): OrcaBot {
  return (
    local.find((item) => item.id === orgBot.id) ?? {
      id: orgBot.id,
      name: orgBot.name,
      avatar: orgBot.avatar,
      accent: "violet",
      isChief: orgBot.isChief,
      primaryThreadKey: null,
      role: orgBot.role,
      soul: orgBot.soul,
      memory: orgBot.memory,
      projectKeys: [],
      keywords: [],
      threadKeys: [],
      excludedThreadKeys: [],
      collapsed: false,
      createdAt: orgBot.createdAt,
    }
  );
}

/** Derived from the same live stores in every surface. No copied counts or stale handlers. */
export function useDeskInbox() {
  return useInboxFromRows(useWorkdeskRows(true));
}

export function useSidebarInbox() {
  const history = useWorkdeskRows(true, true);
  const rows = useMemo(
    () => history.rows.filter((row) => inWorkWindow(row, history.nowMs)),
    [history],
  );
  const inbox = useInboxFromRows({ ...history, rows });
  return { inbox, rows: history.rows };
}

const EMPTY_LIST: readonly never[] = [];

function useInboxFromRows({ rows, nowMs, snapshot }: ReturnType<typeof useWorkdeskRows>) {
  const owners = useBotThreadOwners();
  const answered = useWorkdeskStore((state) => state.answeredSignalIds);
  const skipped = Object.keys(
    activeDeferrals(
      useWorkdeskStore((state) => state.deferredUntil),
      Date.now(),
    ),
  );
  const visits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const board = useTaskBoard((state) => (state.error ? null : state.data));
  const { allTasks, environmentId } = useScheduledTasks();
  const workflowEnabled = useWorkflowEnvironmentIds().some((id) => id === environmentId);
  const live = useEnvironmentQuery(
    environmentId && workflowEnabled
      ? serverEnvironment.workflowsLive({ environmentId, input: {} })
      : null,
  );
  const workflows = useMemo(() => (live.data ? workflowAttention(live.data) : []), [live.data]);
  // A progress tick need not rebuild every judgment. Check expiry on each render, but
  // keep empty inputs stable. The queue also resolves localized labels internally.
  const locale = useLocale();
  const deferred = skipped.length ? skipped : EMPTY_LIST;
  const scheduled = allTasks.length ? allTasks : EMPTY_LIST;
  return useMemo(
    () =>
      projectInbox({
        rows,
        nowMs,
        snapshot,
        owners,
        answered,
        skipped: deferred,
        visits,
        board: board?.tasks ?? [],
        scheduled,
        workflows,
      }),
    [rows, nowMs, snapshot, owners, answered, deferred, visits, board, scheduled, workflows, locale],
  );
}

export function useOpenInboxEntry() {
  const navigate = useNavigate();
  const primary = usePrimaryEnvironmentId();
  const target = useThreadRouteTarget();
  const threads = useVisibleThreadShells();
  const openThread = useOpenWorkThread();
  return (entry: DeskEntry) => {
    if (entry.id.startsWith("workflow:")) {
      useOrcaBotStore.getState().setActivePanel(null);
      void navigate({
        to: "/workflows",
        search: { run: entry.id.slice(9), ...(primary ? { env: primary } : {}) },
      });
    } else if (entry.automationId) {
      useOrcaBotStore
        .getState()
        .setActivePanel({ kind: "automations", taskId: entry.automationId });
    } else if (entry.boardFolder) {
      const task = useTaskBoard.getState().data?.tasks.find((t) => t.folder === entry.boardFolder);
      const source = threads.find((t) => task?.sessions.includes(t.id)) ?? threads[0];
      const ref =
        target?.kind === "server"
          ? target.threadRef
          : source
            ? scopeThreadRef(source.environmentId, source.id)
            : null;
      if (!ref) return;
      focusTaskBoardItem(entry.boardFolder);
      requestTaskBoardCard(entry.boardFolder);
      useRightPanelStore.getState().open(ref, "tasks");
      if (target?.kind !== "server") openThread(ref.threadId, ref.environmentId);
      else useOrcaBotStore.getState().setActivePanel(null);
    } else if (entry.itemId) openChiefDesk(entry.itemId, entry.signal?.decision?.id);
    else if (entry.signal?.decision) {
      openChiefDesk(undefined, entry.signal.decision.id);
    } else if (entry.row)
      openThread(entry.signal?.threadId ?? entry.row.thread.id, entry.row.thread.environmentId);
  };
}
