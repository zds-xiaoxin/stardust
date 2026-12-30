import * as Schema from "effect/Schema";
import { ModelSelection } from "./modelSelection.ts";

/**
 * The organization layer: Bots, the work they own, and what they need from the user.
 *
 * The server owns this state (a separate store, not the main event database) so Bots keep
 * working while no window is open. The web client only reads it and sends commands.
 */

const Id = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200));
const Text = Schema.String.check(Schema.isMaxLength(20_000));
const ShortText = Schema.String.check(Schema.isMaxLength(2_000));
const IsoDate = Schema.String;

export const OrgBotAccent = Schema.Literals(["violet", "blue", "orange", "green", "pink", "gray"]);
export type OrgBotAccent = typeof OrgBotAccent.Type;

/**
 * The avatar the user picked. Plain strings, so an older build reads a shape or colour it does
 * not know and draws its own default instead of rejecting the Bot.
 */
export const OrgBotLook = Schema.Struct({ shape: Id, color: Id });
export type OrgBotLook = typeof OrgBotLook.Type;

export const OrgBot = Schema.Struct({
  id: Id,
  name: ShortText,
  /** One character shown in the avatar. */
  avatar: ShortText,
  accent: OrgBotAccent,
  /**
   * Absent: the automatic look. On a save, absent keeps what the server has (older clients drop
   * the field) and null goes back to automatic.
   */
  look: Schema.optionalKey(Schema.NullOr(OrgBotLook)),
  /** The chief plans and dispatches; every other Bot is a role under it. */
  isChief: Schema.Boolean,
  role: ShortText,
  soul: Text,
  memory: Text,
  /** The model this Bot runs on; null lets automatic routing choose per task. */
  modelSelection: Schema.NullOr(ModelSelection),
  /** What the Bot may do without asking, in plain words (shown in the settings row). */
  authority: ShortText,
  /** Daily spend cap in USD across all of this Bot's work; null means no cap. */
  dailyBudgetUsd: Schema.NullOr(Schema.Number),
  projectIds: Schema.Array(Id),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type OrgBot = typeof OrgBot.Type;

/** A task finishes; a duty stays until the user revokes it and wakes on a schedule or event. */
export const OrgWorkKind = Schema.Literals(["task", "duty"]);
export type OrgWorkKind = typeof OrgWorkKind.Type;

export const OrgWorkSource = Schema.Literals([
  /** The user dispatched it. */
  "user",
  /** A duty round produced it. */
  "duty",
  /** A Bot split it from larger work or promised it in a round status. */
  "bot",
]);
export type OrgWorkSource = typeof OrgWorkSource.Type;

export const OrgWorkStatus = Schema.Literals([
  "queued",
  "running",
  "reviewing",
  "waiting_user",
  "blocked",
  "done",
  "cancelled",
]);
export type OrgWorkStatus = typeof OrgWorkStatus.Type;

/** Names and directory identity only. File contents stay out of the organization snapshot. */
export const OrgTaskFiles = Schema.Struct({
  root: ShortText,
  directoryId: Id,
  worker: Schema.Array(Id),
  reviewer: Schema.Array(Id),
});
export type OrgTaskFiles = typeof OrgTaskFiles.Type;
export const OrgAssignment = Schema.Struct({
  worker: ModelSelection,
  reviewer: ModelSelection,
  usesCodex: Schema.Boolean,
  workerAccount: ShortText,
  reviewerAccount: ShortText,
  files: Schema.optionalKey(OrgTaskFiles),
});
export type OrgAssignment = typeof OrgAssignment.Type;

// Versioned link. A later amendment never satisfies the original prerequisite.
const OrgDependency = Schema.Struct({ itemId: Id, expectedThreadId: Id });
/** Only the authenticated client supplies the brief. Never decoded from a round report. */
export const OrgArticleBrief = Schema.Struct({
  title: Id,
  body: Text,
  titleBox: Schema.optionalKey(
    Schema.Struct({
      coverSha256: Id,
      x: Schema.Int,
      y: Schema.Int,
      width: Schema.Int,
      height: Schema.Int,
    }),
  ),
});
export type OrgArticleBrief = typeof OrgArticleBrief.Type;
export const OrgCardCheck = Schema.Struct({
  name: Schema.Literals(["文件都在", "标题在", "图和来源在", "正文没改", "小图不缺字"]),
  status: Schema.Literals(["pass", "fail", "unchecked"]),
  evidence: Schema.String,
  hash: Schema.String,
});
export type OrgCardCheck = typeof OrgCardCheck.Type;
export const OrgCardReceipt = Schema.Struct({
  layoutVersion: Schema.optionalKey(Schema.String),
  sourceSha256: Schema.optionalKey(Schema.String),
  sourceChanged: Schema.optionalKey(Schema.Boolean),
  currentSourceSha256: Schema.optionalKey(Id),
  hash: Schema.String,
  revision: Schema.String,
  files: Schema.Array(Schema.Struct({ name: Schema.String, sha256: Schema.String })),
  checks: Schema.Array(OrgCardCheck),
  unchecked: Schema.Array(Schema.String),
  differences: Schema.Array(
    Schema.Struct({ at: Schema.Int, removed: Schema.Int, added: Schema.Int }),
  ),
});
export type OrgCardReceipt = typeof OrgCardReceipt.Type;
export const OrgResultCard = Schema.Struct({
  itemId: Id,
  version: Schema.Int,
  sequence: Schema.Int,
  status: Schema.Literals([
    "working",
    "failed",
    "unchecked",
    "ready",
    "stale",
    "adopted",
    "undone",
    "blocked",
  ]),
  adoptedHash: Schema.NullOr(Schema.String),
  versions: Schema.Array(
    Schema.Struct({ version: Schema.Int, hash: Schema.String, reviewed: Schema.Boolean }),
  ),
  receipt: Schema.NullOr(OrgCardReceipt),
  copy: Schema.optionalKey(
    Schema.Struct({ html: Schema.String, plainText: Schema.String, layoutVersion: Schema.String }),
  ),
  preview: Schema.optionalKey(
    Schema.Struct({
      title: Schema.String,
      body: Schema.String,
      layout: Schema.Array(
        Schema.Struct({
          kind: Schema.Literals(["open", "close", "text", "image", "break"]),
          value: Schema.String,
        }),
      ),
      images: Schema.Array(Schema.Struct({ name: Schema.String, pngBase64: Schema.String })),
    }),
  ),
});
export type OrgResultCard = typeof OrgResultCard.Type;
export const OrgResultCardInput = Schema.Struct({
  itemId: Id,
  action: Schema.Literals(["get", "recheck", "adopt", "undo", "revise", "redoOriginal", "select"]),
  sequence: Schema.optionalKey(Schema.Int),
  hash: Schema.optionalKey(Id),
  currentSourceSha256: Schema.optionalKey(Id),
  version: Schema.optionalKey(Schema.Int),
  text: Schema.optionalKey(ShortText),
  preview: Schema.optionalKey(Schema.Boolean),
});
export type OrgResultCardInput = typeof OrgResultCardInput.Type;

export const OrgWorkItem = Schema.Struct({
  resultVersion: Schema.optionalKey(Schema.Int),
  dependsOn: Schema.optionalKey(OrgDependency),
  awaitingPredecessor: Schema.optionalKey(Schema.Boolean),
  acceptedSummary: Schema.optionalKey(ShortText),
  /** One stable item. Each change gets a new execution thread and a new review. */
  originThreadId: Schema.optionalKey(Id),
  originRunId: Schema.optionalKey(Id),
  dispatchKey: Schema.optionalKey(Id),
  priorVersions: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        threadId: Id,
        goal: Text,
        changedAt: IsoDate,
        resultSummary: Schema.optionalKey(ShortText),
        reviewSummary: Schema.optionalKey(ShortText),
        reviewThreadId: Schema.optionalKey(Id),
        dispatchKey: Schema.optionalKey(Id),
        evidence: Schema.optionalKey(Text),
        reviewEvidence: Schema.optionalKey(Text),
      }),
    ),
  ),
  id: Id,
  botId: Id,
  title: ShortText,
  goal: Text,
  source: OrgWorkSource,
  status: OrgWorkStatus,
  /** The duty this item belongs to, if any. */
  dutyId: Schema.NullOr(Id),
  parentItemId: Schema.NullOr(Id),
  projectId: Id,
  /** The thread doing the work, once started. */
  threadId: Schema.NullOr(Id),
  /** Human label of who does it, e.g. "Codex → 复核 Sonnet". */
  workerLabel: Schema.NullOr(ShortText),
  /** How the Bot will judge it done. */
  acceptance: Schema.NullOr(ShortText),
  /** Optional on older work items. A managed delivery keeps its worker and reviewer pinned. */
  reviewerBotId: Schema.optionalKey(Id),
  allowLocalReceipt: Schema.optionalKey(Schema.Boolean),
  taskFiles: Schema.optionalKey(OrgTaskFiles),
  workerModel: Schema.optionalKey(ModelSelection),
  reviewerModel: Schema.optionalKey(ModelSelection),
  reviewThreadId: Schema.optionalKey(Id),
  reviewSummary: Schema.optionalKey(ShortText),
  evidence: Schema.optionalKey(Text),
  reviewEvidence: Schema.optionalKey(Text),
  /** A separate, attributable review of this exact worker run. */
  reviewForRunId: Schema.optionalKey(Id),
  retryCount: Schema.optionalKey(Schema.Int),
  autoDelivered: Schema.optionalKey(Schema.Boolean),
  revisionCount: Schema.optionalKey(Schema.Int),
  /** Short result once done or blocked. */
  resultSummary: Schema.NullOr(ShortText),
  /** Steps done / total when known. */
  progress: Schema.NullOr(Schema.Struct({ done: Schema.Int, total: Schema.Int })),
  costUsd: Schema.Number,
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type OrgWorkItem = typeof OrgWorkItem.Type;

export const OrgDutySchedule = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("fixed_time"),
    timeOfDay: Schema.String,
    weekdays: Schema.optionalKey(
      Schema.Array(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 6 }))),
    ),
  }),
  Schema.Struct({ type: Schema.Literal("interval"), everyMs: Schema.Int }),
]);
export type OrgDutySchedule = typeof OrgDutySchedule.Type;

export const OrgDuty = Schema.Struct({
  id: Id,
  botId: Id,
  title: ShortText,
  goal: Text,
  active: Schema.Boolean,
  schedule: OrgDutySchedule,
  /** The thread each round posts into. */
  threadId: Schema.NullOr(Id),
  roundCount: Schema.Int,
  lastRoundSummary: Schema.NullOr(ShortText),
  lastRoundAt: Schema.NullOr(IsoDate),
  nextWakeAt: Schema.NullOr(IsoDate),
  budgetUsdPerRound: Schema.NullOr(Schema.Number),
  createdAt: IsoDate,
  updatedAt: IsoDate,
});
export type OrgDuty = typeof OrgDuty.Type;

export const OrgDecisionKind = Schema.Literals([
  /** The user must choose. */
  "decision",
  /** Something only the user can do (log in, quit the app to swap a build, pay). */
  "help",
  /** The Bot questions an earlier direction and brings evidence. */
  "challenge",
]);
export type OrgDecisionKind = typeof OrgDecisionKind.Type;

export const OrgDecisionOption = Schema.Struct({
  id: Id,
  label: ShortText,
  impact: Schema.NullOr(ShortText),
  /** Exact file already attached to this decision's thread. The renderer resolves an artifact ID. */
  previewPath: Schema.optionalKey(ShortText),
});
export type OrgDecisionOption = typeof OrgDecisionOption.Type;

export const OrgDecision = Schema.Struct({
  id: Id,
  botId: Id,
  kind: OrgDecisionKind,
  /** Only this item waits on the answer; everything else keeps going. */
  workItemId: Schema.NullOr(Id),
  threadId: Schema.NullOr(Id),
  question: ShortText,
  background: Schema.NullOr(ShortText),
  evidence: Schema.NullOr(Text),
  options: Schema.Array(OrgDecisionOption),
  recommendedOptionId: Schema.NullOr(Id),
  status: Schema.Literals(["open", "answered", "dismissed"]),
  answer: Schema.NullOr(
    Schema.Struct({ optionId: Schema.NullOr(Id), text: Schema.NullOr(ShortText), at: IsoDate }),
  ),
  createdAt: IsoDate,
});
export type OrgDecision = typeof OrgDecision.Type;

/** What a Bot hands the system at the end of every round instead of a promise in prose. */
const deliveryFields = {
  evidence: Schema.optionalKey(Text),
  verdict: Schema.optionalKey(Schema.Literals(["pass", "return", "blocked"])),
};

export const OrgRoundStatus = Schema.Struct({
  ...deliveryFields,
  id: Id,
  botId: Id,
  threadId: Id,
  runId: Schema.NullOr(Id),
  completed: Schema.Array(ShortText),
  /** Work the round started or queued; each becomes a work item. */
  started: Schema.Array(Schema.Struct({ title: ShortText, workItemId: Schema.NullOr(Id) })),
  /** When and why the Bot wakes next, in plain words. */
  nextWake: Schema.NullOr(ShortText),
  decisionIds: Schema.Array(Id),
  costUsd: Schema.Number,
  /** True when the Bot ended without reporting and the system recorded it after one reminder. */
  missing: Schema.Boolean,
  reportedAt: IsoDate,
});
export type OrgRoundStatus = typeof OrgRoundStatus.Type;

export const OrgReportRoundInput = Schema.Struct({
  ...deliveryFields,
  completed: Schema.Array(ShortText).check(Schema.isMaxLength(30)),
  started: Schema.Array(
    Schema.Struct({
      title: ShortText,
      goal: Text,
      workerHint: Schema.optionalKey(ShortText),
      botId: Schema.optionalKey(Id),
    }),
  ).check(Schema.isMaxLength(12)),
  decisions: Schema.Array(
    Schema.Struct({
      kind: OrgDecisionKind,
      question: ShortText,
      background: ShortText,
      evidence: Schema.optionalKey(Text),
      options: Schema.Array(OrgDecisionOption).check(Schema.isMaxLength(12)),
      recommendedOptionId: Schema.optionalKey(Id),
    }),
  ).check(Schema.isMaxLength(12)),
  nextWake: Schema.optionalKey(ShortText),
});
export type OrgReportRoundInput = typeof OrgReportRoundInput.Type;

export const OrgBotUsage = Schema.Struct({
  botId: Id,
  usdToday: Schema.Number,
  /** Spent between 22:00 and 08:00 local, the "while you were away" figure. */
  usdOvernight: Schema.Number,
});
export type OrgBotUsage = typeof OrgBotUsage.Type;

export const OrgSnapshot = Schema.Struct({
  bots: Schema.Array(OrgBot),
  duties: Schema.Array(OrgDuty),
  workItems: Schema.Array(OrgWorkItem),
  decisions: Schema.Array(OrgDecision),
  /** Most recent rounds, newest first, capped by the server. */
  rounds: Schema.Array(OrgRoundStatus),
  usage: Schema.Array(OrgBotUsage),
  /** Spend from threads no Bot owns (the user's own chats) today. */
  userUsdToday: Schema.Number,
  /** All Bots' combined daily cap; null means none. */
  totalBotBudgetUsd: Schema.NullOr(Schema.Number),
  generatedAt: IsoDate,
});
export type OrgSnapshot = typeof OrgSnapshot.Type;

// Shared by intake and dispatch. A route preview or idempotency key grants no authority.
export function orgSensitive(text: string, acceptance?: string | null) {
  // These exact built-in criteria prohibit external action; custom criteria
  // can themselves request external effects and must be checked as well.
  if (
    acceptance &&
    acceptance !== "Verify the latest goal, scope and evidence. Do not publish or pay." &&
    acceptance !== "按最新要求核对范围和交付证据，不发布、不付费。" &&
    orgSensitive(acceptance)
  )
    return true;
  return /发布|发版|上传|外发|发送|发给|发至|发到|推送|群发|通知他人|共享|外传|转发|付费|充值|花费|购买|付款|支付|下单|转账|删除|删掉|移除|清空|覆盖|清理|权限|授权|部署|上线|\b(?:publish|release|upload|send|share|email|push|post|pay|purchase|buy|charge|recharge|order|delete|remove|clear|wipe|overwrite|chmod|chown|permissions?|deploy|rm)\b/iu.test(
    text
      .replaceAll(
        "\n\nLatest change (supersedes conflicting instructions within the original permissions)\n",
        "\n",
      )
      .replaceAll("\n\n最新变更（冲突部分以本条为准，保留原授权边界）\n", "\n")
      .normalize("NFKC")
      .replace(/[\u200b-\u200d\ufeff]/gu, "")
      .replace(/([\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/gu, "$1"),
  );
}
export function orgNeedsAcceptance(goal: string, acceptance?: string | null) {
  return (
    orgSensitive(goal, acceptance) ||
    /先给我|给我(?:审|看|确认|验收)|我来审|等我|我(?:审|验收|确认|过目|批准)|让我看|由我把关|人工(?:验收|审核|确认)|等(?:待)?(?:用户|本人)?(?:确认|验收|批准)|先审|先看|待确认|手动验收|my (?:review|approval|confirmation)|wait for (?:me|approval)|human review/iu.test(
      goal + "\n" + (acceptance ?? ""),
    )
  );
}
export const OrgDispatchInput = Schema.Struct({
  article: Schema.optionalKey(OrgArticleBrief),
  confirmedSensitive: Schema.optionalKey(Schema.Boolean),
  dependsOn: Schema.optionalKey(OrgDependency),
  /** Echo the preview to prevent changing a confirmed route at dispatch. */
  assignment: Schema.optionalKey(OrgAssignment),
  originThreadId: Schema.optionalKey(Id),
  dispatchKey: Schema.optionalKey(Id),
  amend: Schema.optionalKey(Schema.Struct({ itemId: Id, expectedThreadId: Id })),
  reviewerBotId: Schema.optionalKey(Id),
  allowLocalReceipt: Schema.optionalKey(Schema.Boolean),
  reviewerModel: Schema.optionalKey(ModelSelection),
  acceptance: Schema.optionalKey(ShortText),
  botId: Id,
  text: Text,
  projectId: Id,
  /** Null lets the Bot decide between a one-off task and a standing duty. */
  kind: Schema.NullOr(OrgWorkKind),
  /** Null uses the Bot's model, or automatic routing when the Bot has none. */
  modelSelection: Schema.NullOr(ModelSelection),
});
export type OrgDispatchInput = typeof OrgDispatchInput.Type;

export const OrgDispatchResult = Schema.Struct({
  workItem: OrgWorkItem,
  duty: Schema.NullOr(OrgDuty),
  threadId: Id,
  interpretedKind: OrgWorkKind,
  modelLabel: ShortText,
});
export type OrgDispatchResult = typeof OrgDispatchResult.Type;

export const OrgAnswerDecisionInput = Schema.Struct({
  decisionId: Id,
  optionId: Schema.NullOr(Id),
  text: Schema.NullOr(ShortText),
});
export type OrgAnswerDecisionInput = typeof OrgAnswerDecisionInput.Type;

export const OrgDeleteBotInput = Schema.Struct({ botId: Id, threadIds: Schema.Array(Id) });
export type OrgDeleteBotInput = typeof OrgDeleteBotInput.Type;
export const OrgDraftBotInput = Schema.Struct({
  botId: Id,
  language: Schema.Literals(["zh-CN", "en"]),
  applyOnCreate: Schema.Boolean,
});
export type OrgDraftBotInput = typeof OrgDraftBotInput.Type;
export const OrgBotDraft = Schema.Struct({ role: ShortText, soul: Text });
export type OrgBotDraft = typeof OrgBotDraft.Type;
export const OrgUpsertBotInput = Schema.Struct({
  bot: OrgBot,
});
export type OrgUpsertBotInput = typeof OrgUpsertBotInput.Type;

export const OrgSetDutyActiveInput = Schema.Struct({ dutyId: Id, active: Schema.Boolean });
export type OrgSetDutyActiveInput = typeof OrgSetDutyActiveInput.Type;

export const OrgRevokeDutyInput = Schema.Struct({ dutyId: Id });
export type OrgRevokeDutyInput = typeof OrgRevokeDutyInput.Type;

/** Turn a dispatched task into a duty or back, from the receipt card. */
export const OrgConvertWorkItemInput = Schema.Struct({ workItemId: Id, kind: OrgWorkKind });
export type OrgConvertWorkItemInput = typeof OrgConvertWorkItemInput.Type;

export const OrgCancelWorkItemInput = Schema.Struct({ workItemId: Id });
export type OrgCancelWorkItemInput = typeof OrgCancelWorkItemInput.Type;

/** Imports Bots kept by older builds in browser storage, once. */
export const OrgImportLegacyBotsInput = Schema.Struct({ bots: Schema.Array(OrgBot) });
export type OrgImportLegacyBotsInput = typeof OrgImportLegacyBotsInput.Type;

export const OrgAck = Schema.Struct({ ok: Schema.Literal(true) });
export type OrgAck = typeof OrgAck.Type;

export class OrgError extends Schema.TaggedError<OrgError>()("OrgError", {
  reason: Schema.Literals([
    "notFound",
    "invalid",
    "budgetExceeded",
    "launchFailed",
    "storeUnavailable",
  ]),
  message: Schema.String,
}) {}

/** WebSocket method names; the server registers them in rpc.ts. */
export const ORG_WS_METHODS = {
  getSnapshot: "org.getSnapshot",
  subscribe: "org.subscribe",
  previewAssignment: "org.previewAssignment",
  dispatch: "org.dispatch",
  resultCard: "org.resultCard",
  answerDecision: "org.answerDecision",
  deleteBot: "org.deleteBot",
  draftBot: "org.draftBot",
  upsertBot: "org.upsertBot",
  setDutyActive: "org.setDutyActive",
  revokeDuty: "org.revokeDuty",
  convertWorkItem: "org.convertWorkItem",
  cancelWorkItem: "org.cancelWorkItem",
  importLegacyBots: "org.importLegacyBots",
} as const;
