import { assert, it, describe } from "@effect/vitest";
import {
  EventId,
  MessageId,
  NodeId,
  RunId,
  TurnItemId,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2TurnItem,
  type OrchestrationV2Run,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type OrchestrationV2DomainEvent,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ProjectStore from "./ProjectStore.ts";
import * as EventStore from "./EventStore.ts";

const layerTest = Layer.mergeAll(EventStore.layer, ProjectionStore.layer, ProjectStore.layer).pipe(
  Layer.provideMerge(SqlitePersistence.layerMemory),
);

const providerInstanceId = ProviderInstanceId.make("codex");
const at = (minute: number) => DateTime.makeUnsafe(Date.UTC(2026, 8, 27, 0, minute));

const createProject = (projectId: ProjectId) =>
  Effect.flatMap(ProjectStore.ProjectStoreV2, (projects) =>
    projects.apply({
      sequence: 0,
      eventId: EventId.make(`created:${projectId}`),
      aggregateKind: "project",
      aggregateId: projectId,
      occurredAt: DateTime.formatIso(at(0)),
      commandId: null,
      causationEventId: null,
      correlationId: null,
      metadata: {},
      type: "project.created",
      payload: {
        projectId,
        title: projectId,
        workspaceRoot: `/work/${projectId}`,
        defaultModelSelection: null,
        scripts: [],
        createdAt: DateTime.formatIso(at(0)),
        updatedAt: DateTime.formatIso(at(0)),
      },
    }),
  );

const thread = (
  threadId: ThreadId,
  projectId: ProjectId,
  overrides: { readonly archivedAt?: DateTime.Utc; readonly deletedAt?: DateTime.Utc } = {},
): OrchestrationV2DomainEvent => ({
  id: EventId.make(`created:${threadId}`),
  type: "thread.created",
  threadId,
  providerInstanceId,
  occurredAt: at(0),
  payload: {
    createdBy: "user",
    creationSource: "web",
    id: threadId,
    projectId,
    title: threadId,
    providerInstanceId,
    modelSelection: { instanceId: providerInstanceId, model: "gpt-5" },
    runtimeMode: "full-access",
    interactionMode: "default",
    branch: null,
    worktreePath: null,
    activeProviderThreadId: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: threadId },
    forkedFrom: null,
    createdAt: at(0),
    updatedAt: at(0),
    archivedAt: overrides.archivedAt ?? null,
    settledOverride: null,
    settledAt: null,
    lastVisitedAt: null,
    deletedAt: overrides.deletedAt ?? null,
  },
});

const threadId = ThreadId.make("thread:outline");
const projectId = ProjectId.make("project:outline");
const runId = RunId.make("run:outline");

function run(
  owner = threadId,
  id = runId,
  ordinal = 1,
  status: OrchestrationV2Run["status"] = "completed",
): Extract<OrchestrationV2DomainEvent, { type: "run.created" }> {
  return {
    id: EventId.make(`run:${owner}:${id}:${status}`),
    threadId: owner,
    occurredAt: at(1),
    type: "run.created",
    payload: {
      id,
      threadId: owner,
      ordinal,
      providerInstanceId,
      modelSelection: { instanceId: providerInstanceId, model: "gpt-6" },
      providerThreadId: null,
      userMessageId: MessageId.make("prompt"),
      rootNodeId: null,
      activeAttemptId: null,
      status,
      requestedAt: at(1),
      startedAt: at(1),
      completedAt: at(2),
      checkpointId: null,
      contextHandoffId: null,
    },
  };
}

const commit = Effect.fn("ThreadOutlineTest.commit")(function* (
  events: readonly OrchestrationV2DomainEvent[],
) {
  const store = yield* EventStore.EventStoreV2;
  const projection = yield* ProjectionStore.ProjectionStoreV2;
  yield* store.append({ events });
  yield* Effect.forEach(events, projection.apply, { discard: true });
});

type MessageExtra = Partial<OrchestrationV2ConversationMessage>;

/** A message and its turn item, as the projection stores them. */
function said(
  id: string,
  ordinal: number,
  role: "user" | "assistant",
  text: string,
  extra: MessageExtra & { readonly owner?: ThreadId; readonly run?: RunId } = {},
): OrchestrationV2DomainEvent[] {
  const { owner = threadId, run: ofRun = runId, ...fields } = extra;
  const creation = {
    createdBy: fields.createdBy ?? (role === "user" ? ("user" as const) : ("agent" as const)),
    creationSource:
      fields.creationSource ?? (role === "user" ? ("web" as const) : ("provider" as const)),
  };
  const message: OrchestrationV2ConversationMessage = {
    ...fields,
    ...creation,
    id: MessageId.make(id),
    threadId: owner,
    runId: ofRun,
    nodeId: null,
    role,
    text,
    attachments: fields.attachments ?? [],
    streaming: fields.streaming ?? false,
    createdAt: at(ordinal),
    updatedAt: at(ordinal),
  };
  const base = {
    id: TurnItemId.make(`item:${id}`),
    threadId: owner,
    runId: ofRun,
    nodeId: null,
    providerThreadId: null,
    providerTurnId: null,
    nativeItemRef: null,
    parentItemId: null,
    ordinal,
    status: "completed" as const,
    title: null,
    startedAt: at(ordinal),
    completedAt: at(ordinal),
    updatedAt: at(ordinal),
  };
  const item: OrchestrationV2TurnItem =
    role === "user"
      ? {
          ...base,
          ...creation,
          type: "user_message",
          messageId: message.id,
          text,
          inputIntent: "turn_start",
          attachments: [],
        }
      : {
          ...base,
          type: "assistant_message",
          messageId: message.id,
          text,
          streaming: message.streaming,
        };
  return [
    {
      id: EventId.make(`message:${owner}:${id}`),
      threadId: owner,
      occurredAt: at(ordinal),
      type: "message.updated",
      payload: message,
    },
    {
      id: EventId.make(`turn-item:${owner}:${id}`),
      threadId: owner,
      occurredAt: at(ordinal),
      type: "turn-item.updated",
      payload: item,
    },
  ];
}

const setup = Effect.gen(function* () {
  yield* createProject(projectId);
  yield* commit([thread(threadId, projectId), run()]);
  return yield* ProjectionStore.ProjectionStoreV2;
});

const report = {
  createdBy: "agent",
  creationSource: "server",
  delegatedCompletion: { parentRunId: runId, generation: 1, taskIds: [NodeId.make("task")] },
} as const;

const conversation = () => [
  ...said("first", 1, "user", "把侧栏的间距调小一点，看着太散"),
  ...said("working", 2, "assistant", "我先看一下现在的样式。"),
  ...said("answer", 3, "assistant", "**结论：间距已经收紧。**\n\n细节如下。"),
  ...said(
    "report",
    4,
    "user",
    "Delegated task node:task (核对深色模式) in child thread thread:child [completed]:\n好了",
    report,
  ),
  ...said("after-report", 5, "assistant", "结论：深色也正常。"),
  ...said("compact", 6, "user", "/compact"),
  ...said("second", 7, "user", "可以"),
  ...said("second-answer", 8, "assistant", "**结论**：已经发出去了。"),
  ...said("scheduled", 9, "user", "巡检一下", { scheduledTaskId: "task:daily" as never }),
];

describe("V2 thread outline", () => {
  it.effect("lists typed messages with their turn's conclusion and folds reports in", () =>
    Effect.gen(function* () {
      const projection = yield* setup;
      yield* commit(conversation());
      const outline = yield* projection.getThreadOutline({ threadId });
      assert.equal(outline.complete, true);
      assert.deepEqual(
        outline.entries.map((entry) => [entry.id, entry.words, entry.conclusion]),
        [
          ["first", "把侧栏的间距调小一点，看着太散", "间距已经收紧"],
          ["second", "可以", "已经发出去了"],
        ],
      );
      assert.deepEqual(
        outline.entries.map((entry) => entry.reports.map((report) => report.label)),
        [["核对深色模式"], ["巡检一下"]],
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("reads only from the entry the client holds", () =>
    Effect.gen(function* () {
      const projection = yield* setup;
      yield* commit(conversation());
      yield* commit([...said("third", 10, "user", "顺便把图标也换掉")]);
      const tail = yield* projection.getThreadOutline({
        threadId,
        afterId: MessageId.make("second"),
      });
      assert.equal(tail.complete, false);
      assert.deepEqual(
        tail.entries.map((entry) => entry.id),
        ["second", "third"],
      );
      const unknown = yield* projection.getThreadOutline({
        threadId,
        afterId: MessageId.make("gone"),
      });
      assert.equal(unknown.complete, true);
      assert.equal(unknown.entries.length, 3);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("drops rolled-back turns and sends everything when the held entry was one", () =>
    Effect.gen(function* () {
      const projection = yield* setup;
      const later = RunId.make("run:later");
      yield* commit([run(threadId, later, 2)]);
      yield* commit([
        ...said("kept", 1, "user", "保留下来的这一条消息"),
        ...said("undone", 2, "user", "这一条后来撤回了", { run: later }),
      ]);
      const rolledBack = run(threadId, later, 2, "rolled_back");
      yield* commit([{ ...rolledBack, type: "run.updated" }]);
      const outline = yield* projection.getThreadOutline({
        threadId,
        afterId: MessageId.make("undone"),
      });
      assert.equal(outline.complete, true);
      assert.deepEqual(
        outline.entries.map((entry) => entry.id),
        ["kept"],
      );
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("includes what a fork inherits from its source thread", () =>
    Effect.gen(function* () {
      const projection = yield* setup;
      const parent = ThreadId.make("thread:parent");
      const parentRun = RunId.make("run:parent");
      yield* commit([thread(parent, projectId), run(parent, parentRun)]);
      yield* commit(
        said("inherited", 1, "user", "来自原对话的那一条", { owner: parent, run: parentRun }),
      );
      const child = thread(threadId, projectId);
      if (child.type !== "thread.created") return;
      yield* commit([
        {
          ...child,
          id: EventId.make("child:fork"),
          type: "thread.metadata-updated",
          payload: {
            ...child.payload,
            forkedFrom: { type: "run", threadId: parent, runId: parentRun },
          },
        },
      ]);
      yield* commit(said("local", 1, "user", "分支里自己发的那一条"));
      const outline = yield* projection.getThreadOutline({ threadId });
      assert.deepEqual(
        outline.entries.map((entry) => entry.id),
        ["inherited", "local"],
      );
    }).pipe(Effect.provide(layerTest)),
  );
});
