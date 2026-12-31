// @effect-diagnostics cryptoRandomUUIDInEffect:off
// @effect-diagnostics cryptoRandomUUID:off
// @effect-diagnostics globalDate:off
// @effect-diagnostics globalFetch:off
// @effect-diagnostics nodeBuiltinImport:off
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { afterEach, describe, expect, it } from "@effect/vitest";
import { vi } from "vite-plus/test";
import * as Effect from "effect/Effect";
import * as Pty from "@t3tools/shared/PtyAdapter";
import type { HookCallback, SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import {
  makeClaudeTerminalQueryFactory,
  type ClaudeTerminalQueryRuntime,
} from "./ClaudeTerminalQuery.ts";

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close();
});

function prompts() {
  const ready = Promise.withResolvers<void>();
  const values: SDKUserMessage[] = [];
  let notify: (() => void) | undefined;
  let closed = false;
  return {
    ready: ready.promise,
    offer(content: SDKUserMessage["message"]["content"]) {
      const uuid = crypto.randomUUID();
      values.push({
        type: "user",
        session_id: "",
        parent_tool_use_id: null,
        uuid,
        message: { role: "user", content },
      });
      notify?.();
      return uuid;
    },
    [Symbol.asyncIterator]() {
      ready.resolve();
      return {
        async next(): Promise<IteratorResult<SDKUserMessage>> {
          for (;;) {
            if (closed || values.length > 0) break;
            await new Promise<void>((resolve) => {
              notify = resolve;
            });
          }
          const value = values.shift();
          return value ? { done: false, value } : { done: true, value: undefined };
        },
        async return(): Promise<IteratorResult<SDKUserMessage>> {
          closed = true;
          notify?.();
          return { done: true, value: undefined };
        },
      };
    },
  };
}

async function nextResult(query: ClaudeTerminalQueryRuntime) {
  const messages: SDKMessage[] = [];
  for (;;) {
    const next = await query.next();
    if (next.done) throw new Error("The query closed before its result.");
    const message = next.value;
    messages.push(message);
    if (message.type === "result") return { result: message, messages };
  }
}

interface StartupPrompt {
  readonly screen: string;
  readonly redraw?: string;
  readonly fullAccess: boolean;
  readonly permissionMode: "auto" | "default" | "bypassPermissions";
}

async function fixture(
  failStart: boolean | "silent" | "consent" | "refuse" | "mismatch" | StartupPrompt = false,
  rejectSpawn = false,
  finishWithSteering = false,
) {
  const root = NodeFS.realpathSync(
    NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-tui-runtime-test-")),
  );
  cleanup.push(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  for (const dir of ["home/.claude/projects/fake", "workspace", "tmp"])
    NodeFS.mkdirSync(NodePath.join(root, dir), { recursive: true });
  NodeFS.writeFileSync(NodePath.join(root, ".t3-claude-tui-sandbox"), "1\n");
  const session = crypto.randomUUID();
  const transcript = NodePath.join(root, "home/.claude/projects/fake", `${session}.jsonl`);
  NodeFS.writeFileSync(transcript, "");
  const tracking = { started: 0, active: 0 };
  const trackAgent = () => {
    tracking.started++;
    tracking.active++;
    return () => {
      tracking.active--;
    };
  };
  const spawns: Pty.PtySpawnInput[] = [];
  const kills: number[] = [];
  const drains: Array<() => Promise<void>> = [];
  const submitted = Promise.withResolvers<void>();
  const unsubmitted = Promise.withResolvers<void>();
  const approvals: unknown[] = [];
  const keys: string[] = [];
  const dialog = typeof failStart === "object" ? failStart : undefined;
  const trust = failStart === "consent" || failStart === "refuse" || failStart === "mismatch";
  let activeHook = "";
  const append = (row: object) =>
    NodeFS.appendFileSync(
      transcript,
      JSON.stringify({
        // oxlint-disable-next-line t3code/no-wall-clock-in-tests -- Transcript freshness is protocol data, not an elapsed-time assertion.
        timestamp: new Date().toISOString(),
        ...row,
      }) + "\n",
    );
  const hook = async (kind: string, data: object = {}) => {
    const response = await fetch(activeHook + kind, {
      method: "POST",
      body: JSON.stringify({
        session_id: session,
        transcript_path: transcript,
        model: "offline-model",
        ...data,
      }),
    });
    expect(response.status).toBe(200);
    return response.text();
  };
  const spawn = (input: Pty.PtySpawnInput) =>
    rejectSpawn
      ? Effect.fail(new Pty.PtySpawnError({ adapter: "fixture", cause: "spawn rejected" }))
      : Effect.sync(() => {
          spawns.push(input);
          const settingsAt = input.args!.indexOf("--settings");
          const settingsPath = input.args![settingsAt + 1]!;
          const settings = JSON.parse(NodeFS.readFileSync(settingsPath, "utf8"));
          const command: string = settings.hooks.SessionStart[0].hooks[0].command;
          activeHook = command.match(/http:\/\/[^ ]+/)![0].replace(/session-start$/, "");
          expect(NodeFS.statSync(settingsPath).mode & 0o777).toBe(0o600);
          let dataListener: ((data: string) => void) | undefined;
          const exitListeners = new Set<(event: Pty.PtyExitEvent) => void>();
          let typed = "";
          let waitingForSteering = false;
          let jobs = Promise.resolve();
          const enqueue = (run: () => Promise<void>) => {
            jobs = jobs.then(run);
            void jobs.catch(() => undefined);
          };
          drains.push(() => jobs);
          const child: Pty.PtyProcess = {
            pid: 12345 + spawns.length,
            onData(listener) {
              dataListener = listener;
              if (dialog) queueMicrotask(() => listener(dialog.screen));
              if (trust)
                queueMicrotask(() =>
                  listener(
                    "Accessingworkspace:" +
                      input.cwd +
                      (failStart === "mismatch" ? "/other" : "") +
                      "\nQuicksafetycheck:\n❯ No, exit\nYes, I trust this folder\nenter to confirm · esc to cancel",
                  ),
                );
              return () => {
                dataListener = undefined;
              };
            },
            onExit(listener) {
              exitListeners.add(listener);
              if (failStart === true) queueMicrotask(() => listener({ exitCode: 7, signal: null }));
              return () => {
                exitListeners.delete(listener);
              };
            },
            resize() {},
            kill() {
              kills.push(child.pid);
              for (const listener of exitListeners) listener({ exitCode: 0, signal: null });
            },
            write(data) {
              if (dialog) {
                keys.push(String(data));
                if (data === "\x1b[B" && dialog.redraw) dataListener?.(dialog.redraw);
                if (data === "\r")
                  enqueue(async () => {
                    await hook("session-start");
                  });
                return;
              }
              if (trust && keys.length < 2) {
                keys.push(String(data));
                if (data === "\x1b[B") dataListener?.("\nNo, exit\n❯ Yes, I trust this folder");
                if (data === "\r")
                  enqueue(async () => {
                    await hook("session-start");
                  });
                return;
              }
              if (data === "\x1b") {
                enqueue(async () => {
                  append({
                    type: "user",
                    uuid: crypto.randomUUID(),
                    message: { role: "user", content: "[Request interrupted by user]" },
                  });
                  await hook("stop");
                });
              } else if (data === "\r") {
                const text = typed;
                typed = "";
                if (text === "UNSUBMITTED" || text === "SUBMIT_HOOK_BUSY") {
                  if (text === "SUBMIT_HOOK_BUSY") dataListener?.("Running UserPromptSubmit hooks");
                  unsubmitted.resolve();
                  return;
                }
                enqueue(async () => {
                  if (waitingForSteering) {
                    // A trailing standalone attachment paste can stay in the input box.
                    const absorbed = text.replace(/\n\n@[^\n]+$/, "");
                    append({
                      type: "queue-operation",
                      operation: "remove",
                      reason: "absorbed_mid_turn",
                      content: absorbed,
                    });
                    append({ type: "system", subtype: "turn_duration", durationMs: 10 });
                    await hook("stop");
                    return;
                  }
                  await hook("prompt-submit", { prompt: text });
                  append({
                    type: "user",
                    uuid: crypto.randomUUID(),
                    message: { role: "user", content: text },
                  });
                  submitted.resolve();
                  if (text === "WAIT") {
                    waitingForSteering = finishWithSteering;
                    return;
                  }
                  const toolId = crypto.randomUUID();
                  await hook("pre-tool-use", {
                    tool_name: "Read",
                    tool_use_id: toolId,
                    tool_input: { file_path: "fixture.txt" },
                  });
                  const approval = JSON.parse(
                    await hook("permission", {
                      tool_name: "Read",
                      tool_use_id: toolId,
                      tool_input: { file_path: "fixture.txt" },
                    }),
                  );
                  approvals.push(approval.hookSpecificOutput.decision);
                  append({
                    type: "assistant",
                    uuid: crypto.randomUUID(),
                    message: {
                      id: crypto.randomUUID(),
                      role: "assistant",
                      model: "offline-model",
                      content: [
                        {
                          type: "tool_use",
                          id: toolId,
                          name: "Read",
                          input: { file_path: "fixture.txt" },
                        },
                      ],
                      stop_reason: "tool_use",
                      usage: { input_tokens: 10, output_tokens: 2 },
                    },
                  });
                  append({
                    type: "user",
                    uuid: crypto.randomUUID(),
                    message: {
                      role: "user",
                      content: [
                        { type: "tool_result", tool_use_id: toolId, content: "fixture only" },
                      ],
                    },
                  });
                  append({
                    type: "assistant",
                    uuid: crypto.randomUUID(),
                    message: {
                      id: crypto.randomUUID(),
                      role: "assistant",
                      model: "offline-model",
                      content: [{ type: "text", text: `DONE:${text}` }],
                      stop_reason: "end_turn",
                      usage: { input_tokens: 12, output_tokens: 3 },
                    },
                  });
                  append({ type: "system", subtype: "turn_duration", durationMs: 10 });
                  await hook("stop");
                });
              } else {
                typed += String(data).replace(/\x1b\[20[01]~/g, "");
              }
              dataListener?.("");
            },
          };
          if (!failStart)
            queueMicrotask(() =>
              enqueue(async () => {
                await hook("session-start");
                if (input.env?.CLAUDE_CODE_RESUME_INTERRUPTED_TURN === "1") {
                  append({
                    type: "assistant",
                    uuid: crypto.randomUUID(),
                    message: {
                      id: "resumed-answer",
                      role: "assistant",
                      model: "offline-model",
                      content: [{ type: "text", text: "Resumed without a user prompt" }],
                      stop_reason: "end_turn",
                      usage: { input_tokens: 3, output_tokens: 4 },
                    },
                  });
                  append({ type: "system", subtype: "turn_duration", durationMs: 10 });
                  await hook("stop");
                }
              }),
            );
          return child;
        });
  // oxlint-disable-next-line t3code/no-manual-effect-runtime-in-tests -- Native callbacks need a runtime independent of the awaiting test fiber.
  const factory = await Effect.runPromise(
    makeClaudeTerminalQueryFactory.pipe(Effect.provideService(Pty.PtyAdapter, { spawn })),
  );
  const open = (
    resume = false,
    terminalSubagentContext?: string,
    terminalOnStop?: HookCallback,
    nativeResume = false,
    chief = false,
  ) => {
    const input = prompts();
    const query = factory({
      sandbox: root,
      trackAgent,
      prompt: input,
      options: {
        ...(dialog
          ? {
              terminalFullAccess: dialog.fullAccess,
              permissionMode: dialog.permissionMode,
              allowDangerouslySkipPermissions: true,
            }
          : {}),
        ...(terminalSubagentContext === undefined ? {} : { terminalSubagentContext }),
        ...(terminalOnStop === undefined ? {} : { terminalOnStop }),
        ...(chief
          ? {
              model: "opus",
              settings: {
                autoCompactWindow: 300000,
                env: { ANTHROPIC_DEFAULT_OPUS_MODEL: "opus", ENABLE_TOOL_SEARCH: "true" },
              },
            }
          : {}),
        cwd: NodePath.join(root, "workspace"),
        env: {
          CLAUDE_CONFIG_DIR: NodePath.join(root, "home/.claude"),
          T3CODE_THREAD_ID: "fixture-thread",
          ...(nativeResume
            ? { CLAUDE_CODE_RESUME_INTERRUPTED_TURN: "1", CLAUDE_CODE_RESUME_REASON: "user_resume" }
            : {}),
        },
        ...(resume ? { resume: session } : { sessionId: session }),
        canUseTool: async (name, toolInput) => {
          if (trust) {
            expect(name).toBe("AskUserQuestion");
            const { question, options } = (
              toolInput.questions as { question: string; options: { label: string }[] }[]
            )[0]!;
            expect(question).toContain(NodePath.join(root, "workspace"));
            approvals.push(question);
            return {
              behavior: "allow",
              updatedInput: {
                answers: { [question]: options[failStart === "consent" ? 1 : 0]!.label },
              },
            };
          }
          return { behavior: "allow", updatedInput: toolInput };
        },
      },
    });
    cleanup.push(query.close);
    return { input, query };
  };
  const recordCompletedTurn = () => {
    append({
      type: "assistant",
      message: {
        role: "assistant",
        stop_reason: "end_turn",
        content: [{ type: "text", text: "Already complete." }],
      },
    });
    append({ type: "system", subtype: "turn_duration", durationMs: 10 });
    append({ type: "cost-state" });
  };
  return {
    root,
    open,
    spawns,
    tracking,
    kills,
    approvals,
    keys,
    submitted,
    unsubmitted,
    append,
    recordCompletedTurn,
    hook,
    drain: () => Promise.all(drains.map((drain) => drain())),
  };
}

describe("Claude terminal runtime (offline PTY fixture)", () => {
  it.live("completes a terminal turn with the chief compact window and a pinned alias", () =>
    Effect.promise(async () => {
      const f = await fixture();
      const { input, query } = f.open(false, undefined, undefined, false, true);
      input.offer("CHIEF");
      expect((await nextResult(query)).result).toMatchObject({
        subtype: "success",
        result: "DONE:CHIEF",
      });
      expect(f.spawns).toHaveLength(1);
      const args = f.spawns[0]!.args!;
      expect(args[args.indexOf("--model") + 1]).toBe("opus");
      const settings = JSON.parse(
        NodeFS.readFileSync(args[args.indexOf("--settings") + 1]!, "utf8"),
      );
      expect(settings.autoCompactWindow).toBe(300000);
      expect(settings.env).toEqual({
        ANTHROPIC_DEFAULT_OPUS_MODEL: "opus",
        ENABLE_TOOL_SEARCH: "true",
      });
      query.close();
    }),
  );

  // Claude Code 2.1.355, 160x48 PTY. Cursor positioning and styling removed.
  const warning = `WARNING: Claude Code running in Bypass Permissions mode

  In Bypass Permissions mode, Claude Code will not ask for your approval before running potentially dangerous commands.
  This mode should only be used in a sandboxed container/VM that has restricted internet access and can easily be restored if damaged.

  By proceeding, you accept all responsibility for actions taken while running in Bypass Permissions mode.

  https://code.claude.com/docs/en/security

  ❯ No, exit
    Yes, I accept

  enter to confirm · esc to cancel`;
  const bypass: StartupPrompt = {
    screen: "\x1b[?2004h" + warning,
    redraw: "\r\x1b[2C No, exit\r\x1b[2C\x1b[1B❯\x1b[5GYes, I accept",
    fullAccess: true,
    permissionMode: "bypassPermissions",
  };

  it.live("sends exactly one arrow and confirms only the redrawn accept selection", () =>
    Effect.promise(async () => {
      const f = await fixture(bypass);
      const { query } = f.open();
      await vi.waitFor(() => expect(f.keys).toEqual(["\x1b[B", "\r"]), { timeout: 4000 });
      await f.drain();
      query.close();
    }),
  );

  for (const [name, dialog, keys] of [
    ["launch override", { ...bypass, fullAccess: false }, []],
    ["auto", { ...bypass, permissionMode: "auto" }, []],
    ["approval required", { ...bypass, permissionMode: "default" }, []],
    [
      "changed dialog",
      { ...bypass, redraw: "Private prompt\nNo, exit\n❯ Yes, I accept" },
      ["\x1b[B"],
    ],
    ["exit still selected", { ...bypass, redraw: "❯ No, exit\nYes, I accept" }, ["\x1b[B"]],
  ] as const) {
    it.live("blocks unsafe startup without echoing the screen: " + name, () =>
      Effect.promise(async () => {
        const f = await fixture(dialog);
        const { query } = f.open();
        const denied = !dialog.fullAccess || dialog.permissionMode !== "bypassPermissions";
        await expect(query.next()).rejects.toThrow(
          denied
            ? /^Claude Code requested bypass permissions[^\n]+$/
            : /^Could not verify the Claude Code startup selection[^\n]+$/,
        );
        expect(f.keys).toEqual(keys);
        expect(f.spawns).toHaveLength(1);
        expect(f.tracking.active).toBe(0);
      }),
    );
  }

  for (const [name, screen] of [
    ["verbatim warning", warning],
    ["a question in the history", "\x1b[?2004h❯ 是否确认？"],
    [
      "a quoted folder prompt",
      "\x1b[?2004h\x1b[?1049hTrust this folder?\n❯ No, exit\nYes, I trust this folder\nenter to confirm · esc to cancel",
    ],
    [
      "alternate screen",
      "\x1b[?2004h\x1b[?1049h" + "是否确认？❯ 选项 y/n".repeat(400) + bypass.screen,
    ],
    ["truncated history", "\x1b[?1049h" + "x".repeat(17000) + bypass.screen],
    ["unknown prompt", "\x1b[?2004hPrivate prompt\n❯ Yes\nEnter to confirm · Esc to cancel"],
  ] as const) {
    it.live("waits for a late resume hook without typing into " + name, () =>
      Effect.promise(async () => {
        const f = await fixture({ ...bypass, screen });
        const { query, input } = f.open(true);
        await vi.waitFor(() => expect(f.spawns).toHaveLength(1));
        const now = Date.now;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now() + 20_000);
        try {
          await vi.waitFor(() => expect(clock.mock.calls.length).toBeGreaterThan(4));
          await f.hook("session-start");
          await input.ready;
          expect(f.keys).toEqual([]);
          expect(f.approvals).toEqual([]);
          expect(f.tracking.active).toBe(1);
        } finally {
          clock.mockRestore();
          query.close();
        }
      }),
    );
  }

  it.live("does not repeat the arrow or confirm when the selection never redraws", () =>
    Effect.promise(async () => {
      const f = await fixture({ ...bypass, redraw: "" });
      const { query } = f.open();
      await vi.waitFor(() => expect(f.keys).toEqual(["\x1b[B"]));
      const now = Date.now;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now() + 6_000);
      try {
        await expect(query.next()).rejects.toThrow(
          /^Could not verify the Claude Code startup selection/,
        );
        expect(f.keys).toEqual(["\x1b[B"]);
      } finally {
        clock.mockRestore();
      }
    }),
  );

  it.live("continues only after explicit trust and the selection redraw", () =>
    Effect.promise(async () => {
      const f = await fixture("consent");
      const { query } = f.open();
      await vi.waitFor(() => expect(f.keys).toEqual(["\x1b[B", "\r"]), { timeout: 4000 });
      expect(f.approvals).toHaveLength(1);
      await f.drain();
      query.close();
    }),
  );
  for (const mode of ["refuse", "mismatch"] as const) {
    it.live("sends no keys on workspace " + mode, () =>
      Effect.promise(async () => {
        const f = await fixture(mode);
        const { query } = f.open();
        await expect(query.next()).rejects.toThrow(/Claude Code requires workspace trust/);
        expect(f.keys).toEqual([]);
        expect(f.approvals).toHaveLength(mode === "refuse" ? 1 : 0);
      }),
    );
  }
  it.live("reports an unprompted native resume and preserves the stop decision", () =>
    Effect.promise(async () => {
      const f = await fixture();
      f.recordCompletedTurn();
      f.append({
        type: "user",
        message: { role: "user", content: "[Request interrupted by user]" },
      });
      let stopCalls = 0;
      const { query } = f.open(
        true,
        undefined,
        async () => {
          stopCalls++;
          return { continue: false };
        },
        true,
      );
      const first = await query.next();
      expect(first.value).toMatchObject({ type: "system", subtype: "init" });
      const result = await nextResult(query);
      expect(result.result).toMatchObject({
        type: "result",
        subtype: "success",
        result: "Resumed without a user prompt",
      });
      expect(stopCalls).toBe(1);
      expect(JSON.parse(await f.hook("stop"))).toEqual({ continue: false });
      expect(f.spawns[0]?.args).toContain("--resume");
      await f.drain();
      query.close();
    }),
  );

  it.live("rejects native resume when Claude already finished the last recorded turn", () =>
    Effect.promise(async () => {
      const f = await fixture();
      f.recordCompletedTurn();
      const { input, query } = f.open(true, undefined, undefined, true);
      input.offer([]);
      await expect(query.next()).rejects.toThrow("Send a follow-up message to continue");
    }),
  );
  it.live("returns device context from the native SubagentStart hook", () =>
    Effect.promise(async () => {
      const f = await fixture();
      const { input, query } = f.open(false, "Device instructions");
      input.offer("ONE");
      await nextResult(query);
      expect(
        JSON.parse(
          await f.hook("subagent-start", {
            agent_id: "offline-agent",
            agent_type: "general-purpose",
          }),
        ),
      ).toEqual({
        hookSpecificOutput: {
          hookEventName: "SubagentStart",
          additionalContext: "Device instructions",
        },
      });
      await f.drain();
      query.close();
    }),
  );
  it.live(
    "distinguishes missing startup hooks without retrying or exposing terminal contents",
    () =>
      Effect.promise(async () => {
        const f = await fixture("silent");
        const { query } = f.open();
        await vi.waitFor(() => expect(f.spawns).toHaveLength(1));
        const now = Date.now;
        const clock = vi.spyOn(Date, "now").mockImplementation(() => now() + 91_000);
        try {
          await expect(query.next()).rejects.toThrow(
            /^Claude Code did not report a ready session within 90 seconds\.[^\n]+$/,
          );
          expect(f.spawns).toHaveLength(1);
        } finally {
          clock.mockRestore();
        }
      }),
  );

  it.live("reports a failed TUI start without creating an SDK or print-mode child", () =>
    Effect.promise(async () => {
      const f = await fixture(true);
      const { query } = f.open();
      await expect(query.next()).rejects.toThrow("Claude exited with code 7");
      expect(f.spawns).toHaveLength(1);
      expect(f.spawns[0]!.args).not.toContain("-p");
      expect(f.tracking).toEqual({ started: 1, active: 0 });
      const rejected = await fixture(false, true);
      await expect(rejected.open().query.next()).rejects.toThrow(
        "Failed to spawn PTY process with fixture.",
      );
      expect(rejected.tracking).toEqual({ started: 1, active: 0 });
    }),
  );
  it.live("keeps tools, the second turn and resumed history on the isolated account", () =>
    Effect.promise(async () => {
      const f = await fixture();
      const first = f.open();
      first.input.offer("ONE");
      const one = await nextResult(first.query);
      expect(one.result).toMatchObject({ subtype: "success", result: "DONE:ONE" });
      expect(f.tracking).toEqual({ started: 1, active: 1 });
      expect(one.messages.some((m) => m.type === "assistant")).toBe(true);
      first.input.offer("TWO");
      expect((await nextResult(first.query)).result).toMatchObject({ result: "DONE:TWO" });
      await f.drain();
      await first.query[Symbol.asyncDispose]();
      expect(f.tracking.active).toBe(0);
      const resumed = f.open(true);
      resumed.input.offer("THREE");
      const three = await nextResult(resumed.query);
      expect(three.result).toMatchObject({ result: "DONE:THREE" });
      expect(JSON.stringify(three.messages)).not.toContain("DONE:ONE");
      expect(f.approvals).toHaveLength(3);
      expect(f.approvals.every((a) => (a as { behavior: string }).behavior === "allow")).toBe(true);
      expect(f.spawns[1]!.args).toContain("--resume");
      for (const spawn of f.spawns) {
        expect(spawn.args).not.toContain("-p");
        expect(spawn.env.HOME).toBe(NodePath.join(f.root, "home"));
        expect(spawn.env.CLAUDE_CODE_ENTRYPOINT).toBeUndefined();
        expect(spawn.env.T3CODE_THREAD_ID).toBe("fixture-thread");
      }
      await f.drain();
      resumed.query.close();
      expect(f.kills).toHaveLength(2);
    }),
  );

  it.live("interrupts a pending turn and closes only its own child", () =>
    Effect.promise(async () => {
      const f = await fixture();
      const { input, query } = f.open();
      input.offer("WAIT");
      await f.submitted.promise;
      const result = nextResult(query);
      await query.interrupt();
      const interrupted = (await result).result;
      expect(interrupted).toMatchObject({ terminal_reason: "aborted_streaming" });
      expect(interrupted).not.toHaveProperty("prompt_dropped");
      await f.drain();
      query.close();
      expect(f.spawns).toHaveLength(1);
      expect(f.kills).toEqual([12346]);
    }),
  );

  it.live.each([
    { text: "UNSUBMITTED", dropped: true },
    { text: "SUBMIT_HOOK_BUSY", dropped: undefined },
  ])("reports delivery on terminal timeout: $text", ({ text, dropped }) =>
    Effect.promise(async () => {
      const f = await fixture();
      const { input, query } = f.open();
      input.offer("ONE");
      expect((await nextResult(query)).result).toMatchObject({ result: "DONE:ONE" });

      const uuid = input.offer(text);
      await f.unsubmitted.promise;
      const now = Date.now;
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now() + 121_000);
      try {
        const { result } = await nextResult(query);
        expect(result).toMatchObject({
          terminal_reason: "aborted_streaming",
          user_message_uuids: [uuid],
        });
        if (dropped) {
          expect(result).toHaveProperty("prompt_dropped", true);
        } else {
          expect(result).not.toHaveProperty("prompt_dropped");
        }
      } finally {
        clock.mockRestore();
      }
    }),
  );

  it.live("acknowledges an image follow-up absorbed by the ongoing Claude turn", () =>
    Effect.promise(async () => {
      const f = await fixture(false, false, true);
      const { input, query } = f.open();
      const first = input.offer("WAIT");
      await f.submitted.promise;
      const followup = input.offer([
        { type: "text", text: "Use this screenshot." },
        { type: "image", source: { type: "base64", media_type: "image/png", data: "AA==" } },
      ]);
      const { result } = await nextResult(query);
      expect(result).toMatchObject({
        subtype: "success",
        user_message_uuids: [first, followup],
      });
      await f.drain();
      query.close();
    }),
  );
});
