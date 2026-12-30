import {
  MessageId,
  type OrchestrationV2GetThreadOutlineInput,
  type OrchestrationV2ThreadOutline,
  type ThreadId,
} from "@t3tools/contracts";
import {
  buildThreadOutline,
  isTypedByPerson,
  type OutlineSourceMessage,
} from "@t3tools/shared/threadOutline";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { ProjectionStoreReadError, type ProjectionStoreV2Error } from "./ProjectionStore.ts";

const encodeIds = Schema.encodeSync(Schema.fromJsonString(Schema.Array(Schema.String)));

interface MessageRow {
  readonly message_id: string;
  readonly role: OutlineSourceMessage["role"];
  readonly streaming: number;
  readonly created_at: string;
  readonly created_by: string | null;
  readonly scheduled_task_id: string | null;
  readonly sender_thread_id: string | null;
  readonly linked_sender: number;
  readonly summary: string | null;
  readonly delegated: number;
  readonly attachment_count: number | null;
  readonly has_text: number;
}

function source(row: MessageRow, text: string): OutlineSourceMessage {
  return {
    id: MessageId.make(row.message_id),
    role: row.role,
    text,
    at: row.created_at,
    streaming: row.streaming === 1,
    createdBy: row.created_by ?? undefined,
    scheduledTaskId: row.scheduled_task_id ?? undefined,
    senderThreadId: row.sender_thread_id ?? undefined,
    linkedSender: row.linked_sender === 1 ? true : undefined,
    notification: row.summary === null ? undefined : { summary: row.summary },
    delegatedCompletion: row.delegated === 1 ? true : undefined,
    attachmentCount: row.attachment_count ?? 0,
  };
}

/**
 * The message dial's outline. `listMessageIds` gives the thread's visible user and
 * assistant messages in order, from `afterId` on when that is still among them. Only the
 * text the outline shows is read, so a long thread costs far less than its projection.
 */
export const makeThreadOutline = Effect.fn("ThreadOutline.make")(function* (
  listMessageIds: (
    threadId: ThreadId,
    afterId: MessageId | undefined,
  ) => Effect.Effect<
    { readonly complete: boolean; readonly ids: ReadonlyArray<string> },
    ProjectionStoreV2Error
  >,
) {
  const sql = yield* SqlClient.SqlClient;
  return Effect.fn("ThreadOutline.get")(
    function* (input: OrchestrationV2GetThreadOutlineInput) {
      const { complete, ids } = yield* listMessageIds(input.threadId, input.afterId);
      const rows = yield* sql<MessageRow>`
        SELECT message.message_id, message.role, message.streaming, message.created_at,
          json_extract(message.payload_json, '$.createdBy') AS created_by,
          json_extract(message.payload_json, '$.scheduledTaskId') AS scheduled_task_id,
          json_extract(message.payload_json, '$.senderThreadId') AS sender_thread_id,
          json_type(message.payload_json, '$.linkedSender') IS NOT NULL AS linked_sender,
          json_extract(message.payload_json, '$.notification.summary') AS summary,
          json_type(message.payload_json, '$.delegatedCompletion') IS NOT NULL AS delegated,
          json_array_length(message.payload_json, '$.attachments') AS attachment_count,
          trim(json_extract(message.payload_json, '$.text'), char(32, 9, 10, 13)) <> '' AS has_text
        FROM json_each(${encodeIds(ids)}) AS wanted
        CROSS JOIN orchestration_v2_projection_messages AS message
          ON message.message_id = wanted.value
        ORDER BY wanted.key`;
      // Of the assistant's messages only the last finished one of each turn is shown.
      const textIds: string[] = [];
      let answer: string | null = null;
      for (const row of rows) {
        if (row.role === "assistant") {
          if (row.streaming === 0 && row.has_text === 1) answer = row.message_id;
          continue;
        }
        if (row.role !== "user") continue;
        if (answer !== null) textIds.push(answer);
        answer = null;
        textIds.push(row.message_id);
      }
      if (answer !== null) textIds.push(answer);
      const typed = new Set(
        rows.flatMap((row) => (isTypedByPerson(source(row, "")) ? [row.message_id] : [])),
      );
      // A report only lends its first line to the filter.
      const texts = yield* sql<{ message_id: string; text: string | null }>`
        SELECT message.message_id,
          CASE WHEN message.role = 'user' AND message.message_id NOT IN (
              SELECT value FROM json_each(${encodeIds([...typed])}))
            THEN substr(json_extract(message.payload_json, '$.text'), 1, 1000)
            ELSE json_extract(message.payload_json, '$.text') END AS text
        FROM json_each(${encodeIds(textIds)}) AS wanted
        CROSS JOIN orchestration_v2_projection_messages AS message
          ON message.message_id = wanted.value`;
      const textById = new Map(texts.map((row) => [row.message_id, row.text ?? ""]));
      return {
        complete,
        entries: buildThreadOutline(
          rows.map((row) => source(row, textById.get(row.message_id) ?? "")),
        ),
      } satisfies OrchestrationV2ThreadOutline;
    },
    (effect, input) =>
      effect.pipe(
        Effect.catchTags({
          SqlError: (cause) =>
            Effect.fail(new ProjectionStoreReadError({ threadId: input.threadId, cause })),
        }),
      ),
  );
});
