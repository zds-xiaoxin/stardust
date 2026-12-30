import * as Layer from "effect/Layer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as ServerConfig from "../config.ts";
import * as Store from "./OrganizationStore.ts";
import { draftAssistant } from "./draftAssistant.ts";

const input = { botId: "proof", language: "zh-CN", applyOnCreate: true } as const;
const reply = '{"role":"校对文稿。","soul":"标明错字位置。"}';
const setup = Store.layer.pipe(
  Layer.provide(
    ServerConfig.layerTest(process.cwd(), {
      prefix: "assistant-draft-test-",
    }).pipe(Layer.provideMerge(NodeServices.layer)),
  ),
);
const create = Effect.gen(function* () {
  const store = yield* Store.OrganizationStore;
  const bot = {
    ...(yield* store.read).bots[1]!,
    id: input.botId,
    name: "校对助手",
    role: "",
    soul: "",
  };
  yield* store.upsertBot(bot);
  const read = Effect.map(store.read, (s) => s.bots.find((b) => b.id === bot.id));
  return { store, bot, read };
});

it.effect("fills name-only assistants with a fixed confirmation rule", () =>
  Effect.gen(function* () {
    const { store, read } = yield* create;
    yield* draftAssistant(input, store, (prompt) => {
      expect(prompt).toContain("校对助手");
      return Effect.succeed(reply);
    });
    expect(yield* read).toMatchObject({
      role: "校对文稿。",
      soul: "标明错字位置。对外发送、发布、删除前先请用户确认。",
    });
  }).pipe(Effect.provide(setup)),
);

it.effect("keeps the original on failure or invalid output without retry", () =>
  Effect.gen(function* () {
    const { store, read } = yield* create;
    let calls = 0;
    const original = yield* read;
    expect(
      yield* draftAssistant(input, store, () => {
        calls++;
        return Effect.fail("offline");
      }),
    ).toBeNull();
    expect(calls).toBe(1);
    expect(yield* draftAssistant(input, store, () => Effect.succeed("{}"))).toBeNull();
    expect(yield* read).toEqual(original);
  }).pipe(Effect.provide(setup)),
);

it.effect("discards stale suggestions after an edit or deletion", () =>
  Effect.gen(function* () {
    const { store, bot, read } = yield* create;
    expect(
      yield* draftAssistant(input, store, () =>
        store.upsertBot({ ...bot, role: "手写" }).pipe(Effect.as(reply)),
      ),
    ).toBeNull();
    expect((yield* read)?.role).toBe("手写");
    yield* store.deleteBot(bot.id);
    yield* store.upsertBot(bot);
    expect(
      yield* draftAssistant(input, store, () => store.deleteBot(bot.id).pipe(Effect.as(reply))),
    ).toBeNull();
    expect(yield* read).toBeUndefined();
  }).pipe(Effect.provide(setup)),
);

it.effect("previews legacy placeholders only on request and preserves custom instructions", () =>
  Effect.gen(function* () {
    const { store, bot, read } = yield* create;
    yield* store.upsertBot({ ...bot, role: bot.name, soul: "按原文顺序" });
    const original = yield* read;
    const draft = yield* draftAssistant({ ...input, applyOnCreate: false }, store, () =>
      Effect.succeed(reply),
    );
    expect(draft).toEqual({ role: "校对文稿。", soul: "按原文顺序" });
    expect(yield* read).toEqual(original);
  }).pipe(Effect.provide(setup)),
);

it.effect("follows English UI and preserves the user's responsibility sentence", () =>
  Effect.gen(function* () {
    const { store, bot, read } = yield* create;
    yield* store.deleteBot(bot.id);
    yield* store.upsertBot({ ...bot, role: "Proofread my briefs." });
    yield* draftAssistant({ ...input, language: "en" }, store, (prompt) => {
      expect(prompt).toContain("Write in English");
      return Effect.succeed('{"role":"Review copy.","soul":"Flag typos."}');
    });
    expect(yield* read).toMatchObject({
      role: "Proofread my briefs.",
      soul: "Flag typos. Ask the user for confirmation before sending externally, publishing, or deleting.",
    });
  }).pipe(Effect.provide(setup)),
);
