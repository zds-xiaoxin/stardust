import { ArticleRecord } from "./ArticleRecord.ts";
import * as NodeSqlite from "node:sqlite";
import {
  OrgBot,
  OrgBotUsage,
  OrgDecision,
  OrgDuty,
  OrgError,
  OrgRoundStatus,
  OrgWorkItem,
  type OrgAck,
  type OrgSnapshot,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Option from "effect/Option";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as ServerConfig from "../config.ts";
import { defaultBots } from "./defaultBots.ts";

const ClosureCheck = Schema.Struct({
  threadId: Schema.String,
  lastRunId: Schema.String,
  completedAt: Schema.String,
  reminder: Schema.NullOr(
    Schema.Struct({
      sourceRunId: Schema.String,
      runId: Schema.NullOr(Schema.String),
    }),
  ),
});
export type ClosureCheck = typeof ClosureCheck.Type;

const State = Schema.Struct({
  articles: Schema.optionalKey(Schema.Array(ArticleRecord)),
  closures: Schema.Array(ClosureCheck).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  bots: Schema.Array(OrgBot),
  duties: Schema.Array(OrgDuty),
  workItems: Schema.Array(OrgWorkItem),
  decisions: Schema.Array(OrgDecision),
  rounds: Schema.Array(OrgRoundStatus),
  legacyImported: Schema.Boolean,
  usage: Schema.Array(OrgBotUsage).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  userUsdToday: Schema.Number.pipe(Schema.withDecodingDefault(Effect.succeed(0))),
});
type State = typeof State.Type;

const StateJson = Schema.fromJsonString(State);
const decodeState = Schema.decodeUnknownSync(StateJson);
const encodeState = Schema.encodeSync(StateJson);
const isOrgError = Schema.is(OrgError);
const ack = { ok: true } as const;
const now = DateTime.now.pipe(Effect.map(DateTime.formatIso));

export class OrganizationStore extends Context.Service<
  OrganizationStore,
  {
    /** Serialize RPCs with run-end handoffs, including the matching external launch. */
    readonly mutations: Semaphore.Semaphore;
    readonly read: Effect.Effect<State>;
    readonly changes: Stream.Stream<State>;
    readonly update: <A>(
      change: (state: State) => readonly [A, State],
    ) => Effect.Effect<A, OrgError>;
    readonly getSnapshot: Effect.Effect<OrgSnapshot, OrgError>;
    readonly subscribe: Stream.Stream<OrgSnapshot, OrgError>;
    readonly deleteBot: (botId: string) => Effect.Effect<OrgAck, OrgError>;
    readonly upsertBot: (bot: OrgBot) => Effect.Effect<OrgAck, OrgError>;
    readonly importLegacyBots: (bots: readonly OrgBot[]) => Effect.Effect<OrgAck, OrgError>;
  }
>()("t3/organization/OrganizationStore") {}

const open = (filename: string) =>
  Effect.try({
    try: () => new NodeSqlite.DatabaseSync(filename),
    catch: () =>
      new OrgError({
        reason: "storeUnavailable",
        message: "Could not open the organization database.",
      }),
  });

const storeError = (cause: unknown) =>
  isOrgError(cause)
    ? cause
    : new OrgError({
        reason: "storeUnavailable",
        message: "Could not read or write the organization database.",
      });

const make = Effect.fn("OrganizationStore.make")(function* (filename: string) {
  const db = yield* Effect.acquireRelease(open(filename), (database) =>
    Effect.sync(() => database.close()),
  );
  const createdAt = yield* now;
  const { initial, write } = yield* Effect.try({
    try: () => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS organization (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          state TEXT NOT NULL
        );
      `);
      const write = db.prepare(`
        INSERT INTO organization (id, state) VALUES (1, ?)
        ON CONFLICT (id) DO UPDATE SET state = excluded.state
      `);
      const stored = db.prepare("SELECT state FROM organization WHERE id = 1").get();
      const initial: State = stored
        ? decodeState(stored.state)
        : {
            bots: defaultBots(createdAt),
            closures: [],
            duties: [],
            workItems: [],
            decisions: [],
            rounds: [],
            legacyImported: false,
            usage: [],
            userUsdToday: 0,
          };
      if (!stored) write.run(encodeState(initial));
      return { initial, write };
    },
    catch: storeError,
  });

  const ref = yield* SubscriptionRef.make(initial);
  const read = SubscriptionRef.get(ref);
  const changes = SubscriptionRef.changes(ref);
  const update = Effect.fn("OrganizationStore.update")(function* <A>(
    change: (state: State) => readonly [A, State],
  ) {
    return yield* SubscriptionRef.modifySomeEffect(ref, (state) =>
      Effect.try({
        try: () => {
          const [value, next] = change(state);
          if (next === state) return [value, Option.none()] as const;
          write.run(encodeState(next));
          return [value, Option.some(next)] as const;
        },
        catch: storeError,
      }),
    );
  }, Effect.uninterruptible);

  const snapshot = (state: State): Effect.Effect<OrgSnapshot> =>
    now.pipe(
      Effect.map((generatedAt) => {
        const budgets = state.bots.flatMap((bot) =>
          bot.dailyBudgetUsd === null ? [] : [bot.dailyBudgetUsd],
        );
        return {
          bots: state.bots,
          duties: state.duties,
          workItems: state.workItems,
          decisions: state.decisions,
          rounds: state.rounds,
          usage: state.bots.map(
            (bot) =>
              state.usage.find((entry) => entry.botId === bot.id) ?? {
                botId: bot.id,
                usdToday: 0,
                usdOvernight: 0,
              },
          ),
          userUsdToday: state.userUsdToday,
          totalBotBudgetUsd: budgets.length
            ? budgets.reduce((sum, budget) => sum + budget, 0)
            : null,
          generatedAt,
        };
      }),
    );

  return OrganizationStore.of({
    mutations: yield* Semaphore.make(1),
    read,
    changes,
    update,
    getSnapshot: read.pipe(Effect.flatMap(snapshot)),
    subscribe: changes.pipe(Stream.mapEffect(snapshot)),
    deleteBot: Effect.fn("OrganizationStore.deleteBot")((botId: string) =>
      update((state) => {
        const bot = state.bots.find((b) => b.id === botId);
        if (!bot) throw new OrgError({ reason: "notFound", message: "助手已不存在。" });
        if (bot.isChief || defaultBots(bot.createdAt).some((b) => b.isChief && b.id === botId))
          throw new OrgError({ reason: "invalid", message: "不能删除总管家。" });
        if (
          state.workItems.some(
            (i) =>
              (i.botId === botId || i.reviewerBotId === botId) &&
              ["queued", "running", "reviewing", "waiting_user"].includes(i.status),
          )
        )
          throw new OrgError({
            reason: "invalid",
            message: "还有任务正在执行或等待回答，请先处理完。",
          });
        // Keep historical IDs for attribution. A missing owner renders as ordinary work.
        return [ack, { ...state, bots: state.bots.filter((b) => b.id !== botId) }];
      }),
    ),
    upsertBot: Effect.fn("OrganizationStore.upsertBot")(function* (bot) {
      if (
        bot.dailyBudgetUsd !== null &&
        (!Number.isFinite(bot.dailyBudgetUsd) || bot.dailyBudgetUsd < 0)
      ) {
        return yield* new OrgError({ reason: "invalid", message: "Bot 预算必须为非负数。" });
      }
      const updatedAt = yield* now;
      return yield* update((state) => {
        const existing = state.bots.find((candidate) => candidate.id === bot.id);
        const { look: sent, ...rest } = bot;
        const look = sent === undefined ? existing?.look : sent;
        const updated = {
          ...rest,
          ...(look ? { look } : {}),
          createdAt: existing?.createdAt ?? updatedAt,
          updatedAt,
        };
        const bots = existing
          ? state.bots.map((candidate) => (candidate.id === bot.id ? updated : candidate))
          : [...state.bots, updated];
        return [ack, { ...state, bots }];
      });
    }),
    importLegacyBots: Effect.fn("OrganizationStore.importLegacyBots")(function* (bots) {
      return yield* update((state) => {
        if (state.legacyImported || bots.length === 0) return [ack, state];
        const imported = new Map(state.bots.map((bot) => [bot.id, bot]));
        for (const bot of bots) {
          const existing = imported.get(bot.id);
          if (!existing) {
            imported.set(bot.id, bot);
          } else if (existing.createdAt === existing.updatedAt) {
            // Older builds kept only the texts the user edited; keep the seed's model, authority and budget.
            imported.set(bot.id, {
              ...bot,
              ...(!bot.look && existing.look ? { look: existing.look } : {}),
              modelSelection: bot.modelSelection ?? existing.modelSelection,
              authority: bot.authority.trim() ? bot.authority : existing.authority,
              dailyBudgetUsd: bot.dailyBudgetUsd ?? existing.dailyBudgetUsd,
              isChief: existing.isChief,
              createdAt: existing.createdAt,
            });
          }
        }
        return [ack, { ...state, bots: [...imported.values()], legacyImported: true }];
      });
    }),
  });
});

const unavailable = (error: OrgError): OrganizationStore["Service"] => ({
  mutations: Semaphore.makeUnsafe(1),
  read: Effect.succeed({
    bots: [],
    closures: [],
    duties: [],
    workItems: [],
    decisions: [],
    rounds: [],
    usage: [],
    userUsdToday: 0,
    legacyImported: false,
  }),
  changes: Stream.empty,
  update: () => Effect.fail(error),
  getSnapshot: Effect.fail(error),
  subscribe: Stream.fail(error),
  deleteBot: () => Effect.fail(error),
  upsertBot: () => Effect.fail(error),
  importLegacyBots: () => Effect.fail(error),
});

export const layer = Layer.effect(
  OrganizationStore,
  Effect.gen(function* () {
    const { stateDir } = yield* ServerConfig.ServerConfig;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(stateDir, { recursive: true }).pipe(Effect.mapError(storeError));
    return yield* make(path.join(stateDir, "organization.sqlite"));
  }).pipe(
    Effect.catch((error) =>
      Effect.logWarning("Organization store is unavailable", { reason: error.reason }).pipe(
        Effect.as(unavailable(error)),
      ),
    ),
  ),
);

export const layerFile = (filename: string) =>
  Layer.effect(OrganizationStore, make(filename)).pipe(Layer.orDie);
export const layerMemory = layerFile(":memory:");

// The shared toolkit also runs in contexts where organization tools are disabled.
export const ToolStore = Context.Reference<OrganizationStore["Service"] | null>(
  "t3/organization/ToolStore",
  { defaultValue: () => null },
);

export const layerToolAccess = Layer.effect(ToolStore, OrganizationStore);
