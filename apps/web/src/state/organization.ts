import {
  ORG_WS_METHODS,
  type EnvironmentId,
  type OrgAnswerDecisionInput,
  type OrgDraftBotInput,
  type OrgBotDraft,
  type OrgBot,
  type OrgAssignment,
  type OrgDispatchInput,
  type OrgDispatchResult,
  type OrgSnapshot,
  type OrgWorkKind,
} from "@t3tools/contracts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "@t3tools/client-runtime/state/runtime";
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

import { uiText } from "../i18n";
import { emptyOrgSnapshot, legacyBotToOrgBot } from "../components/organization/orgLogic";
import { useOrcaBotStore } from "../components/orcaSidebar/orcaBotStore";
import { connectionAtomRuntime } from "../connection/runtime";
import { usePrimaryEnvironmentId } from "./environments";
import { useEnvironmentQuery } from "./query";
import { useAtomCommand } from "./use-atom-command";

/**
 * The organization layer as the web sees it: one live snapshot from the server and the commands
 * that change it. Pages read `useOrgSnapshot()`; nothing here keeps its own copy of Bots or work.
 */

export const organizationEnvironment = {
  snapshotLive: createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
    label: "environment-data:org:snapshot-live",
    tag: ORG_WS_METHODS.subscribe,
  }),
  previewAssignment: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:preview-assignment",
    tag: ORG_WS_METHODS.previewAssignment,
  }),
  dispatch: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:dispatch",
    tag: ORG_WS_METHODS.dispatch,
  }),
  resultCard: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:result-card",
    tag: ORG_WS_METHODS.resultCard,
  }),
  answerDecision: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:answer-decision",
    tag: ORG_WS_METHODS.answerDecision,
  }),
  deleteBot: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:delete-bot",
    tag: ORG_WS_METHODS.deleteBot,
  }),
  draftBot: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:draft-bot",
    tag: ORG_WS_METHODS.draftBot,
  }),
  upsertBot: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:upsert-bot",
    tag: ORG_WS_METHODS.upsertBot,
  }),
  setDutyActive: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:set-duty-active",
    tag: ORG_WS_METHODS.setDutyActive,
  }),
  revokeDuty: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:revoke-duty",
    tag: ORG_WS_METHODS.revokeDuty,
  }),
  convertWorkItem: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:convert-work-item",
    tag: ORG_WS_METHODS.convertWorkItem,
  }),
  cancelWorkItem: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:cancel-work-item",
    tag: ORG_WS_METHODS.cancelWorkItem,
  }),
  importLegacyBots: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "environment-data:org:import-legacy-bots",
    tag: ORG_WS_METHODS.importLegacyBots,
  }),
};

/** Client-side organization preferences; the server reads none of them yet. */
interface OrgPrefsState {
  /** Quota popover 「快用完时先暂停低优先级职责」. */
  readonly pauseLowPriorityDuties: boolean;
  /** Bots kept by older builds went to the server once. */
  readonly legacyImportedAt: string | null;
  /** The last time the overview was opened, for 「你离开的这段时间」. */
  readonly lastOverviewAt: string | null;
  setPauseLowPriorityDuties: (value: boolean) => void;
  markLegacyImported: (at: string) => void;
  markOverviewSeen: (at: string) => void;
}

export const useOrgPrefs = create<OrgPrefsState>()(
  persist(
    (set) => ({
      pauseLowPriorityDuties: true,
      legacyImportedAt: null,
      lastOverviewAt: null,
      setPauseLowPriorityDuties: (pauseLowPriorityDuties) => set({ pauseLowPriorityDuties }),
      markLegacyImported: (legacyImportedAt) => set({ legacyImportedAt }),
      markOverviewSeen: (lastOverviewAt) => set({ lastOverviewAt }),
    }),
    { name: "stardust:org-prefs:v1" },
  ),
);

/**
 * Tests and screenshots set a snapshot here; when present it wins over the live subscription.
 */
export const useOrgSnapshotOverride = create<{ snapshot: OrgSnapshot | null }>(() => ({
  snapshot: null,
}));

export interface OrgView {
  readonly snapshot: OrgSnapshot;
  /** False until the server answered; Bots then come from browser storage. */
  readonly live: boolean;
  readonly error: string | null;
}

/** The live snapshot, filled by `OrgSnapshotSync`; leaf components read it without subscribing. */
export const useOrgLiveSnapshot = create<{
  readonly snapshot: OrgSnapshot | null;
  readonly error: string | null;
}>(() => ({ snapshot: null, error: null }));

/**
 * Subscribes to the organization snapshot of the primary environment once for the whole app
 * and publishes it to `useOrgLiveSnapshot`. Mounted by the app layout.
 */
export function OrgSnapshotSync() {
  const environmentId = usePrimaryEnvironmentId();
  const query = useEnvironmentQuery(
    environmentId ? organizationEnvironment.snapshotLive({ environmentId, input: {} }) : null,
  );
  const data = query.data;
  const error = query.error;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the one app-wide subscription to a plain store so thread rows, headers and the picker read it without each opening a subscription
  useEffect(() => {
    useOrgLiveSnapshot.setState({ snapshot: data ?? null, error });
  }, [data, error]);
  return null;
}

/** The organization snapshot, falling back to the Bots kept in this browser until it loads. */
export function useOrgSnapshot(): OrgView {
  const override = useOrgSnapshotOverride((state) => state.snapshot);
  const live = useOrgLiveSnapshot((state) => state.snapshot);
  const error = useOrgLiveSnapshot((state) => state.error);
  const legacyBots = useOrcaBotStore((state) => state.bots);
  return useMemo(() => {
    if (override) return { snapshot: override, live: true, error: null };
    if (live) return { snapshot: live, live: true, error: null };
    return {
      snapshot: {
        ...emptyOrgSnapshot(),
        bots: legacyBots.map((bot) => legacyBotToOrgBot(bot, bot.createdAt)),
      },
      live: false,
      error,
    };
  }, [override, live, legacyBots, error]);
}

export type OrgCommandResult<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly message: string };

function settle<A>(result: {
  readonly _tag: string;
  readonly value?: unknown;
}): OrgCommandResult<A> {
  if (result._tag === "Success") return { ok: true, value: result.value as A };
  return { ok: false, message: uiText("The team service is not responding. Try again shortly.") };
}

function noEnvironment<A>(): Promise<OrgCommandResult<A>> {
  return Promise.resolve({ ok: false, message: uiText("Waiting for the Stardust service.") });
}

/** Every organization command, bound to the primary environment. */
export function useOrgCommands() {
  const environmentId = usePrimaryEnvironmentId();
  const preview = useAtomCommand(organizationEnvironment.previewAssignment, {
    label: "org preview",
  });
  const dispatch = useAtomCommand(organizationEnvironment.dispatch, { label: "org dispatch" });
  const answer = useAtomCommand(organizationEnvironment.answerDecision, {
    label: "org answer decision",
  });
  const remove = useAtomCommand(organizationEnvironment.deleteBot, { label: "org delete bot" });
  const draft = useAtomCommand(organizationEnvironment.draftBot, { label: "org draft bot" });
  const upsert = useAtomCommand(organizationEnvironment.upsertBot, { label: "org upsert bot" });
  const setDuty = useAtomCommand(organizationEnvironment.setDutyActive, {
    label: "org set duty active",
  });
  const revoke = useAtomCommand(organizationEnvironment.revokeDuty, { label: "org revoke duty" });
  const convert = useAtomCommand(organizationEnvironment.convertWorkItem, {
    label: "org convert work item",
  });
  const cancel = useAtomCommand(organizationEnvironment.cancelWorkItem, {
    label: "org cancel work item",
  });
  const run = <A>(
    call: (
      environmentId: EnvironmentId,
    ) => Promise<{ readonly _tag: string; readonly value?: unknown }>,
  ): Promise<OrgCommandResult<A>> =>
    environmentId ? call(environmentId).then((result) => settle<A>(result)) : noEnvironment<A>();
  return {
    previewAssignment: (input: OrgDispatchInput) =>
      run<OrgAssignment>((id) => preview({ environmentId: id, input })),
    dispatch: (input: OrgDispatchInput) =>
      run<OrgDispatchResult>((id) => dispatch({ environmentId: id, input })),
    answerDecision: (input: OrgAnswerDecisionInput) =>
      run<unknown>((id) => answer({ environmentId: id, input })),
    deleteBot: (botId: string, threadIds: string[]) =>
      run<unknown>((id) => remove({ environmentId: id, input: { botId, threadIds } })),
    draftBot: async (input: OrgDraftBotInput) => {
      try {
        const result = await run<OrgBotDraft | null>((id) => draft({ environmentId: id, input }));
        return result.ok ? result.value : null;
      } catch {
        return null;
      }
    },
    upsertBot: (bot: OrgBot) => run<unknown>((id) => upsert({ environmentId: id, input: { bot } })),
    setDutyActive: (dutyId: string, active: boolean) =>
      run<unknown>((id) => setDuty({ environmentId: id, input: { dutyId, active } })),
    revokeDuty: (dutyId: string) =>
      run<unknown>((id) => revoke({ environmentId: id, input: { dutyId } })),
    convertWorkItem: (workItemId: string, kind: OrgWorkKind) =>
      run<unknown>((id) => convert({ environmentId: id, input: { workItemId, kind } })),
    cancelWorkItem: (workItemId: string) =>
      run<unknown>((id) => cancel({ environmentId: id, input: { workItemId } })),
  };
}

/**
 * Sends the Bots older builds kept in `stardust:orca-bots:v2` to the server once. The server
 * merges them over its seeded defaults; after a success the browser copy is only a fallback.
 */
let legacyImportStarted = false;

export function useLegacyBotImport() {
  const environmentId = usePrimaryEnvironmentId();
  const importedAt = useOrgPrefs((state) => state.legacyImportedAt);
  const markImported = useOrgPrefs((state) => state.markLegacyImported);
  const importBots = useAtomCommand(organizationEnvironment.importLegacyBots, {
    label: "org import legacy bots",
    reportFailure: false,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time migration of browser-stored Bots to the server once an environment connects
  useEffect(() => {
    if (!environmentId || importedAt !== null || legacyImportStarted) return;
    if (typeof localStorage === "undefined" || !localStorage.getItem("stardust:orca-bots:v2")) {
      markImported(new Date().toISOString());
      return;
    }
    const nowIso = new Date().toISOString();
    const bots = useOrcaBotStore.getState().bots.map((bot) => legacyBotToOrgBot(bot, nowIso));
    legacyImportStarted = true;
    void importBots({ environmentId, input: { bots } }).then((result) => {
      if (result._tag === "Success") markImported(nowIso);
      else legacyImportStarted = false;
    });
  }, [environmentId, importedAt, importBots, markImported]);
}
