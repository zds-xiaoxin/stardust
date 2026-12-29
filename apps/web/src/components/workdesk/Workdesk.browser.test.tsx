import { clearComposerDraftsEnvironment } from "../../composerDraftStore";
import { openCommandPalette } from "~/commandPaletteBus";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEFAULT_CLIENT_SETTINGS, DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import {
  ORG_WS_METHODS,
  ProjectId,
  ProviderDriverKind,
  ProviderInstanceId,
  NodeId,
  ProviderThreadId,
  RunId,
  ThreadId,
  TurnItemId,
  WS_METHODS,
  type OrchestrationV2ProviderThread,
  type OrgSnapshot,
  type ServerProvider,
} from "@t3tools/contracts";
import { createModelCapabilities } from "@t3tools/shared/model";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import type * as Context from "effect/Context";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import stylesheet from "~/index.css?inline";
import { useRightPanelStore } from "~/rightPanelStore";
import { getRouter } from "~/router";
import { useOrgSnapshotOverride } from "~/state/organization";
import { applyLiquidGlassOpacity } from "~/liquidGlassOpacity";
import { useLiteGlassActive } from "~/liteGlassActive";
import { setAppearanceMode } from "~/hooks/useTheme";
import { applyThemePalette } from "~/themePalette";
import { startI18n, whenLocaleReady } from "~/i18n/runtime";
import { useWorkbenchMode } from "~/workbenchMode";
import { installChatRouteCommands } from "~/shortcuts/chatRouteCommands";
import { installCommandPaletteCommands } from "~/shortcuts/commandPaletteCommands";
import {
  answerRpc,
  CODEX_PROVIDER,
  ENVIRONMENT_ID,
  dispatchedCommands,
  emitShellProgress,
  emitThreadShell,
  installFakeEnvironment,
  threadWithHistory,
  threadWithQuestion,
  type FakeDriver,
  type FakeThread,
} from "../../../test/fakeEnvironment";
import { render } from "../../../test/render";
import { testUiLocale } from "../../../test/uiLocale";
import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { sampleOrgSnapshot } from "../organization/orgFixtures";
import {
  DEFAULT_QUOTA_PREFERENCES,
  QUOTA_PREFERENCES_KEY,
  quotaAccounts,
} from "../usage/quotaTopbarModel";
import { useWorkdeskStore } from "./workdeskStore";

// The socket is the only fake layer.
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);
vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const SHOTS = import.meta.env.VITE_ORG_SHOTS;
const P_STAR = ProjectId.make("proj-stardust");
const P_MEDIA = ProjectId.make("proj-media");
const P_SITE = ProjectId.make("proj-site");

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A one-turn thread placed in a project, stamped `minutes` ago. */
function work(
  id: string,
  title: string,
  projectId: ProjectId,
  minutes: number,
  patch: Partial<FakeThread> = {},
  texts?: { readonly user: string; readonly assistant: string },
  turns = 1,
): FakeThread {
  const base = threadWithHistory(id, turns, OPUS);
  const at = minutesAgo(minutes);
  const stamp = DateTime.makeUnsafe(at);
  return {
    ...base,
    title,
    projectId,
    at,
    runs: base.runs.map((run) => ({
      ...run,
      requestedAt: stamp,
      startedAt: stamp,
      completedAt: stamp,
    })),
    items: texts
      ? base.items.map((item) =>
          item.type === "user_message"
            ? { ...item, text: texts.user }
            : item.type === "assistant_message"
              ? { ...item, text: texts.assistant }
              : item,
        )
      : base.items,
    ...patch,
  };
}

function fixtures(): FakeThread[] {
  const main = work(
    "thread-duty-demo",
    "持续整理示例图库",
    P_STAR,
    2,
    {},
    {
      user: "从今天开始，持续整理示例图库，主动发现问题、修复、验证。",
      assistant:
        "收到，我把它当成一项长期职责：每晚 01:00 醒来巡一遍，白天子任务完成时也会醒。第 2 轮刚结束，下面是这一轮的状态。",
    },
    8,
  );
  const child = (index: number, title: string, running: boolean): FakeThread => ({
    ...work(`thread-duty-demo-child-${index}`, title, P_STAR, 3 + index),
    providerSubagentOf: ThreadId.make("thread-duty-demo"),
    ...(running ? { status: "running" as const } : {}),
  });
  return [
    main,
    child(1, "样稿标尺跳动 · Sonnet 修", true),
    child(2, "样稿标尺跳动 · Codex 复核", true),
    child(3, "样例列表图标被裁 · 修复", false),
    child(4, "样例列表图标被裁 · 复核", false),
    child(5, "巡检启动日志", false),
    work("thread-demo-board", "样例看板 方向评估", P_STAR, 12),
    work("thread-swap", "v0.9.2 候选包", P_STAR, 30),
    work("thread-badges", "样例列表图标被裁", P_STAR, 40),
    work("thread-media", "本周公众号 3 篇选题", P_MEDIA, 60),
    work("thread-x", "示例文章草稿", P_MEDIA, 60 * 30),
    work("thread-site-a", "样例网站首页改版", P_SITE, 60 * 24 * 4, { status: "interrupted" }),
    // Keep the accessible name stable across the relative-day clock tick during a click.
    work("thread-site-b", "样例网站英文版", P_SITE, 60 * 24 * 5 + 10),
  ];
}

function snapshotFor(): OrgSnapshot {
  const now = Date.now();
  const sample = sampleOrgSnapshot(now);
  return {
    ...sample,
    workItems: [
      ...sample.workItems.map((item) =>
        item.id === "wi-demo-board"
          ? { ...item, threadId: "thread-demo-board" }
          : item.id === "wi-badges"
            ? { ...item, status: "done" as const, resultSummary: "测试 12/12，复核通过" }
            : item.id === "wi-jitter"
              ? { ...item, threadId: "thread-duty-demo-child-1" }
              : item,
      ),
      {
        ...sample.workItems[0]!,
        id: "wi-media",
        title: "本周公众号 3 篇选题",
        botId: "bot-media",
        status: "done",
        source: "user",
        dutyId: null,
        parentItemId: null,
        projectId: P_MEDIA,
        threadId: "thread-media",
        resultSummary: "公众号 3 篇选题",
        progress: null,
      },
    ],
    decisions: [
      ...sample.decisions.map((decision) =>
        decision.id === "dec-swap"
          ? { ...decision, threadId: "thread-swap", question: "v0.9.2 需要你 Cmd+Q 换包" }
          : decision.id === "dec-demo-board"
            ? {
                ...decision,
                question: "样例看板 要不要作为下一版正式方向？",
                background: "第一阶段派发与承诺闭环已完成",
                evidence: "体验报告 · 对比截图 https://example.com/demo-board-report",
                options: [
                  {
                    id: "opt-rec",
                    label: "先体验一周",
                    impact: "正式版本周照常发 v0.9.2；下周一再评估",
                  },
                  {
                    id: "opt-now",
                    label: "现在并入正式版",
                    impact: "移植约半天，v0.9.2 推迟到周五",
                  },
                ],
              }
            : decision,
      ),
      {
        id: "dec-week",
        botId: "bot-chief",
        kind: "decision",
        workItemId: null,
        threadId: "thread-duty-demo",
        question: "先体验一周还是现在并入",
        background: null,
        evidence: null,
        options: [{ id: "opt-week", label: "先体验一周", impact: "总管家已据此排期" }],
        recommendedOptionId: "opt-week",
        status: "answered",
        answer: { optionId: "opt-week", text: null, at: new Date(now - 30 * 60_000).toISOString() },
        createdAt: new Date(now - 60 * 60_000).toISOString(),
      },
    ],
    rounds: sample.rounds.map((round) => ({
      ...round,
      runId: RunId.make("thread-duty-demo-run-7"),
      completed: ["样例列表图标被裁已修复，测试 12/12，复核通过"],
      started: [{ title: "样稿标尺跳动（Sonnet 修 → Codex 复核）", workItemId: "wi-jitter" }],
      nextWake: "子任务完成时，或今晚 01:00",
    })),
  };
}

/** Four reasoning levels, so the picker shows the 推理 slider. */
function reasoningCapabilities() {
  return createModelCapabilities({
    optionDescriptors: [
      {
        id: "effort",
        label: "Reasoning",
        type: "select",
        role: "reasoning",
        currentValue: "high",
        options: [
          { id: "low", label: "Low" },
          { id: "medium", label: "Medium" },
          { id: "high", label: "High", isDefault: true },
          { id: "max", label: "Max" },
        ],
      },
    ],
  });
}

const OPUS = { instanceId: ProviderInstanceId.make("claudeAgent"), model: "claude-opus-5-5" };
const CLAUDE = {
  instanceId: "claudeAgent",
  driver: "claudeAgent",
  enabled: true,
  installed: true,
  version: "1.0.0",
  status: "ready",
  auth: { status: "authenticated" },
  checkedAt: "2026-03-17T19:12:28.000Z",
  models: [
    {
      slug: "claude-opus-5-5",
      name: "Claude Opus 5.5",
      isCustom: false,
      capabilities: reasoningCapabilities(),
    },
    {
      slug: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      isCustom: false,
      capabilities: reasoningCapabilities(),
    },
  ],
  slashCommands: [{ name: "compact" }],
  skills: [
    { name: "pdf", path: "/skills/pdf", enabled: true, description: "读写 PDF" },
    { name: "deploy", path: "/skills/deploy", enabled: true, shortDescription: "发版" },
  ],
  displayName: "Claude 81 号",
  usageLimits: usage(28),
};
/** A fresh quota reading, so the capsule shows. */
function usage(usedPercent: number) {
  return {
    checkedAt: new Date().toISOString(),
    windows: [
      {
        id: "session",
        kind: "session",
        label: "5h",
        usedPercent,
        windowDurationMins: 300,
        resetsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    ],
  };
}
const CODEX = { ...CODEX_PROVIDER, displayName: "Codex 1", usageLimits: usage(40) };

/** The chief's own ongoing conversation, long enough to scroll. */
function chiefConsole(): FakeThread {
  return work(
    "thread-chief",
    "星尘总管家",
    P_STAR,
    1,
    {},
    {
      user: "定时任务以后都归你管吧",
      assistant: "先准备一份样稿，确认后再安排实现与验收。",
    },
    10,
  );
}

/** The same work on Claude, the conversation with a reported context so its ring draws. */
function claudeFixtures(): FakeThread[] {
  return fixtures().map((thread) => ({
    ...thread,
    ...(thread.id === "thread-duty-demo"
      ? {
          providerThreads: [
            {
              id: ProviderThreadId.make("provider-duty-demo"),
              driver: ProviderDriverKind.make("claudeAgent"),
              providerInstanceId: OPUS.instanceId,
              providerSessionId: null,
              appThreadId: thread.id,
              ownerNodeId: null,
              nativeThreadRef: null,
              nativeConversationHeadRef: null,
              status: "idle",
              firstRunOrdinal: 1,
              lastRunOrdinal: 1,
              handoffIds: [],
              forkedFrom: null,
              pendingBackgroundTasks: [],
              contextUsage: { usedTokens: 12_400, maxTokens: 200_000 },
              nativeMetadata: null,
              goal: null,
              createdAt: DateTime.makeUnsafe(minutesAgo(30)),
              updatedAt: DateTime.makeUnsafe(minutesAgo(2)),
            } satisfies OrchestrationV2ProviderThread,
          ],
        }
      : {}),
  }));
}

/** The org record with a few nightly rounds of the duty, for the 定时 view. */
function dualSnapshot(): OrgSnapshot {
  const base = snapshotFor();
  return {
    ...base,
    rounds: [
      ...base.rounds,
      {
        id: "round-1",
        botId: "bot-chief",
        threadId: "thread-duty-demo",
        runId: null,
        completed: ["发现 2 项，1 项等你拍板"],
        started: [],
        nextWake: null,
        decisionIds: [],
        costUsd: 0.64,
        missing: false,
        reportedAt: ROUND_AT(1),
      },
      {
        id: "round-0",
        botId: "bot-chief",
        threadId: "thread-duty-demo",
        runId: null,
        completed: [],
        started: [],
        nextWake: null,
        decisionIds: [],
        costUsd: 0.11,
        missing: false,
        reportedAt: ROUND_AT(2),
      },
    ],
  };
}

async function settle() {
  // oxlint-disable-next-line t3code/no-real-time-wait-in-tests, t3code/no-frame-waits-in-browser-tests -- lets the theme and popovers paint before a capture
  await new Promise((resolve) => setTimeout(resolve, 400));
}

async function shot(name: string) {
  if (!SHOTS) return;
  // The sidebar list from its top, as it opens.
  const list = document.querySelector<HTMLElement>("[data-workdesk-list]");
  if (list) list.scrollTop = 0;
  // Toasts from earlier steps fade on their own; the capture shows the page under them.
  for (const viewport of document.querySelectorAll<HTMLElement>('[data-slot="toast-viewport"]')) {
    viewport.style.visibility = "hidden";
  }
  await settle();
  await page.screenshot({ path: `__org_shots__/${name}.png`, animations: "disabled" });
  for (const viewport of document.querySelectorAll<HTMLElement>('[data-slot="toast-viewport"]')) {
    viewport.style.visibility = "";
  }
}

const ROUND_AT = (daysAgo: number) => {
  const at = new Date();
  at.setDate(at.getDate() - daysAgo);
  at.setHours(1, 0, 0, 0);
  return at.toISOString();
};

/** A user's scheduled task as the server lists it. */
function scheduledTask(id: string, title: string, patch: Record<string, unknown>) {
  return {
    id,
    title,
    prompt: `${title}（示例）`,
    enabled: true,
    schedule: { type: "fixed_time", timeOfDay: "18:00" },
    projectId: P_STAR,
    threadId: null,
    workspaceStrategy: { type: "root" },
    modelSelection: OPUS,
    runtimeMode: "approval-required",
    interactionMode: "default",
    createdBy: "user",
    creationSource: "web",
    createdAt: minutesAgo(10_000),
    updatedAt: minutesAgo(600),
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "never",
    lastRunError: null,
    runCount: 0,
    ...patch,
  };
}

/**
 * The window header is 54px tall. The document ends at the inspector, and the composer is centered within it.
 */
function measureGrid() {
  const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
  const sidebar = rect('[data-slot="sidebar-inner"]');
  const topRow = rect("[data-workdesk-top-row]");
  const header = rect("[data-chat-header]");
  const headerPad = Number.parseFloat(
    getComputedStyle(document.querySelector("[data-chat-header]")!).paddingTop,
  );
  const controls = rect("[data-workspace-titlebar-controls]");
  const quota = rect("[data-quota-topbar]");
  const card = rect("[data-thread-details-panel]");
  const newGoal = rect("[data-workdesk-new-thread]");
  const shell = rect('[data-slot="composer-shell"]');
  const tray = rect("[data-session-stats-dock]");
  const lane = rect('[data-message-role="assistant"]');
  return {
    viewport: { width: window.innerWidth, height: window.innerHeight },
    sidebar: { left: sidebar.left, top: sidebar.top, right: sidebar.right, bottom: sidebar.bottom },
    topRow: {
      sidebar: [topRow.top, topRow.bottom],
      header: [header.top + headerPad, header.bottom],
      controls: [controls.top, controls.bottom],
      quotaCenter: (quota.top + quota.bottom) / 2,
    },
    columnGap: header.left - sidebar.right,
    firstLine: { sidebar: newGoal.top, card: card.top, canvasTop: header.bottom },
    card: { left: card.left, right: card.right, width: card.width },
    quotaLeft: quota.left,
    quotaGap: controls.left - quota.right,
    controlsRight: controls.right,
    composer: { left: shell.left, right: shell.right },
    lane: { left: lane.left, right: lane.right },
    trayBottom: tray.bottom,
  };
}

function expectGrid(grid: ReturnType<typeof measureGrid>) {
  const { width, height } = grid.viewport;
  expect(grid.sidebar).toEqual({
    left: 0,
    top: 0,
    right: grid.sidebar.right,
    bottom: height,
  });
  expect(grid.topRow.sidebar).toEqual([0, 54]);
  expect(grid.topRow.header).toEqual([0, 54]);
  expect(grid.topRow.controls).toEqual([5, 49]);
  expect(Math.abs(grid.topRow.quotaCenter - 27)).toBeLessThanOrEqual(1);
  expect(grid.firstLine.sidebar).toBe(grid.topRow.header[1]! + 8);
  expect(grid.firstLine.card).toBe(54);
  expect(grid.card.width).toBe(302);
  expect(grid.card.right).toBe(width);
  expect(grid.quotaLeft).toBeGreaterThanOrEqual(grid.card.left);
  expect(grid.quotaGap).toBeGreaterThanOrEqual(10);
  expect(grid.quotaGap).toBeLessThanOrEqual(16);
  expect(grid.controlsRight).toBe(grid.card.right - 10);
  expect(grid.composer).toEqual(grid.lane);
  expect(grid.trayBottom).toBe(grid.sidebar.bottom - 4);
}

/** The nearest ancestor that scrolls vertically. */
function scrollParent(element: Element | null): HTMLElement | null {
  for (let node = element?.parentElement ?? null; node; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if (
      (overflow === "auto" || overflow === "scroll") &&
      node.scrollHeight > node.clientHeight + 4
    ) {
      return node;
    }
  }
  return null;
}

/** The alpha of a computed colour: rgb()/rgba() and the slash form of oklab() and friends. */
function alpha(color: string): number {
  if (color === "transparent") return 0;
  const slash = /\/\s*([\d.]+)(%?)\s*\)$/.exec(color);
  if (slash) return Number.parseFloat(slash[1]!) / (slash[2] ? 100 : 1);
  const rgba = /^rgba\(([^)]+)\)$/.exec(color);
  if (rgba) return Number.parseFloat(rgba[1]!.split(",")[3] ?? "1");
  return 1;
}

/**
 * The tray sits on clean canvas at any scroll position: one fade (the timeline's own mask) ends
 * above the composer, so no opaque block sits behind it, and nothing clips the overlay, so the
 * composer's shadow dies away softly instead of ending in a straight edge.
 */
function expectTrayOnCleanBackground() {
  const tray = document.querySelector("[data-session-stats-dock]")!.getBoundingClientRect();
  expect(document.querySelector("[data-composer-dock-backdrop]")).toBeNull();
  const overlay = document.querySelector<HTMLElement>("[data-chat-composer-overlay]")!;
  expect(Number(getComputedStyle(overlay).zIndex)).toBeGreaterThan(0);
  expect(getComputedStyle(overlay).clipPath).toBe("none");
  // The conversation is masked out from the bottom up to the top of the composer's overlay.
  const timeline = document.querySelector<HTMLElement>(".messages-timeline-scroll")!;
  expect(timeline.classList.contains("composer-bottom-fade")).toBe(true);
  expect(Number.parseFloat(timeline.style.getPropertyValue("--composer-fade-d"))).toBeGreaterThan(
    0,
  );
  // Every message that reaches down to the tray is under the overlay, not in it.
  const messages = [...document.querySelectorAll("[data-message-role]")].filter((node) => {
    const box = node.getBoundingClientRect();
    return box.bottom > tray.top && box.top < tray.bottom;
  });
  for (const message of messages) expect(overlay.contains(message)).toBe(false);
  // The composer card is opaque and ends above the tray; nothing paints a bar behind the tray.
  const host = document.querySelector<HTMLElement>('[data-slot="composer-host"]')!;
  expect(alpha(getComputedStyle(host).backgroundColor)).toBeGreaterThanOrEqual(0.5);
  expect(getComputedStyle(host).backdropFilter).toBe("none");
  expect(host.getBoundingClientRect().bottom).toBeLessThanOrEqual(tray.top + 1);
  const shell = document.querySelector<HTMLElement>('[data-slot="composer-shell"]')!;
  expect(getComputedStyle(shell, "::before").display).toBe("none");
}

/** Only the navigation retains vibrancy. The writing surface and inspector have solid fills. */
function expectDeskMaterials() {
  const style = (selector: string, pseudo?: string) =>
    getComputedStyle(document.querySelector(selector)!, pseudo);
  const glass = [
    '[data-slot="sidebar-inner"]',
    "[data-quota-topbar]",
    "[data-panel-layout-controls]",
    '[data-chat-composer-stack] [data-slot="composer-host"]',
  ];
  const host = style('[data-chat-composer-stack] [data-slot="composer-host"]');
  expect(host.borderTopLeftRadius).toBe("16px");
  expect(style("[data-chat-composer-body]").fontSize).toBe("16px");
  expect(host.backgroundColor).toBe("rgb(255, 255, 255)");
  expect(host.backdropFilter).toBe("none");
  expect(style('[data-slot="sidebar-inner"]').borderTopLeftRadius).toBe("0px");
  expect(style('[data-slot="sidebar-inner"]').backdropFilter).toContain("blur(30px)");
  expect(style("[data-panel-layout-controls]").backdropFilter).toBe("none");
  expect(style("[data-thread-details-card]").borderTopLeftRadius).toBe("0px");
  // No glass on glass, and none on rows or messages.
  for (const selector of glass) {
    for (const node of document.querySelector(selector)!.querySelectorAll("*")) {
      expect(getComputedStyle(node).backdropFilter).toBe("none");
    }
  }
  for (const node of document.querySelectorAll("[data-message-role] *")) {
    expect(getComputedStyle(node).backdropFilter).toBe("none");
  }
  // Rows inside glass are a plain fill with radius 10; no tinted nav icons any more.
  const newThread = style("[data-workdesk-new-thread]");
  expect(newThread.backgroundColor).toBe("rgba(255, 255, 255, 0.72)");
  expect(newThread.borderTopLeftRadius).toBe("11px");
  expect(style("[data-thread-details-card]").backgroundColor).toBe("rgb(248, 248, 250)");
  expect(style("[data-thread-details-card]").backdropFilter).toBe("none");
  const send = style("[data-chat-composer-form] button[data-workdesk-send]");
  expect(send.transitionProperty).toContain("border-radius");
  const bubble = style('[data-message-role="user"] .bg-message');
  expect(bubble.backgroundColor).toBe("rgb(244, 245, 248)");
  expect(bubble.boxShadow).toBe("none");
  const canvas = document.querySelector("[data-chat-canvas]")!.getBoundingClientRect();
  const card = document.querySelector("[data-thread-details-panel]")!.getBoundingClientRect();
  expect(style("[data-chat-canvas]").backgroundColor).toBe("rgb(255, 255, 255)");
  expect(style("[data-chat-canvas]", "::before").content).toBe("none");
  expect(card.top).toBe(canvas.top);
  expect(card.right).toBe(canvas.right);
  expect(card.bottom).toBe(canvas.bottom);
  expect(card.width).toBe(302);
}

/** The capsule's other two logins, so it has four accounts to fit into three segments. */
const CLAUDE_2 = {
  ...CLAUDE,
  instanceId: "claudeAgent-2",
  displayName: "Claude 82 号",
  usageLimits: usage(12),
};
const GEMINI = {
  ...CLAUDE,
  instanceId: "antigravity",
  driver: "antigravity",
  displayName: "Gemini",
  models: [{ slug: "gemini-4-neon", name: "Gemini 4 Neon", isCustom: false, capabilities: null }],
  slashCommands: [],
  usageLimits: usage(60),
};
/** Model favorites saved in settings, as the server reports them after a restart. */
const SAVED_FAVORITES = [
  { provider: "claudeAgent", model: "claude-opus-5-5" },
  { provider: "codex", model: "gpt-5.5" },
  { provider: "codex", model: "gpt-5.4" },
];

/** Every colour in a computed background-image, as [r, g, b, alpha]. */
function gradientColors(image: string): Array<readonly [number, number, number, number]> {
  return [...image.matchAll(/rgba?\(([^)]+)\)/g)].map((match) => {
    const [r, g, b, a] = match[1]!
      .split(/[ ,/]+/)
      .filter(Boolean)
      .map(Number);
    return [r!, g!, b!, a ?? 1] as const;
  });
}

it("chief child projection moves one task between running and waiting", async () => {
  const asked = threadWithQuestion("judge-child", "确认发送吗？");
  const request = asked.runtimeRequests![0]!;
  const child = {
    ...work("judge-child", "核对首页", P_STAR, 1),
    providerSubagentOf: ThreadId.make("thread-chief"),
    status: "running" as const,
  };
  await withChief(
    chiefChatThread("chat"),
    "light",
    async ({ q, all }) => {
      await vi.waitFor(() => expect(q("[data-workdesk-bot-header]")).not.toBeNull());
      useOrgSnapshotOverride.setState({
        snapshot: { ...dualSnapshot(), decisions: [], workItems: [] },
      });
      const row = '[data-workdesk-row$=":thread-chief"]';
      const question = '[data-workdesk-inbox-entry$=":judge-child"]';
      await emitThreadShell(child);
      await vi.waitFor(() => expect(all(row)).toHaveLength(1));
      expect(all(question)).toHaveLength(0);
      await userEvent.click(q('[data-workdesk-children-toggle$=":thread-chief"]')!);
      await vi.waitFor(() => expect(all('[data-workdesk-child$=":judge-child"]')).toHaveLength(1));
      await shot("running");
      await emitThreadShell({
        ...child,
        pendingRuntimeRequest: { id: request.id, kind: request.kind, createdAt: request.createdAt },
      });
      await vi.waitFor(() => expect(all(question)).toHaveLength(1));
      expect(all(row)).toHaveLength(0);
      await vi.waitFor(() =>
        expect(q('[data-workdesk-judgment-card$=":judge-child"]')).not.toBeNull(),
      );
      await shot("waiting");
      await emitThreadShell(child);
      await vi.waitFor(() => expect(all(question)).toHaveLength(0));
      expect(all(row)).toHaveLength(1);
      await emitThreadShell({ ...child, status: "completed" });
      await vi.waitFor(() => expect(all(row)).toHaveLength(0));
    },
    [child],
    [CLAUDE, CODEX, CLAUDE_2, GEMINI],
    true,
  );
});

it("runs the workbench sidebar: new sessions, the chief judgment card and unfinished projects", async () => {
  using _locale = testUiLocale("zh-CN");
  await page.viewport(1440, 900);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  // First in <head>, as the app loads it: component styles (the composer's send button) come later.
  document.head.prepend(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  using _environment = installFakeEnvironment(
    [
      ...claudeFixtures().map((thread) =>
        thread.id === "thread-x" ? { ...thread, settled: true as const } : thread,
      ),
      chiefConsole(),
    ],
    {
      extraProjects: [
        { id: P_STAR, title: "星尘" },
        { id: P_MEDIA, title: "自媒体" },
        { id: P_SITE, title: "样例网站" },
        { id: ProjectId.make("scratch"), title: "No project" },
      ],
      providers: [CLAUDE, CODEX, CLAUDE_2, GEMINI],
      acceptCommands: true,
      serverSettings: { favorites: SAVED_FAVORITES },
    },
  );
  const answered: unknown[] = [];
  using _answer = answerRpc(ORG_WS_METHODS.answerDecision, (input: never) => {
    answered.push(input);
    return Effect.succeed({ ok: true as const });
  });
  const runs: Array<{ readonly id: string }> = [];
  using _runNow = answerRpc(WS_METHODS.scheduledTasksRunNow, (input: { readonly id: string }) => {
    runs.push(input);
    return Effect.succeed({ task: scheduledTask(input.id, "持续整理示例图库", {}) });
  });
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.make({
      tasks: [
        scheduledTask("org-duty:duty-demo", "持续整理示例图库", {}),
        scheduledTask("task-column", "示例专栏 · 每日", {}),
        scheduledTask("task-weekly", "公众号周报", { enabled: false }),
      ],
    }),
  );
  const settingsPatches: unknown[] = [];
  using _settings = answerRpc(
    WS_METHODS.serverUpdateSettings,
    (input: { readonly patch: unknown }) => {
      settingsPatches.push(input.patch);
      return Effect.succeed({ ...DEFAULT_SERVER_SETTINGS, favorites: SAVED_FAVORITES });
    },
  );
  const dispatched: unknown[] = [];
  using _dispatch = answerRpc(ORG_WS_METHODS.dispatch, (input: never) => {
    dispatched.push(input);
    return Effect.never;
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    // The user runs Stardust in Chinese.
    language: "zh",
  });
  startI18n();
  await whenLocaleReady();
  // A standalone decision has no job detail and opens its exact card in chat.
  const standalone = dualSnapshot();
  useOrgSnapshotOverride.setState({
    snapshot: {
      ...standalone,
      decisions: standalone.decisions.map((d) =>
        d.id === "dec-demo-board" ? { ...d, workItemId: null } : d,
      ),
    },
  });
  useWorkbenchMode.getState().setMode("orca");
  useOrcaBotStore.getState().setActivePanel(null);
  useWorkdeskStore.setState({
    railView: "work",
    teamBotId: null,
    botThreads: { "bot-chief": { environmentId: ENVIRONMENT_ID, threadId: "thread-chief" } },
    goalActive: false,
    goalDraft: "",
    receipt: null,
    openSignalId: null,
    answeredSignalIds: [],
    deferredUntil: {},
    chiefJudgmentTarget: null,
    onlyUnfinished: true,
    projectOpen: {},
  });
  document.documentElement.classList.remove("dark");
  applyThemePalette("stardust", "light");

  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-duty-demo`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await expect.element(page.getByTestId("composer-editor")).toBeVisible();
  const q = <T extends Element = HTMLElement>(selector: string) =>
    document.querySelector<T & HTMLElement>(selector);
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

  const mainKey = `${ENVIRONMENT_ID}:thread-duty-demo`;
  await vi.waitFor(() => {
    expect(q(`[data-workdesk-row="${mainKey}"]`)).not.toBeNull();
    expect(q("[data-context-handoff]")).not.toBeNull();
    expect(q("[data-thread-details-card]")).not.toBeNull();
  });

  // ── The sidebar, top to bottom (DESIGN.md 版面) ─────────────────────────────────────────
  // 星宝 (no tile) + Stardust, the toggle and search; no T3 mark, no 工作 / 团队 rows.
  expect(q("[data-workdesk-brand]")?.textContent).toBe("星尘");
  expect(q("[data-workdesk-brand] [data-stardust-mark]")).not.toBeNull();
  expect(
    q(
      "[data-workdesk-brand] svg > rect, [data-workdesk-brand] ellipse, [data-workdesk-brand] linearGradient",
    ),
  ).toBeNull();
  expect(all("[data-workdesk-brand] [data-flight-eyes] rect")).toHaveLength(2);
  expect(q("[data-workdesk-sidebar-toggle]")).not.toBeNull();
  expect(q("[data-workdesk-search-toggle]")).not.toBeNull();
  expect(q("[data-workdesk-nav]")).toBeNull();
  expect(q("[data-workdesk-new-goal]")).toBeNull();
  expect(q("[data-workdesk-new-thread]")?.textContent).toBe("新会话⌘N");
  expect(q('[data-workdesk-chief="bot-chief"]')?.textContent).toContain("星尘总管家");
  expect(q('[data-workdesk-chief="bot-chief"] [data-assistant-mascot="xingbao"]')).not.toBeNull();
  const order = [
    "[data-workdesk-new-thread]",
    "[data-workdesk-assistants]",
    "[data-workdesk-projects]",
  ].map((selector) => q(selector)!.getBoundingClientRect().top);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
  expect(q("[data-workdesk-judgment], [data-workdesk-background-toggle]")).toBeNull();
  const judgment = all("[data-workdesk-judgment-row]");
  expect(judgment.length).toBeGreaterThan(0);
  expect(judgment[0]?.closest('[data-workdesk-attention="waiting"]')).not.toBeNull();
  expect(judgment[0]?.textContent).toContain("样例看板 要不要作为下一版正式方向？");
  const badge = q('[data-workdesk-attention="waiting"] [data-workdesk-attention-count]')!;
  expect(Number(badge.textContent)).toBeGreaterThan(1);
  expect(getComputedStyle(badge).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect(q("[data-workdesk-judgment-tag]")?.textContent).toBe("待确认");

  const toggle = q("[data-workdesk-only-unfinished]")!;
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  const staleDot = q(
    `[data-workdesk-row="${ENVIRONMENT_ID}:thread-site-a"] [data-workdesk-stale-dot]`,
  )!;
  const staleColor = channels(getComputedStyle(staleDot).backgroundColor);
  expect(Math.max(...staleColor.rgb) - Math.min(...staleColor.rgb)).toBeLessThan(15);
  expect(q(`[data-workdesk-row="${mainKey}"] [data-workdesk-stale-dot]`)).toBeNull();

  const completed = q("[data-workdesk-completed-projects]")!;
  const mediaRow = `[data-workdesk-row="${ENVIRONMENT_ID}:thread-media"]`;
  const completedProject = () =>
    all("[data-completed] [data-workdesk-project-toggle]").find((button) =>
      button.textContent?.includes("自媒体"),
    );
  expect(completed.textContent).toMatch(/^其余 \d+ 个项目$/);
  expect(completed.closest("section")).toBe(q("[data-workdesk-projects]")?.lastElementChild);
  expect(completed.getAttribute("aria-expanded")).toBe("false");
  expect(completedProject()).toBeUndefined();
  expect(q(mediaRow)).toBeNull();
  await userEvent.click(completed);
  await vi.waitFor(() => expect(completedProject()).toBeDefined());
  expect(
    all("[data-workdesk-project-toggle]").some((button) => button.textContent?.includes("未归类")),
  ).toBe(true);
  expect(q(mediaRow)).toBeNull();
  await userEvent.click(completedProject()!);
  await vi.waitFor(() => expect(q(mediaRow)).not.toBeNull());
  expect(completed.getAttribute("aria-expanded")).toBe("true");
  expect(completedProject()?.textContent).toBe("自媒体2");
  await userEvent.click(completed);
  await vi.waitFor(() => expect(q(mediaRow)).toBeNull());

  await userEvent.click(toggle);
  await vi.waitFor(() => expect(q(mediaRow)).not.toBeNull());
  expect(q("[data-workdesk-completed-projects]")).toBeNull();
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(useWorkdeskStore.getState().onlyUnfinished).toBe(false);
  await userEvent.click(toggle);
  await vi.waitFor(() => expect(q(mediaRow)).toBeNull());

  // Team is beside Assistants. The dock has four icon actions plus More.
  expect(
    all("[data-workdesk-tool]").map((tool) => tool.getAttribute("data-workdesk-tool")),
  ).toEqual(["team", "automations", "skills", "usage", "settings"]);
  expect(q('[data-workdesk-tool="automations"]')?.textContent).toBe("");
  expect(q('[data-workdesk-tool="automations"]')?.getAttribute("aria-label")).toContain("自动化");
  for (const [tool, icon] of [
    ["automations", "refresh-cw"],
    ["skills", "sparkles"],
    ["usage", "gauge"],
    ["settings", "settings"],
  ]) {
    expect(q(`[data-workdesk-tool="${tool}"] svg.lucide-${icon}`)).not.toBeNull();
  }
  expect(q('[data-workdesk-bottom="more"] svg.lucide-ellipsis')).not.toBeNull();
  expect(q('[data-workdesk-tool="team"]')?.textContent).toBe("");
  expect(q('[data-workdesk-bottom="more"]')).not.toBeNull();
  expect(q('[data-workdesk-bottom="settings"]')).toBeNull();
  await shot("v3-sidebar-work-light");

  const card = q("[data-thread-details-card]")!;
  expect(card.querySelector("[data-inspector-tabs]")).not.toBeNull();
  const artifactTab = [...card.querySelectorAll("button")].find((button) =>
    /^产物/.test(button.textContent ?? ""),
  )!;
  await userEvent.click(artifactTab);
  await vi.waitFor(() => expect(card.querySelector("[data-artifact-wall]")).not.toBeNull());
  expect(card.querySelector("[data-workdesk-artifact-deck]")).toBeNull();

  // ── Glass and the window ────────────────────────────────────────────────────────────────
  expectTrayOnCleanBackground();
  expectDeskMaterials();
  const grid = measureGrid();
  expectGrid(grid);
  // The window is neutral grey: the wash behind the glass has no hue, and none at all when the
  // glass is opaque or off.
  for (const [r, g, b] of gradientColors(getComputedStyle(document.body).backgroundImage)) {
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(16);
  }
  applyLiquidGlassOpacity(document.documentElement, 100);
  try {
    await settle();
    const opaque = getComputedStyle(document.body);
    expect(opaque.backgroundColor).toBe("rgb(237, 238, 242)");
    for (const [, , , a] of gradientColors(opaque.backgroundImage)) expect(a).toBe(0);
    await shot("v3-glass-off-light");
  } finally {
    applyLiquidGlassOpacity(document.documentElement, 80);
  }

  // The pinned logins sit side by side on the capsule (three at most), never under the controls.
  const capsule = q('[data-quota-topbar][data-variant="workdesk"]')!;
  await vi.waitFor(() => expect(capsule.querySelectorAll("[data-quota-id]")).toHaveLength(3));
  const controls = q("[data-workspace-titlebar-controls]")!.getBoundingClientRect();
  const capsuleBox = capsule.getBoundingClientRect();
  expect(capsuleBox.right).toBeLessThanOrEqual(controls.left);
  expect(capsule.scrollWidth).toBeLessThanOrEqual(capsule.clientWidth);
  // Electron applies app-region rects in document order (drag adds, no-drag subtracts), so the
  // capsule's no-drag rect must come after every drag strip or the window swallows its clicks.
  const slot = capsule.closest<HTMLElement>("[data-workdesk-quota-slot]")!;
  expect(getComputedStyle(capsule).getPropertyValue("-webkit-app-region")).toBe("no-drag");
  // These are drag strips in the desktop app (the browser test has no desktop bridge).
  const dragStrips = [
    ...document.querySelectorAll<HTMLElement>(
      "[data-chat-header], [data-right-panel-tabbar], [data-workdesk-top-row], .drag-region",
    ),
  ];
  expect(dragStrips.length).toBeGreaterThan(0);
  for (const strip of dragStrips) {
    expect(strip.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  const segments = [...capsule.querySelectorAll<HTMLElement>("[data-quota-id]")];
  for (const segment of segments) {
    const box = segment.getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(capsuleBox.right + 0.5);
    expect(segment.querySelector("[data-quota-remaining]")).not.toBeNull();
  }
  await shotOf(
    capsule.closest<HTMLElement>("[data-workdesk-quota-slot]")!,
    "v3-capsule-4-accounts-crop",
  );

  // ── Lite glass: capsule plus buttons span the right panel; one sheet down to its bottom edge ──
  const root = document.documentElement;
  root.dataset.glass = "lite";
  useLiteGlassActive.setState(true, true);
  try {
    await vi.waitFor(() => {
      const card = q("[data-thread-details-card]")!.getBoundingClientRect();
      const quota = capsule.getBoundingClientRect();
      const buttons = q("[data-panel-layout-controls]")!.getBoundingClientRect();
      expect(quota.left).toBeCloseTo(card.left, 0);
      expect(buttons.right).toBeCloseTo(card.right, 0);
      expect(buttons.left - quota.right).toBeCloseTo(8, 0);
      const canvas = q("[data-chat-canvas]")!;
      const sheetBottom =
        canvas.getBoundingClientRect().bottom -
        parseFloat(getComputedStyle(canvas, "::before").bottom);
      expect(sheetBottom).toBeCloseTo(card.bottom, 0);
      // The composer is a solid field set into the sheet, 16px above its bottom edge.
      const composer = q('[data-slot="composer-host"]')!;
      expect(sheetBottom - composer.getBoundingClientRect().bottom).toBeCloseTo(16, 0);
      expect(getComputedStyle(composer).backgroundColor).toBe("rgb(243, 244, 248)");
      expect(getComputedStyle(composer).boxShadow).toBe("none");
      expect(getComputedStyle(composer).backdropFilter).toBe("none");
      expect(getComputedStyle(q(".messages-timeline-scroll")!).maskImage).toContain("gradient");
    });
  } finally {
    delete root.dataset.glass;
    useLiteGlassActive.setState(false, true);
  }

  // ── 新会话 ⌘N: a plain new session in the current project, no goal draft ────────────────
  await userEvent.click(q("[data-workdesk-new-thread]")!);
  await vi.waitFor(() => expect(router.state.location.pathname).toMatch(/^\/draft\//));
  expect(q("[data-workdesk-goal-line]")).toBeNull();
  expect(useWorkdeskStore.getState().goalActive).toBe(false);
  expect(dispatched).toHaveLength(0);

  // ── The model picker B+ ────────────────────────────────────────────────────────────────
  await userEvent.click(q("[data-chat-composer-form] [data-chat-provider-model-picker]")!);
  const popup = await vi.waitFor(() => {
    const node = q('[data-slot="popover-popup"][data-v9-model-picker-popup]');
    expect(node).not.toBeNull();
    return node!;
  });
  await settle();
  expect(Math.round(popup.getBoundingClientRect().width)).toBe(292);
  // 常用 first and open by default, from the favorites saved in settings, ⌘1–⌘4.
  const tabs = [...popup.querySelectorAll<HTMLElement>("[data-v9-mp-tab]")];
  expect(tabs[0]!.getAttribute("aria-label")).toBe("常用");
  expect(tabs[0]!.getAttribute("aria-pressed")).toBe("true");
  expect(tabs.slice(1).every((tab) => tab.textContent === "")).toBe(true);
  expect(popup.querySelector('[data-v9-mp-page="previous"]')).not.toBeNull();
  expect(popup.querySelector('[data-v9-mp-page="next"]')).not.toBeNull();
  const favoriteRows = [...popup.querySelectorAll<HTMLElement>("[data-v9-mp-item]")];
  expect(favoriteRows).toHaveLength(SAVED_FAVORITES.length);
  const nameOf = (row: Element) => row.querySelector("[data-v9-mp-name]")?.firstChild?.textContent;
  expect(nameOf(favoriteRows[0]!)).toBe("Opus 5.5");
  expect(favoriteRows[0]!.querySelector("[data-v9-logo-chip]")).not.toBeNull();
  // ⌘1–⌘4 are desktop shortcuts; when shown, the hint sits right after the name.
  const kbd = favoriteRows[0]!.querySelector("[data-v9-mp-kbd]");
  if (kbd) {
    expect(kbd.textContent).toMatch(/1$/);
    expect(kbd.previousElementSibling?.hasAttribute("data-v9-mp-name")).toBe(true);
  }
  for (const row of favoriteRows) {
    expect(row.getBoundingClientRect().height).toBe(30);
    expect(row.textContent).not.toMatch(/档|%/);
  }
  // Selected segments are white and raised, never a dark block.
  for (const segment of popup.querySelectorAll<HTMLElement>(
    "[data-v9-segments] [data-checked], [data-v9-seg-pill]",
  )) {
    expect(getComputedStyle(segment).backgroundColor).toMatch(
      /^rgb\(255, 255, 255\)|^rgba\(255, 255, 255/,
    );
  }
  await shot("v3-picker-favorites-light");
  await shotOf(popup, "v3-picker-favorites-crop");
  // Pick the first favourite (⌘1 on the desktop).
  await userEvent.click(favoriteRows[0]!);
  await vi.waitFor(() =>
    expect(q("[data-chat-composer-form] [data-chat-provider-model-picker]")?.textContent).toContain(
      "Opus",
    ),
  );
  if (!q('[data-slot="popover-popup"][data-v9-model-picker-popup]')) {
    await userEvent.click(q("[data-chat-composer-form] [data-chat-provider-model-picker]")!);
  }
  await vi.waitFor(() =>
    expect(q('[data-slot="popover-popup"][data-v9-model-picker-popup]')).not.toBeNull(),
  );
  // In one account: name-only rows; hovering one shows the star that adds it to 常用.
  const picker = () => q('[data-slot="popover-popup"][data-v9-model-picker-popup]')!;
  await userEvent.click(
    picker().querySelector<HTMLElement>('[data-model-picker-provider="claudeAgent"]')!,
  );
  await vi.waitFor(() =>
    expect(picker().querySelector("[data-v9-mp-section]")?.textContent).toBe("Claude 81 号"),
  );
  const sonnet = [...picker().querySelectorAll<HTMLElement>("[data-v9-mp-item]")].find(
    (row) => nameOf(row) === "Sonnet 5.5",
  )!;
  expect(sonnet.querySelector("[data-v9-logo-chip]")).toBeNull();
  await userEvent.hover(sonnet);
  await shot("v3-picker-account-light");
  await shotOf(picker(), "v3-picker-account-crop");
  await userEvent.click(sonnet.querySelector<HTMLElement>("[data-v9-mp-fav-btn]")!);
  // The star is saved to settings, where 常用 reads it back after a restart.
  await vi.waitFor(() =>
    expect(settingsPatches).toContainEqual(
      expect.objectContaining({
        setModelFavorites: [
          { provider: "claudeAgent", model: "claude-sonnet-5-5", favorite: true },
        ],
      }),
    ),
  );

  // The reasoning slider: a 168×24 capsule with 星宝; a level change springs and blinks.
  const slider = picker().querySelector<HTMLElement>("[data-effort-slider]");
  expect(slider).not.toBeNull();
  if (slider) {
    expect(slider.querySelector(".gx-ch")!.getBoundingClientRect().width).toBe(168);
    expect(slider.querySelector(".gx-ch")!.getBoundingClientRect().height).toBe(24);
    if (SHOTS) {
      const row = slider.closest<HTMLElement>(".gx")!;
      slider.focus();
      for (let frame = 0; frame < 24; frame += 1) {
        if (frame === 4) await userEvent.keyboard("{ArrowRight}");
        if (frame === 14) await userEvent.keyboard("{ArrowLeft}");
        // oxlint-disable-next-line t3code/no-real-time-wait-in-tests, t3code/no-frame-waits-in-browser-tests -- samples the running animation for the frame sequence
        await new Promise((resolve) => setTimeout(resolve, 60));
        await page.screenshot({
          path: `__org_shots__/v3-slider-${String(frame).padStart(2, "0")}.png`,
          element: row,
        } as never);
      }
    }
  }
  await userEvent.keyboard("{Escape}");

  // The sidebar preview opens the chief's thread and focuses that exact decision card.
  await userEvent.click(q("[data-workdesk-judgment-row]")!);
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-chief`);
    expect(q('[data-workdesk-bot-header="bot-chief"]')).not.toBeNull();
    expect(q("[data-thread-details-card]")).not.toBeNull();
    expect(document.activeElement?.getAttribute("data-workdesk-judgment-card")).toBe(
      q("[data-workdesk-judgment-row]")?.getAttribute("data-workdesk-judgment-row"),
    );
  });
  const judgmentTotal = Number(badge.textContent);
  const currentCard = () => q("[data-workdesk-judgment-card]");
  expect(all("[data-workdesk-judgment-card]")).toHaveLength(1);
  expect(currentCard()?.textContent).toContain(`1/${judgmentTotal}`);
  const firstId = currentCard()?.getAttribute("data-workdesk-judgment-card");
  await userEvent.click(q("[data-workdesk-choose]")!);
  // The handled card plays its exit first (inert, leaving); only then does the next one arrive.
  await vi.waitFor(() => expect(currentCard()?.hasAttribute("data-leaving")).toBe(true));
  expect(currentCard()?.getAttribute("data-workdesk-judgment-card")).toBe(firstId);
  await vi.waitFor(() =>
    expect(currentCard()?.getAttribute("data-workdesk-judgment-card")).not.toBe(firstId),
  );
  await vi.waitFor(() => expect(currentCard()?.textContent).toContain(`2/${judgmentTotal}`));
  expect(answered).toHaveLength(1);
  expect(currentCard()?.hasAttribute("data-leaving")).toBe(false);
  const secondId = currentCard()?.getAttribute("data-workdesk-judgment-card");
  expect(q("[data-workdesk-skip]")?.textContent).toBe("稍后");
  await userEvent.click(q("[data-workdesk-skip]")!);
  await vi.waitFor(() =>
    expect(currentCard()?.getAttribute("data-workdesk-judgment-card")).not.toBe(secondId),
  );
  await vi.waitFor(() => expect(currentCard()?.textContent).toContain(`3/${judgmentTotal}`));
  expect(q('[data-inbox-fold="later"]')?.textContent).toContain("1");
  expect(all("[data-workdesk-judgment-card]")).toHaveLength(1);
  expect(answered).toHaveLength(1);
  expect(q('[data-workdesk-chief="bot-chief"]')?.getAttribute("data-active")).toBe("true");
  // The list stays on the projects; the chief opens with its self-introduction.
  expect(q('[data-workdesk-list="work"]')).not.toBeNull();
  await vi.waitFor(() => expect(q('[data-workdesk-chief-intro="timeline"]')).not.toBeNull());
  expect(q("[data-workdesk-chief-intro]")?.textContent).toContain("我是星尘总管家");
  expect(
    q('[data-workdesk-bot-header="bot-chief"] [data-assistant-mascot="xingbao"]'),
  ).not.toBeNull();
  expect(q("[data-thread-details-card]")).not.toBeNull();
  // Scroll the conversation to its top so the self-introduction shows.
  const chiefScroller = scrollParent(q('[data-message-role="assistant"]'))!;
  chiefScroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -4000, bubbles: true }));
  chiefScroller.scrollTop = 0;
  chiefScroller.dispatchEvent(new Event("scroll"));
  await shot("v3-sidebar-chief-light");
  await userEvent.click(q("[data-workdesk-bot-settings]")!);
  await vi.waitFor(() => expect(q('[role="dialog"]')).not.toBeNull());
  await userEvent.keyboard("{Escape}");

  // Sending is a normal message in the chief's conversation: no org.dispatch.
  const before = dispatchedCommands().length;
  await userEvent.click(page.getByTestId("composer-editor").element());
  await userEvent.keyboard("定时任务以后都归你管吧");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => {
    const sent = dispatchedCommands().slice(before);
    expect(sent.some((command) => command.type === "message.dispatch")).toBe(true);
  });
  expect(dispatched).toHaveLength(0);
  expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-chief`);

  useOrgSnapshotOverride.setState({ snapshot: null });
  useWorkbenchMode.getState().setMode("custom");
  useWorkdeskStore.setState({ railView: "work", botThreads: {}, onlyUnfinished: false });
});

/** Saves one element's own screenshot next to the full-window shots. */
async function shotOf(element: HTMLElement, name: string) {
  if (!SHOTS) return;
  await settle();
  await page.screenshot({ path: `__org_shots__/${name}.png`, element } as never);
}

it("reopens the last work item when the app starts on the home route", async () => {
  using _locale = testUiLocale("zh-CN");
  using _environment = installFakeEnvironment(fixtures(), {
    extraProjects: [
      { id: P_STAR, title: "星尘" },
      { id: P_MEDIA, title: "自媒体" },
      { id: P_SITE, title: "样例网站" },
    ],
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  useOrgSnapshotOverride.setState({ snapshot: snapshotFor() });
  useWorkbenchMode.getState().setMode("orca");
  useOrcaBotStore.getState().setActivePanel(null);
  useWorkdeskStore.setState({
    lastItem: { environmentId: ENVIRONMENT_ID, threadId: "thread-demo-board" },
    goalActive: false,
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/"] }));
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-demo-board`),
  );
  useOrgSnapshotOverride.setState({ snapshot: null });
  useWorkbenchMode.getState().setMode("custom");
});

it("answers questions in the workbench composer with full pills: 跳过, 下一题, then 提交", async () => {
  using _locale = testUiLocale("zh-CN");
  await page.viewport(1440, 900);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.prepend(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const asked = threadWithQuestion("thread-question", "来了一件要你判断的事，希望它怎么出现？");
  const question = (id: string, header: string, text: string, options: readonly string[]) => ({
    id,
    header,
    question: text,
    required: true,
    allowCustomAnswer: true,
    options: options.map((label, index) => ({
      label,
      value: label,
      description: index === 0 ? "推荐：判断卡直接出现在你正在看的对话里" : "",
    })),
  });
  const questions = [
    question("how", "判断怎么来", "来了一件要你判断的事，希望它怎么出现？", [
      "直接插进当前对话（推荐）",
      "只在侧栏队列亮一下",
    ]),
    question("when", "什么时候叫你", "做完要验收时，什么时候叫你？", ["马上", "攒到晚上一起"]),
    question("who", "谁来复核", "复核交给谁？", ["Codex", "Claude 82 号"]),
  ];
  const fixture: FakeThread = {
    ...asked,
    title: "判断卡的出现方式",
    projectId: P_STAR,
    status: "running",
    items: asked.items.map((item) =>
      item.type === "user_input_request" ? ({ ...item, questions } as typeof item) : item,
    ),
  };
  using _environment = installFakeEnvironment([fixture, ...fixtures()], {
    extraProjects: [{ id: P_STAR, title: "星尘" }],
    providers: [CLAUDE, CODEX],
    acceptCommands: true,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    language: "zh",
  });
  startI18n();
  await whenLocaleReady();
  useOrgSnapshotOverride.setState({ snapshot: snapshotFor() });
  useWorkbenchMode.getState().setMode("orca");
  useOrcaBotStore.getState().setActivePanel(null);
  document.documentElement.classList.remove("dark");
  applyThemePalette("stardust", "light");
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-question`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const pill = (action: string) =>
    document.querySelector<HTMLButtonElement>(`[data-composer-question-action="${action}"]`);
  await vi.waitFor(() => expect(pill("next")).not.toBeNull());
  for (const action of ["skip", "next"]) {
    const button = pill(action)!;
    expect(button.getBoundingClientRect().height, action).toBe(32);
    expect(getComputedStyle(button).paddingLeft, action).toBe("14px");
    expect(button.scrollWidth, action).toBeLessThanOrEqual(button.clientWidth);
    expect(button.getBoundingClientRect().width, action).toBeGreaterThan(
      button.getBoundingClientRect().height,
    );
  }
  // The question card on the 14px chat scale (item 21): header 12 grey, question 15 semibold
  // at 1.5, option title 14, description 12.5 grey, number badges 11; 下一题 fully opaque.
  const px = (selector: string, property: "fontSize" | "fontWeight" | "lineHeight" | "color") =>
    getComputedStyle(document.querySelector(selector)!)[property];
  const sizes = {
    header: px("[data-question-header]", "fontSize"),
    question: px("[data-question-text] p", "fontSize"),
    questionWeight: px("[data-question-text] p", "fontWeight"),
    questionLineHeight: px("[data-question-text] p", "lineHeight"),
    optionTitle: px("[data-question-option-title]", "fontSize"),
    optionDescription: px("[data-question-option-description]", "fontSize"),
    number: px("[data-question-option-number] kbd", "fontSize"),
    nextOpacity: getComputedStyle(pill("next")!).opacity,
  };
  console.log("QUESTION_CARD", JSON.stringify(sizes));
  expect(sizes).toEqual({
    header: "12px",
    question: "16px",
    questionWeight: "600",
    questionLineHeight: "24px",
    optionTitle: "14px",
    optionDescription: "12.5px",
    number: "11px",
    nextOpacity: "1",
  });
  expect(px("[data-question-header]", "color")).toBe(
    px("[data-question-option-description]", "color"),
  );
  if (SHOTS) {
    await settle();
    const card = document
      .querySelector("[data-pending-user-input-toggle]")!
      .closest<HTMLElement>("[data-slot='composer-banner'], [data-composer-banner], [data-state]")!;
    await page.screenshot({
      path: "__org_shots__/fix2-21-question-card.png",
      element: card.parentElement ?? card,
    } as never);
  }
  expect(pill("skip")!.textContent).toBe("跳过");
  expect(pill("next")!.textContent).toBe("下一题");
  const stop = document.querySelector("[data-composer-question-stop] button");
  if (stop) {
    expect(
      Math.round(stop.getBoundingClientRect().left - pill("next")!.getBoundingClientRect().right),
    ).toBe(10);
  }
  // Empty sessions keep the release inspector reachable while the composer awaits an answer.
  await vi.waitFor(() => {
    expect(document.querySelector("[data-thread-details-card]")).not.toBeNull();
    expect(document.querySelector("[data-thread-panel-toggle]")).not.toBeNull();
  });
  await shot("v3-question-mode-light");
  // Answer the first two; the last question says 提交.
  for (let index = 0; index < 2; index += 1) {
    await userEvent.keyboard("1");
    await vi.waitFor(() => expect(pill("next")?.disabled).toBe(false));
    await userEvent.click(pill("next")!);
  }
  await vi.waitFor(() => expect(pill("submit")?.textContent).toBe("提交"));
  expect(pill("submit")!.getBoundingClientRect().height).toBe(32);
  await shot("v3-question-mode-last-light");
  useOrgSnapshotOverride.setState({ snapshot: null });
  useWorkbenchMode.getState().setMode("custom");
});

/** Runs `act` and returns the ms until `ready()` holds on a painted frame. */
async function timeTo(act: () => void | Promise<void>, ready: () => boolean): Promise<number> {
  const start = performance.now();
  await act();
  for (;;) {
    if (ready()) {
      // One more frame, so the change has been painted.
      // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- measures when the change is on screen
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
      return Math.round(performance.now() - start);
    }
    if (performance.now() - start > 5_000) throw new Error("timed out");
    // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- polls by frame for the timing
    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  }
}

const TIMINGS: Record<string, number> = {};

it("fixes the 2026-12-04 audit: one page model, back in one step, tabs, Bots, 新会话 = ⌘N, menus", async () => {
  using _locale = testUiLocale("zh-CN");
  await page.viewport(1440, 900);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.prepend(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const skilled = CLAUDE;
  using _environment = installFakeEnvironment([...claudeFixtures(), chiefConsole()], {
    extraProjects: [
      { id: P_STAR, title: "星尘" },
      { id: P_MEDIA, title: "自媒体" },
      { id: P_SITE, title: "样例网站" },
    ],
    providers: [skilled, CODEX],
    acceptCommands: true,
  });
  using _tasks = answerRpc(WS_METHODS.scheduledTasksSubscribe, () =>
    Stream.make({
      tasks: [
        scheduledTask("org-duty:duty-demo", "持续整理示例图库", {}),
        scheduledTask("task-column", "示例专栏 · 每日", {}),
      ],
    }),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    language: "zh",
  });
  startI18n();
  await whenLocaleReady();
  useOrgSnapshotOverride.setState({ snapshot: dualSnapshot() });
  useWorkbenchMode.getState().setMode("orca");
  useOrcaBotStore.getState().setActivePanel(null);
  useWorkdeskStore.setState({
    railView: "work",
    botThreads: { "bot-chief": { environmentId: ENVIRONMENT_ID, threadId: "thread-chief" } },
    goalActive: false,
    answeredSignalIds: [],
    deferredUntil: {},
    chiefJudgmentTarget: null,
    onlyUnfinished: false,
    projectOpen: {},
    cardTab: "matter",
  });
  document.documentElement.classList.remove("dark");
  applyThemePalette("stardust", "light");
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-duty-demo`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const q = <T extends Element = HTMLElement>(selector: string) =>
    document.querySelector<T & HTMLElement>(selector);
  const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
  await vi.waitFor(
    () => {
      expect(q('[data-workdesk-tool="skills"]'), "skills").not.toBeNull();
      expect(q("[data-thread-details-card]"), "card").not.toBeNull();
    },
    { timeout: 5_000 },
  );
  const startPath = router.state.location.pathname;
  const listVisible = () => {
    const list = q('[data-workdesk-list="work"]');
    return list !== null && list.getBoundingClientRect().height > 0;
  };

  // The assistant shortcut and the dock share one consistent visual baseline.
  const tools = all("[data-workdesk-tool]");
  expect(tools.map((tool) => tool.getAttribute("data-workdesk-tool"))).toEqual([
    "team",
    "automations",
    "skills",
    "usage",
    "settings",
  ]);
  expect(tools[0]?.closest("[data-workdesk-assistants]")).not.toBeNull();
  const shortcuts = tools.slice(1).map((tool) => tool.getBoundingClientRect());
  expect(shortcuts[0]!.top).toBe(shortcuts[1]!.top);
  expect(shortcuts[0]!.right).toBeLessThan(shortcuts[1]!.left);
  for (const tool of tools) {
    const icon = tool.querySelector("svg")!.getBoundingClientRect();
    expect(icon.width).toBe(tool === tools[0] ? 16 : 17);
    expect(icon.height).toBe(tool === tools[0] ? 16 : 17);
    expect(tool.getAttribute("aria-label")).toBeTruthy();
  }
  for (const [index, kind] of ["team", "automations", "skills"].entries()) {
    const open = await timeTo(
      () => q(`[data-workdesk-tool="${kind}"]`)!.click(),
      () => q(`[data-workdesk-page="${kind}"] [data-workdesk-page-back]`) !== null,
    );
    TIMINGS[`open ${kind}`] = open;
    // The session list is never replaced.
    expect(listVisible(), kind).toBe(true);
    expect(q(`[data-workdesk-page="${kind}"] h1`)?.textContent).toBe(
      ["团队", "自动化", "技能"][index],
    );
    if (kind === "automations") {
      await vi.waitFor(() =>
        expect(all("[data-workdesk-automation-row]").length).toBeGreaterThan(0),
      );
    }
    if (kind === "skills") {
      expect(
        all("[data-workdesk-skill]").map((row) => row.getAttribute("data-workdesk-skill")),
      ).toEqual(["deploy", "pdf"]);
    }
    if (kind === "team") {
      expect(all("[data-workdesk-team-bot]")).toHaveLength(4);
      for (const state of all("[data-workdesk-team-bot-state]"))
        expect(state.textContent).not.toBe("");
    }
    await shot(`fix-page-${kind}`);
    // Back in one step: 返回 for two pages, Esc for the other two.
    const close = await timeTo(
      () =>
        index % 2 === 0
          ? q("[data-workdesk-page-back]")!.click()
          : void document.body.dispatchEvent(
              new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
            ),
      () => q("[data-orca-command-overlay]") === null,
    );
    TIMINGS[`close ${kind} (${index % 2 === 0 ? "返回" : "Esc"})`] = close;
    expect(router.state.location.pathname).toBe(startPath);
    expect(listVisible()).toBe(true);
  }

  const inspectorTabs = () => all("[data-inspector-tabs] button");
  const projectTab = () => inspectorTabs().find((tab) => tab.textContent === "项目");
  const artifactTab = () => inspectorTabs().find((tab) => /产物/.test(tab.textContent ?? ""));
  await vi.waitFor(() => expect(projectTab()).toBeDefined());
  await userEvent.click(artifactTab()!);
  await vi.waitFor(() => expect(q("[data-artifact-wall]")).not.toBeNull());
  const toggle = q("[data-thread-panel-toggle] button")!;
  TIMINGS["inspector toggle (hide)"] = await timeTo(
    () => toggle.click(),
    () =>
      q("[data-thread-details-card]") === null || toggle.getAttribute("aria-pressed") === "false",
  );
  TIMINGS["inspector toggle (show)"] = await timeTo(
    () => q("[data-thread-panel-toggle] button")!.click(),
    () => q("[data-thread-details-card]") !== null,
  );
  await openProjectByTitle("样例网站");
  q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-site-b"]`)!.click();
  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-site-b`);
    expect(q("[data-thread-panel-toggle]")).not.toBeNull();
    expect(q("[data-artifact-wall]")).not.toBeNull();
  });

  // ── Bots: one persistent thread, titled with its name; the composer stays empty ───────────
  const composerText = () => page.getByTestId("composer-editor").element().textContent ?? "";
  q('[data-workdesk-tool="team"]')!.click();
  await vi.waitFor(() => expect(q('[data-workdesk-team-bot="bot-release"]')).not.toBeNull());
  const expectAssistantChat = async () => {
    await vi.waitFor(() => expect(q("[data-workdesk-open-tasks]")).not.toBeNull());
    expect(q("[data-chief-goal]")).toBeNull();
    expect(q("[data-chief-mode]")).toBeNull();
  };
  const before = dispatchedCommands().length;
  TIMINGS["open role Bot (first, creates its thread)"] = await timeTo(
    () => q('[data-workdesk-team-bot="bot-release"]')!.click(),
    () => q('[data-workdesk-bot-header="bot-release"]') !== null,
  );
  await expectAssistantChat();
  const releasePath = router.state.location.pathname;
  expect(releasePath).toMatch(new RegExp(`^/${ENVIRONMENT_ID}/`));
  expect(releasePath).not.toMatch(/draft/);
  const created = dispatchedCommands()
    .slice(before)
    .find((command) => command.type === "thread.create");
  expect(created && "title" in created ? created.title : null).toBe("星尘发版官");
  expect(composerText()).toBe("");
  expect(listVisible()).toBe(true);
  await shot("fix-bot-thread");
  // Again: the same thread, nothing new.
  await userEvent.click(q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-demo-board"]`)!);
  q('[data-workdesk-tool="team"]')!.click();
  await vi.waitFor(() => expect(q('[data-workdesk-team-bot="bot-release"]')).not.toBeNull());
  TIMINGS["open role Bot (again)"] = await timeTo(
    () => q('[data-workdesk-team-bot="bot-release"]')!.click(),
    () => q("[data-workdesk-open-tasks]") !== null,
  );
  await expectAssistantChat();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(releasePath));
  expect(dispatchedCommands().filter((command) => command.type === "thread.create")).toHaveLength(
    1,
  );
  expect(composerText()).toBe("");
  // The chief: its one conversation, its name in the header, 它正在管 / 规则 / 记忆.
  let chiefLit = 0;
  TIMINGS["open 总管家 (conversation shown)"] = await timeTo(
    () => {
      q('[data-workdesk-chief="bot-chief"]')!.click();
      const start = performance.now();
      const watch = () => {
        if (q('[data-workdesk-chief="bot-chief"]')?.getAttribute("data-active") === "true")
          chiefLit = Math.round(performance.now() - start);
        else requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    },
    () => q('[data-workdesk-bot-header="bot-chief"]') !== null,
  );
  TIMINGS["open 总管家 (row lit)"] = chiefLit;
  await expectAssistantChat();
  expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-chief`);
  expect(composerText()).toBe("");

  // Both inputs start from the same rendered conversation. The router can publish
  // its new pathname before the sidebar has committed the corresponding project.
  const openSiteConversation = async () => {
    q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-site-b"]`)!.click();
    await vi.waitFor(() => {
      expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-site-b`);
      expect(q("[data-chat-header]")?.textContent).toContain("样例网站英文版");
    });
    const editor = page.getByTestId("composer-editor").element() as HTMLElement;
    editor.focus();
    expect(document.activeElement).toBe(editor);
    return editor;
  };
  await openSiteConversation();
  TIMINGS["新会话 button"] = await timeTo(
    () => q("[data-workdesk-new-thread]")!.click(),
    () => router.state.location.pathname.startsWith("/draft/"),
  );
  const byButton = router.state.location.pathname;
  const editor = await openSiteConversation();
  using _commands = { [Symbol.dispose]: installChatRouteCommands(router) };
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  TIMINGS["⌘N"] = await timeTo(
    () => {
      const event = new KeyboardEvent("keydown", {
        key: "n",
        code: "KeyN",
        metaKey: mac,
        ctrlKey: !mac,
        bubbles: true,
        cancelable: true,
      });
      editor.dispatchEvent(event);
      expect(event.defaultPrevented, "new-session shortcut was handled").toBe(true);
    },
    () => router.state.location.pathname.startsWith("/draft/"),
  );
  expect(router.state.location.pathname).toBe(byButton);
  expect(q('[role="dialog"][data-command-palette], [data-command-palette-root]')).toBeNull();

  // ── Right-click a session: 重命名, 置顶, 归档, 删除 ──────────────────────────────────────
  const row = q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-demo-board"]`)!;
  await userEvent.click(row, { button: "right" } as never);
  await vi.waitFor(() =>
    expect(all('[role="menuitem"]').map((item) => item.textContent?.trim())).toEqual([
      "重命名",
      "置顶",
      "归档",
      "删除",
    ]),
  );
  await shot("fix-context-menu");
  await userEvent.click(all('[role="menuitem"]')[0]!);
  await vi.waitFor(() =>
    expect(q(`[data-workdesk-rename="${ENVIRONMENT_ID}:thread-demo-board"]`)).not.toBeNull(),
  );
  await userEvent.keyboard("{Escape}");

  // Linked decisions open the job detail. The chief's chat still offers continue and settle.
  await userEvent.click(q("[data-workdesk-judgment-row]")!);
  await vi.waitFor(() =>
    expect(q('[data-workdesk-page="chief"]')?.textContent).toContain("样例看板"),
  );
  await userEvent.click(q('[data-workdesk-chief="bot-chief"]')!);
  await expectAssistantChat();
  await vi.waitFor(() => expect(q("[data-workdesk-judgment-card]")).not.toBeNull());
  expect(q("[data-workdesk-continue]")).toBeNull();
  const pendingBeforeSuggestion = q(
    '[data-workdesk-attention="waiting"] [data-workdesk-attention-count]',
  )?.textContent;
  await userEvent.click(q('[data-inbox-fold="suggestions"]')!);
  await userEvent.click(q("[data-chief-suggestion]")!);
  await vi.waitFor(() => expect(q("[data-workdesk-continue]")).not.toBeNull());
  expect(
    q('[data-workdesk-attention="waiting"] [data-workdesk-attention-count]')?.textContent,
  ).toBe(pendingBeforeSuggestion);
  const stale = q("[data-workdesk-continue]")!;
  const id = stale.getAttribute("data-workdesk-continue");
  expect(stale.textContent).toBe("继续");
  expect(q(`[data-workdesk-finish="${id}"]`)?.textContent).toBe("结束");
  await shot("fix-continue-actions");

  // ── The magnifier opens the full search (⌘K) directly; no inline field in the sidebar ──
  await userEvent.click(q("[data-workdesk-search-toggle]")!);
  expect(q("[data-workdesk-search]")).toBeNull();
  await vi.waitFor(() => expect(q('[data-slot="command-dialog-popup"]')).not.toBeNull());
  await shot("fix-search-opens-palette");
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(q('[data-slot="command-dialog-popup"]')).toBeNull());

  // ── ··· has no second door to a bottom-row page ───────────────────────────────────────
  await userEvent.click(q('[data-workdesk-bottom="more"]')!);
  await vi.waitFor(() => expect(q("[data-workdesk-more-menu]")).not.toBeNull());
  const more = q("[data-workdesk-more-menu]")!.textContent ?? "";
  expect(more).not.toMatch(/全部工作项|定时任务|Pull Requests|Issues/);
  // 今日简报: a page with 返回 and Esc, no 「没有…」, the same count as 等你判断.
  await userEvent.click(page.getByRole("menuitem", { name: "今日简报" }));
  await vi.waitFor(() => expect(q('[data-workdesk-page="overview"]')).not.toBeNull());
  expect(q("[data-workdesk-goal-line], [data-workdesk-goal-mode='true']")).toBeNull();
  const briefing = q('[data-workdesk-page="overview"]')!;
  expect(briefing.textContent).not.toMatch(/没有/);
  expect(q("[data-org-need-you]")?.getAttribute("data-org-need-you")).toBe(
    q('[data-workdesk-attention="waiting"] [data-workdesk-attention-count]')?.textContent,
  );
  await shot("fix-briefing");
  TIMINGS["close 今日简报 (Esc)"] = await timeTo(
    () =>
      void document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      ),
    () => q('[data-workdesk-page="overview"]') === null,
  );

  // ── ⌘K opens and closes at once, and leaves nothing inert behind ───────────────────────
  const uninstallPalette = installCommandPaletteCommands(router);
  using _palette = { [Symbol.dispose]: uninstallPalette };
  const key = (init: KeyboardEventInit) =>
    void window.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  TIMINGS["⌘K open"] = await timeTo(
    () => key({ key: "k", code: "KeyK", metaKey: mac, ctrlKey: !mac }),
    () => q('[data-testid="command-palette"] input') !== null,
  );
  await shot("fix-cmdk-open");
  TIMINGS["⌘K close (Esc)"] = await timeTo(
    () =>
      void (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      ),
    () =>
      q('[data-testid="command-palette"]') === null &&
      q('[data-slot="sidebar-inner"]')!.closest("[inert]") === null &&
      q("[data-chat-composer-form]")!.closest("[inert]") === null,
  );

  // ── Switching sessions: the row answers in the click's frame, the conversation follows ───
  q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-site-b"]`)!.click();
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-site-b`),
  );
  expect(q('[data-inbox-fold="running"]')?.getAttribute("aria-expanded")).toBe("true");
  await vi.waitFor(() =>
    expect(q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-duty-demo"]`)).not.toBeNull(),
  );
  TIMINGS["switch session (row lit)"] = await timeTo(
    () => q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-duty-demo"]`)!.click(),
    () =>
      q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-duty-demo"]`)?.getAttribute("data-active") ===
      "true",
  );
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-duty-demo`),
  );
  q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-site-b"]`)!.click();
  await vi.waitFor(() =>
    expect(router.state.location.pathname).toBe(`/${ENVIRONMENT_ID}/thread-site-b`),
  );
  TIMINGS["switch session (conversation shown)"] = await timeTo(
    () => q(`[data-workdesk-row="${ENVIRONMENT_ID}:thread-duty-demo"]`)!.click(),
    () =>
      router.state.location.pathname === `/${ENVIRONMENT_ID}/thread-duty-demo` &&
      q('[data-workdesk-row][data-active="true"]')?.getAttribute("data-workdesk-row") ===
        `${ENVIRONMENT_ID}:thread-duty-demo`,
  );

  // ── The composer: + opens the file picker, $ lists the skills ───────────────────────────
  const fileClicks: string[] = [];
  const realClick = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
    if (this.type === "file") fileClicks.push("file");
    else realClick.call(this);
  };
  try {
    await userEvent.click(q("[data-composer-attach-btn]")!);
    expect(fileClicks).toEqual(["file"]);
  } finally {
    HTMLInputElement.prototype.click = realClick;
  }
  await userEvent.click(page.getByTestId("composer-editor").element());
  await userEvent.keyboard("$");
  await vi.waitFor(() => {
    const text = document.body.textContent ?? "";
    expect(text).toContain("pdf");
    expect(text).toContain("deploy");
  });
  await shot("fix-composer-dollar");
  await userEvent.keyboard("{Escape}{Backspace}");

  // ── Terminal open with the card: its buttons stay clear of the card ─────────────────────
  const terminalToggle = q('[data-panel-layout-controls] button[aria-label="切换终端抽屉"]');
  if (terminalToggle) {
    await userEvent.click(terminalToggle);
    await settle();
    await shot("fix-terminal-with-card");
    const card = q("[data-thread-details-card]")?.getBoundingClientRect();
    const drawerButtons = all("[data-thread-terminal-drawer] button");
    if (card) {
      for (const button of drawerButtons) {
        const box = button.getBoundingClientRect();
        if (box.width === 0) continue;
        const overlaps =
          box.left < card.right &&
          box.right > card.left &&
          box.top < card.bottom &&
          box.bottom > card.top;
        expect(overlaps, button.getAttribute("aria-label") ?? "").toBe(false);
      }
    }
    await userEvent.click(terminalToggle);
  }

  // ── Hover and press feedback on the buttons that had none ───────────────────────────────
  const newThread = q("[data-workdesk-new-thread]")!;
  const idle = getComputedStyle(newThread).backgroundColor;
  await userEvent.hover(newThread);
  await vi.waitFor(() => expect(getComputedStyle(newThread).backgroundColor).not.toBe(idle));

  console.log("TIMINGS", JSON.stringify(TIMINGS));
  for (const [name, ms] of Object.entries(TIMINGS)) {
    // Navigation is on screen within 100 ms; creating a Bot's thread waits on the server.
    // (Captures slow the page down, so the bar only holds on a run without them.)
    if (!SHOTS && !name.includes("creates") && !name.includes("conversation shown"))
      // 150 alone; the wider bar leaves room for a machine busy with other test files.
      expect(ms, name).toBeLessThan(200);
  }
  useOrgSnapshotOverride.setState({ snapshot: null });
  useWorkbenchMode.getState().setMode("custom");
  useWorkdeskStore.setState({ railView: "work", botThreads: {}, onlyUnfinished: false });
});

async function openProjectByTitle(title: string) {
  const header = [
    ...document.querySelectorAll<HTMLElement>("[data-workdesk-project] button[aria-expanded]"),
  ].find((button) => button.textContent?.includes(title))!;
  if (header.getAttribute("aria-expanded") !== "true") await userEvent.click(header);
}

/** The red, green, blue and alpha of a computed rgb()/rgba() or `color(srgb …)` colour. */
function channels(color: string): { readonly rgb: readonly number[]; readonly alpha: number } {
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(color);
  if (srgb) {
    return {
      rgb: [srgb[1]!, srgb[2]!, srgb[3]!].map((value) => Number(value) * 255),
      alpha: srgb[4] === undefined ? 1 : Number(srgb[4]),
    };
  }
  const parts = /^rgba?\(([^)]+)\)$/
    .exec(color)![1]!
    .split(/[ ,/]+/)
    .filter(Boolean)
    .map(Number);
  return { rgb: parts.slice(0, 3), alpha: parts[3] ?? 1 };
}

it("keeps the dark workbench readable: no white on hover, no opaque band behind docked work", async () => {
  using _locale = testUiLocale("zh-CN");
  await page.viewport(1440, 900);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.prepend(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const base = fixtures().find((thread) => thread.id === "thread-duty-demo")!;
  const last = base.items.findLast((item) => item.type === "assistant_message")!;
  // A waiting run that delegated work, so the status line and 委派 capsule dock above the composer.
  const waiting: FakeThread = {
    ...base,
    runs: [
      ...base.runs.slice(0, -1),
      { ...base.runs.at(-1)!, status: "waiting", completedAt: null },
    ],
    items: [
      ...base.items,
      ...Array.from({ length: 2 }, (_, index) => ({
        ...last,
        type: "file_search" as const,
        id: TurnItemId.make(`search-${index}`),
        ordinal: last.ordinal + index + 1,
        pattern: "*.tsx",
      })),
      {
        ...last,
        type: "subagent" as const,
        id: TurnItemId.make("delegate"),
        subagentId: NodeId.make("thread-duty-demo-child-1"),
        origin: "app_owned" as const,
        driver: ProviderDriverKind.make("codex"),
        providerInstanceId: base.runs.at(-1)!.providerInstanceId,
        childThreadId: ThreadId.make("thread-duty-demo-child-1"),
        ordinal: last.ordinal + 3,
        status: "running" as const,
        completedAt: null,
        startedAt: null,
        title: "implementation",
        prompt: "implementation",
        result: null,
      },
    ],
  };
  using _environment = installFakeEnvironment(
    [waiting, ...fixtures().filter((thread) => thread.id !== "thread-duty-demo"), chiefConsole()],
    {
      extraProjects: [
        { id: P_STAR, title: "星尘" },
        { id: P_MEDIA, title: "自媒体" },
        { id: P_SITE, title: "样例网站" },
      ],
      providers: [CLAUDE, CODEX],
      acceptCommands: true,
    },
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    language: "zh",
  });
  startI18n();
  await whenLocaleReady();
  useOrgSnapshotOverride.setState({ snapshot: dualSnapshot() });
  useWorkbenchMode.getState().setMode("orca");
  useOrcaBotStore.getState().setActivePanel(null);
  useWorkdeskStore.setState({
    railView: "work",
    teamBotId: null,
    botThreads: { "bot-chief": { environmentId: ENVIRONMENT_ID, threadId: "thread-chief" } },
    goalActive: false,
    onlyUnfinished: true,
    projectOpen: {},
  });
  using _appearance = {
    [Symbol.dispose]: () => {
      setAppearanceMode("light");
      document.documentElement.classList.remove("dark");
      applyThemePalette("stardust", "light");
      useOrgSnapshotOverride.setState({ snapshot: null });
      useWorkbenchMode.getState().setMode("custom");
    },
  };
  applyThemePalette("stardust", "dark");
  setAppearanceMode("dark");
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-duty-demo`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  const q = <T extends HTMLElement = HTMLElement>(selector: string) =>
    document.querySelector<T>(selector);
  await vi.waitFor(() => {
    expect(q("[data-workdesk-new-thread]")).not.toBeNull();
    expect(q("[data-thread-now-line]")).not.toBeNull();
  });

  await vi.waitFor(() => {
    expect(q('[data-workdesk-row][data-active="true"]')).not.toBeNull();
  });
  expect(document.documentElement.classList.contains("dark")).toBe(true);
  const background = (element: Element) => getComputedStyle(element).backgroundColor;

  // The selected row is a step above the sidebar, never a white block.
  const selected = channels(background(q('[data-workdesk-row-frame][data-active="true"]')!));
  expect(selected.rgb).toEqual([190, 184, 235]);
  expect(selected.alpha).toBeCloseTo(0.15);
  const sidebar = channels(background(q('[data-slot="sidebar-inner"]')!));
  const blended = selected.rgb.map(
    (c, i) => c * selected.alpha + sidebar.rgb[i]! * (1 - selected.alpha),
  );
  expect(Math.max(...blended)).toBeLessThan(110);
  // Hovering any button on the sidebar glass lifts it a step; it never turns white.
  for (const selector of [
    "[data-workdesk-new-thread]",
    "[data-workdesk-chief]",
    '[data-workdesk-row]:not([data-active="true"])',
  ]) {
    await userEvent.hover(q(selector)!);
    await vi.waitFor(() => {
      const hovered = channels(background(q(selector)!));
      expect(hovered.alpha < 0.5 || Math.max(...hovered.rgb) < 110, selector).toBe(true);
    });
  }
  expect(channels(background(q("[data-workdesk-assistants]")!)).alpha).toBeLessThan(0.5);
  // The status line and the 委派 capsule sit straight on the conversation: nothing opaque behind.
  const line = q("[data-thread-now-line]")!;
  const dock = line.parentElement!;
  expect(dock.contains(q("[data-plan-capsule]"))).toBe(true);
  expect(channels(background(dock)).alpha).toBe(0);
  expect(document.querySelector("[data-composer-dock-backdrop]")).toBeNull();
});

/** The chief's conversation as a chat (B10): messages, then 拍板 cards, all in one stream. */
function chiefChatThread(shape: "empty" | "chat"): FakeThread {
  if (shape === "empty")
    return { ...work("thread-chief", "星尘总管家", P_STAR, 1, {}, undefined, 0) };
  const base = work("thread-chief", "星尘总管家", P_STAR, 1, {}, undefined, 3);
  const texts = [
    "把 示例应用新版改完并打包",
    "收到。这件事归到「示例应用」项目，我拆成三步，预计半天：\n\n1. Claude 81 号改新版界面\n2. Codex 打包并自测\n3. 我验收，没问题再交给你",
    "另外，额度读取修复做完了。Codex 改好并自测通过，4 个额度胶囊现在和后台数字一致。",
  ];
  // The third run has no message from the user: 星宝 reports on its own, straight after its reply.
  const keep: Record<string, string> = {
    "thread-chief-user-0": texts[0]!,
    "thread-chief-assistant-0": texts[1]!,
    "thread-chief-assistant-2": texts[2]!,
  };
  const items = base.items
    .filter((item) => item.id in keep)
    .map((item) => ({ ...item, text: keep[item.id]! }));
  return { ...base, items };
}

async function withChief(
  chief: FakeThread,
  theme: "light" | "dark",
  body: (helpers: {
    readonly q: <T extends Element = HTMLElement>(selector: string) => (T & HTMLElement) | null;
    readonly all: (selector: string) => HTMLElement[];
    readonly retheme: (next: "light" | "dark") => void;
    readonly router: ReturnType<typeof getRouter>;
  }) => Promise<void>,
  extraThreads: readonly FakeThread[] = [],
  providers: readonly unknown[] = [CLAUDE, CODEX],
  // The next sidebar test reuses this environment ID and its first loaded shell snapshot.
  useSidebarFixtures = false,
) {
  // These cases reuse the same fake environment and chief thread, never the same draft.
  clearComposerDraftsEnvironment(ENVIRONMENT_ID);
  using _locale = testUiLocale("zh-CN");
  await page.viewport(1440, 900);
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.prepend(style);
  using _style = { [Symbol.dispose]: () => style.remove() };
  const threads = useSidebarFixtures ? claudeFixtures() : fixtures();
  using _environment = installFakeEnvironment([...threads, chief, ...extraThreads], {
    extraProjects: [
      { id: P_STAR, title: "星尘" },
      { id: P_MEDIA, title: "自媒体" },
      ...(useSidebarFixtures ? [{ id: ProjectId.make("scratch"), title: "No project" }] : []),
      { id: P_SITE, title: "样例网站" },
    ],
    providers,
    ...(useSidebarFixtures ? { serverSettings: { favorites: SAVED_FAVORITES } } : {}),
    acceptCommands: true,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    language: "zh",
  });
  startI18n();
  await whenLocaleReady();
  useOrgSnapshotOverride.setState({ snapshot: dualSnapshot() });
  useWorkbenchMode.getState().setMode("orca");
  useOrcaBotStore.getState().setActivePanel(null);
  useWorkdeskStore.setState({
    railView: "work",
    teamBotId: null,
    botThreads: { "bot-chief": { environmentId: ENVIRONMENT_ID, threadId: "thread-chief" } },
    goalActive: false,
    answeredSignalIds: [],
    deferredUntil: {},
    chiefJudgmentTarget: null,
    onlyUnfinished: true,
    projectOpen: {},
  });
  const retheme = (next: "light" | "dark") => {
    applyThemePalette("stardust", next);
    setAppearanceMode(next);
    document.documentElement.classList.toggle("dark", next === "dark");
  };
  using _appearance = {
    [Symbol.dispose]: () => {
      setAppearanceMode("light");
      document.documentElement.classList.remove("dark");
      applyThemePalette("stardust", "light");
      useOrgSnapshotOverride.setState({ snapshot: null });
      useWorkbenchMode.getState().setMode("custom");
    },
  };
  retheme(theme);
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/thread-chief`] }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false });
  await body({
    q: (selector) => document.querySelector(selector),
    all: (selector) => [...document.querySelectorAll<HTMLElement>(selector)],
    retheme,
    router,
  });
}

it("opens the chief's empty conversation as a chat: the intro is its first message, examples fill the composer", async () => {
  await withChief(chiefChatThread("empty"), "light", async ({ q, all, retheme }) => {
    await vi.waitFor(() => expect(q('[data-workdesk-chief-intro="timeline"]')).not.toBeNull());
    // No banner and no hero over the composer: the intro is a row of the conversation.
    expect(q('[data-workdesk-chief-intro="hero"]')).toBeNull();
    expect(q("[data-chat-composer-overlay]")?.hasAttribute("data-stardust-newchat")).toBe(false);
    const intro = q('[data-workdesk-chief-intro="timeline"]')!;
    expect(intro.textContent).toContain("我是星尘总管家");
    expect(intro.querySelectorAll("[data-chief-chat-avatar]")).toHaveLength(1);
    expect(parseFloat(getComputedStyle(intro.querySelector(".chat-markdown")!).fontSize)).toBe(14);
    // The goals to try wait until there is nothing to decide.
    await vi.waitFor(() => expect(q("[data-workdesk-judgment-card]")).not.toBeNull());
    expect(q("[data-workdesk-chief-examples]")).toBeNull();
    for (let guard = 0; guard < 12 && q("[data-workdesk-judgment-card]"); guard += 1) {
      const id = q("[data-workdesk-judgment-card]")!.getAttribute("data-workdesk-judgment-card");
      await userEvent.click(q("[data-workdesk-skip]")!);
      await vi.waitFor(() =>
        expect(
          q("[data-workdesk-judgment-card]")?.getAttribute("data-workdesk-judgment-card"),
        ).not.toBe(id),
      );
    }
    await vi.waitFor(() => expect(all("[data-workdesk-chief-examples] button")).toHaveLength(3));
    const examples = all("[data-workdesk-chief-examples] button");
    await shot("chief-chat-empty-light");
    retheme("dark");
    await shot("chief-chat-empty-dark");
    retheme("light");

    // Clicking an example only puts it in the composer; nothing is sent.
    const before = dispatchedCommands().length;
    await userEvent.click(examples[1]!);
    await vi.waitFor(() =>
      expect(q('[data-testid="composer-editor"]')?.textContent).toContain("给这个周末想三种就近、少花钱的安排"),
    );
    await userEvent.click(examples[2]!);
    await vi.waitFor(() => {
      const editor = q('[data-testid="composer-editor"]');
      expect(editor?.textContent).toMatch(/我的想法：$/);
      expect(document.activeElement).toBe(editor);
      expect(window.getSelection()?.focusNode?.textContent?.endsWith("我的想法：")).toBe(true);
    });
    await userEvent.keyboard("XYZ");
    await vi.waitFor(() => expect(q('[data-testid="composer-editor"]')?.textContent).toMatch(/我的想法：XYZ$/));
    expect(dispatchedCommands().length).toBe(before);
    expect(document.body.textContent).not.toMatch(/T3/);
    // Leave the composer empty for the next test.
    await userEvent.click(q('[data-testid="composer-editor"]')!);
    await userEvent.keyboard("{Control>}a{/Control}{Meta>}a{/Meta}{Backspace}");
    await vi.waitFor(() => expect(q('[data-testid="composer-editor"]')?.textContent).toBe(""));
  });
});

it("shows the chief's conversation as chat rows and its 拍板 card as a neutral message", async () => {
  await withChief(chiefChatThread("chat"), "light", async ({ q, all, retheme }) => {
    await vi.waitFor(() => {
      expect(all('[data-timeline-row-kind="message"]').length).toBeGreaterThanOrEqual(3);
      expect(q("[data-workdesk-judgment-card]")).not.toBeNull();
    });
    // 星宝's rows sit left with one avatar for the intro run; the user's message has none.
    const star = all('[data-chief-chat-row="star"]').filter(
      (row) => !row.closest("[data-workdesk-chief-judgments]"),
    );
    expect(star.length).toBeGreaterThanOrEqual(3);
    const userRow = q('[data-message-role="user"]')!;
    expect(userRow.querySelector("[data-chief-chat-avatar]")).toBeNull();
    expect(userRow.closest("[data-chief-chat-row]")).toBeNull();
    // The reply to the user starts a new run; the line right after it does not carry an avatar.
    const assistants = all('[data-message-role="assistant"]');
    expect(
      assistants[0]!.closest("[data-chief-chat-row]")!.querySelector("[data-chief-chat-avatar]"),
    ).not.toBeNull();
    expect(
      assistants[1]!.closest("[data-chief-chat-row]")!.querySelector("[data-chief-chat-avatar]"),
    ).toBeNull();
    // One thing, one card: no receipt row repeats a task a card is asking about.
    const asked = new Set(
      useOrgSnapshotOverride
        .getState()
        .snapshot!.decisions.filter((d) => d.status === "open")
        .map((d) => d.workItemId),
    );
    for (const row of all("[data-chief-receipts] [data-bot-task]")) {
      expect(asked.has(row.getAttribute("data-bot-task"))).toBe(false);
    }
    // The card is a message in the stream, with a neutral confirm button.
    const card = q("[data-workdesk-judgment-card]")!;
    expect(card.closest("[data-chief-chat-row]")).not.toBeNull();
    const section = card.querySelector<HTMLElement>("[data-workdesk-decision-sheet], section")!;
    expect(getComputedStyle(section).borderTopWidth).toBe("1px");
    const confirm = q<HTMLButtonElement>("[data-workdesk-choose]")!;
    expect(getComputedStyle(confirm).backgroundColor).toBe(getComputedStyle(document.body).color);
    // Body text is 14px: 星宝's reply and the user's bubble.
    const fontOf = (element: Element | null | undefined) =>
      parseFloat(getComputedStyle(element!).fontSize);
    expect(fontOf(assistants[0]!.querySelector("p"))).toBe(14);
    expect(fontOf(userRow.querySelector("[data-user-message-bubble] .chat-markdown"))).toBe(14);
    expect(document.body.textContent).not.toMatch(/T3/);
    await shot("chief-chat-card-light");
    retheme("dark");
    await shot("chief-chat-card-dark");

    // Without the card it is the plain conversation.
    for (let guard = 0; guard < 12 && q("[data-workdesk-judgment-card]"); guard += 1) {
      const id = q("[data-workdesk-judgment-card]")!.getAttribute("data-workdesk-judgment-card");
      await userEvent.click(q("[data-workdesk-skip]")!);
      await vi.waitFor(() =>
        expect(
          q("[data-workdesk-judgment-card]")?.getAttribute("data-workdesk-judgment-card"),
        ).not.toBe(id),
      );
    }
    await vi.waitFor(() => expect(q("[data-workdesk-judgment-card]")).toBeNull());
    await shot("chief-chat-dialog-dark");
    retheme("light");
    await shot("chief-chat-dialog-light");
  });
});

it("leaves ordinary conversations as they were", async () => {
  await withChief(chiefChatThread("chat"), "light", async ({ q, retheme, router }) => {
    await vi.waitFor(() => expect(q('[data-workdesk-chief-intro="timeline"]')).not.toBeNull());
    await router.navigate({ to: `/${ENVIRONMENT_ID}/thread-duty-demo` as never });
    await vi.waitFor(() => expect(q("[data-chief-chat-row]")).toBeNull());
    await vi.waitFor(() => expect(q('[data-timeline-row-kind="message"]')).not.toBeNull());
    expect(q("[data-chief-chat-row]")).toBeNull();
    expect(q("[data-chief-chat-avatar]")).toBeNull();
    await shot("normal-thread-light");
    retheme("dark");
    await shot("normal-thread-dark");
  });
});

it("moves a working row and its assistant only when a new step really arrives", async () => {
  const run = work("beat-run", "节拍会话", P_STAR, 1, { status: "running" });
  await withChief(
    chiefChatThread("chat"),
    "light",
    async ({ q }) => {
      const row = () => q('[data-workdesk-row$=":beat-run"]')!;
      await vi.waitFor(() => expect(q("[data-workdesk-bot-header]")).not.toBeNull());
      await emitThreadShell(run);
      await vi.waitFor(() => expect(row()?.dataset.busy).toBe("true"));
      await vi.waitFor(() =>
        expect(row().style.getPropertyValue("--visible-animation-state")).toBe("running"),
      );
      const played: Element[] = [];
      const animate = Element.prototype.animate;
      using _spy = vi.spyOn(Element.prototype, "animate").mockImplementation(function (
        this: Element,
        ...args
      ) {
        if (this.closest('[data-workdesk-row$=":beat-run"]')) played.push(this);
        return animate.apply(this, args);
      });
      // The same content again is not progress, however new its timestamp.
      await emitThreadShell({ ...run, at: minutesAgo(0) });
      await emitThreadShell({ ...run, title: "节拍会话二" });
      await vi.waitFor(() => expect(row().textContent).toContain("节拍会话二"));
      expect(played).toHaveLength(0);
      await emitThreadShell({ ...run, items: [...run.items, run.items[0]!] });
      await vi.waitFor(() => expect(played).toHaveLength(8));
      await emitThreadShell({ ...run, status: "completed", items: [...run.items, run.items[0]!] });
      await vi.waitFor(() =>
        expect(q('[data-workdesk-row$=":beat-run"] [data-workdesk-dots]')).toBeNull(),
      );
      expect(
        document
          .getAnimations()
          .filter((animation) => played.includes((animation.effect as KeyframeEffect).target!)),
      ).toHaveLength(0);
    },
    [run],
    [CLAUDE, CODEX],
    true,
  );
});

it("keeps a conversation that only waits for handed-out work busy, and moves it with that work", async () => {
  // Finished its own reply a moment ago; the subtask it started is still at it.
  const boss = work("boss-run", "派活会话", P_STAR, 1);
  const sub = work("boss-sub", "子任务干活", P_STAR, 1, {
    providerSubagentOf: ThreadId.make("boss-run"),
    status: "running",
  });
  await withChief(
    chiefChatThread("chat"),
    "light",
    async ({ q }) => {
      const row = () => q('[data-workdesk-row$=":boss-run"]')!;
      await vi.waitFor(() => expect(q("[data-workdesk-bot-header]")).not.toBeNull());
      useOrgSnapshotOverride.setState({
        snapshot: { ...dualSnapshot(), decisions: [], workItems: [] },
      });
      await emitThreadShell(boss);
      await emitThreadShell(sub);
      await vi.waitFor(() => expect(row()?.dataset.busy).toBe("true"));
      expect(row().textContent).toContain("进行中");
      expect(row().textContent).not.toContain("刚完成");
      await vi.waitFor(() =>
        expect(row().style.getPropertyValue("--visible-animation-state")).toBe("running"),
      );
      expect(row().getAnimations({ subtree: true })).toHaveLength(0);
      await emitShellProgress(sub.id);
      await vi.waitFor(() => expect(row().getAnimations({ subtree: true })).toHaveLength(8), {
        timeout: 5_000,
      });
      await emitThreadShell({ ...sub, status: "completed" });
      // Its own reply was done long before: with the subtask over, it is not working any more.
      await vi.waitFor(() => expect(row()?.dataset.busy).toBeUndefined());
      expect(row()?.textContent ?? "").not.toContain("进行中");
    },
    [boss, sub],
    [CLAUDE, CODEX],
    true,
  );
});

it("shows 进行中 / 等你 and restores the underlying session after opening tools beside the inspector", async () => {
  await withChief(chiefChatThread("chat"), "light", async ({ q, all, router }) => {
    await vi.waitFor(() => expect(q('[data-inbox-fold="running"]')).not.toBeNull());
    expect(q('[data-inbox-fold="running"]')?.getAttribute("aria-expanded")).toBe("true");
    await vi.waitFor(() => expect(q('[data-workdesk-row-status="running"]')).not.toBeNull());
    const statuses = all("[data-workdesk-row-status]").map((node) =>
      node.getAttribute("data-workdesk-row-status"),
    );
    expect(statuses).toContain("running");
    expect(statuses).toContain("confirm");
    // Nine dots rest in a fixed leading slot. The accessible label remains unchanged.
    const running = q('[data-workdesk-row-status="running"]')!;
    expect(running.textContent).toBe("进行中");
    expect(getComputedStyle(running).fontSize).toBe("11px");
    expect(getComputedStyle(running).fontWeight).toBe("600");
    expect(getComputedStyle(running).color).not.toBe(
      getComputedStyle(q('[data-workdesk-project-meta]')!).color,
    );
    const row = running.closest<HTMLElement>("[data-workdesk-row]")!;
    const dots = row.querySelector<HTMLElement>("[data-workdesk-dots]")!;
    const bounds = dots.getBoundingClientRect();
    expect(bounds.width).toBe(15);
    expect(bounds.left + bounds.width / 2 - row.getBoundingClientRect().left).toBeCloseTo(17, 0);
    expect([...dots.children].map((dot) => getComputedStyle(dot).opacity)).toEqual([
      "1",
      "1",
      "1",
      "0.6",
      "0.2",
      "0.2",
      "0.2",
      "0.2",
      "0.2",
    ]);
    // Resting means resting: nothing animates and no layer is held.
    expect(row.getAnimations({ subtree: true })).toHaveLength(0);
    expect(getComputedStyle(dots).willChange).toBe("auto");
    expect(
      running.closest("[data-workdesk-row]")?.querySelector("[data-workdesk-project-meta]"),
    ).toBeNull();
    const tag = q('[data-workdesk-row-status="confirm"]')!;
    expect(tag.textContent).toBe("待确认");
    expect(getComputedStyle(tag).borderTopLeftRadius).toBe("9px");
    expect(getComputedStyle(tag).borderTopStyle).toBe("solid");

    const capsule = () => q("[data-quota-topbar]")!.getBoundingClientRect();
    const card = () => q("[data-thread-details-card]")!.getBoundingClientRect();
    const panel = q('[data-thread-details-panel="inline"]')!;
    await Promise.all(panel.getAnimations().map((animation) => animation.finished));
    const capsuleBefore = capsule();
    const cardBefore = card();
    await userEvent.click(q('[data-workdesk-tool="skills"]')!);
    await vi.waitFor(() =>
      expect(q('[data-workdesk-page="skills"] [data-workdesk-skill]')).not.toBeNull(),
    );
    const overlay = q("[data-orca-command-overlay]")!;
    const gap = parseFloat(getComputedStyle(overlay).getPropertyValue("--workdesk-pad"));
    const checkEdges = () => {
      const rect = overlay.getBoundingClientRect();
      expect(rect.top).toBe(gap);
      expect(rect.bottom).toBe(window.innerHeight - gap);
      expect(rect.right).toBe(card().left - gap);
      expect(getComputedStyle(overlay).borderRadius).toBe("16px");
    };
    checkEdges();
    const initial = panel.style.cssText;
    panel.style.setProperty("width", panel.offsetWidth + 64 + "px", "important");
    expect(card().left).toBeLessThan(cardBefore.left);
    checkEdges();
    panel.style.cssText = initial;
    panel.setAttribute("aria-hidden", "true");
    panel.style.display = "none";
    // The overlay's toolbar reservation should not invalidate the whole chat on route changes.
    const clearance = "--workdesk-header-clearance";
    expect(getComputedStyle(document.documentElement).getPropertyValue(clearance)).toBe("");
    expect(getComputedStyle(overlay).getPropertyValue(clearance)).not.toBe("");
    expect(overlay.getBoundingClientRect().right).toBe(window.innerWidth - gap);
    const back = q("[data-workdesk-page-back]")!.getBoundingClientRect();
    expect(back.right).toBeLessThan(capsule().left);
    expect(q("[data-workdesk-page-back]")!.contains(
      document.elementFromPoint(back.x + back.width / 2, back.y + back.height / 2),
    )).toBe(true);
    panel.removeAttribute("aria-hidden");
    panel.style.cssText = initial;
    await vi.waitFor(() => expect(card().left).toBe(cardBefore.left));
    checkEdges();
    expect(capsule().left).toBe(capsuleBefore.left);
    expect(card().left).toBe(cardBefore.left);
    const cardHit = document.elementFromPoint(card().left + 40, card().top + 20);
    expect(cardHit && overlay.contains(cardHit)).toBe(false);
    expect(getComputedStyle(q("[data-skills-grid]")!).gridTemplateColumns.split(" ")).toHaveLength(
      2,
    );
    const starButton = q('[data-workdesk-skill-item="deploy"] [data-skill-star]')!;
    const beforeStar = starButton.getAttribute("aria-pressed");
    await userEvent.click(starButton);
    expect(starButton.getAttribute("aria-pressed")).not.toBe(beforeStar);
    await userEvent.click(starButton);
    expect(starButton.getAttribute("aria-pressed")).toBe(beforeStar);
    expect(q('[data-workdesk-skill-item="deploy"] [data-skill-insert]')).not.toBeNull();
    expect(q("[data-workdesk-skills-sources]")).toBeNull();

    // A row opens to its rules, with the invocation name.
    await userEvent.click(q('[data-workdesk-skill="deploy"]')!);
    await vi.waitFor(() => expect(q('[data-workdesk-skill-detail="deploy"]')).not.toBeNull());
    expect(q('[data-workdesk-skill-detail="deploy"]')!.textContent).toContain("$deploy");

    // Search: the focus ring, a match in the description, the keys.
    const search = q<HTMLInputElement>("[data-workdesk-skills-search]")!;
    await userEvent.click(search);
    const box = q("[data-workdesk-skills-searchbox]")!;
    expect(getComputedStyle(box).backdropFilter).toContain("blur(30px)");
    await vi.waitFor(() => expect(getComputedStyle(box).boxShadow).toContain("4px"));
    // No patch of its own inside the capsule.
    expect(getComputedStyle(search).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(search).boxShadow).toBe("none");
    await userEvent.fill(search, "发版");
    await vi.waitFor(() =>
      expect(
        all("[data-workdesk-skill]").map((row) => row.getAttribute("data-workdesk-skill")),
      ).toEqual(["deploy"]),
    );
    expect(q("mark[data-workdesk-skills-mark]")?.textContent).toBe("发版");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(q('[data-workdesk-skill-detail="deploy"]')).not.toBeNull());
    await userEvent.fill(search, "没有这个技能");
    await vi.waitFor(() => expect(q("[data-workdesk-skills-empty]")).not.toBeNull());
    expect(q("[data-workdesk-skills-tablist]")).not.toBeNull();
    expect(q("[data-workdesk-skills-suggest]")).not.toBeNull();
    // Esc clears the text first and keeps the page.
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(search.value).toBe(""));
    expect(q("[data-orca-command-overlay]")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(q("[data-orca-command-overlay]")).toBeNull());

    // A sub-task's title bar leaves at least 12px before the account, with just 「在做」 and the rest on hover.
    await router.navigate({ to: `/${ENVIRONMENT_ID}/thread-duty-demo-child-1` as never });
    await vi.waitFor(() => expect(q("[data-workdesk-state-line]")).not.toBeNull());
    const state = q("[data-workdesk-state-line]")!;
    expect(state.textContent?.trim()).toBe("在做");
    expect(state.getBoundingClientRect().right).toBeLessThanOrEqual(capsule().left - 12 + 0.5);
    expect(
      q("[data-liquid-chat-header]")!.getBoundingClientRect().right -
        Number.parseFloat(getComputedStyle(q("[data-liquid-chat-header]")!).paddingRight),
    ).toBeLessThanOrEqual(capsule().left - 12);
  });
});

it("keeps the quota and the side-thread tabs and controls clickable at 1280, 1440 and 1728", async () => {
  const chief = chiefChatThread("chat");
  const subagents = [
    "界面检查",
    "验证输入框和工具栏",
    "回归检查侧栏状态",
    "核对菜单与标题栏",
    "汇总测试结果",
  ].map((title, index) => ({
    ...threadWithHistory(`quota-layout-child-${index}`, 1),
    title,
    providerSubagentOf: chief.id,
    olderSettled: true as const,
  }));
  const host = scopeThreadRef(ENVIRONMENT_ID, chief.id);
  const validationDir = import.meta.env.VITE_WORKDESK_VALIDATION_DIR;
  const grok = { ...CODEX, instanceId: "grok", driver: "grok", displayName: "Grok" };
  const providers = [CLAUDE, grok, CLAUDE_2];
  const accounts = quotaAccounts(
    new Map([
      [
        ENVIRONMENT_ID,
        {
          entry: { target: { label: "Sample workspace" } },
          connection: { phase: "connected" },
          serverConfig: { providers: providers as unknown as ServerProvider[] },
        },
      ],
    ]),
  );
  const previousPreferences = localStorage.getItem(QUOTA_PREFERENCES_KEY);
  using _preferences = {
    [Symbol.dispose]: () => {
      if (previousPreferences === null) localStorage.removeItem(QUOTA_PREFERENCES_KEY);
      else localStorage.setItem(QUOTA_PREFERENCES_KEY, previousPreferences);
    },
  };
  localStorage.setItem(
    QUOTA_PREFERENCES_KEY,
    JSON.stringify({
      ...DEFAULT_QUOTA_PREFERENCES,
      pins: accounts.filter((account) => account.driver !== "grok").map((account) => account.id),
      pinsEdited: true,
      sortByRemaining: false,
    }),
  );

  await withChief(
    chief,
    "light",
    async ({ q }) => {
      const expectHit = (target: HTMLElement) => {
        const box = target.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        expect(hit && target.contains(hit), target.outerHTML.slice(0, 180)).toBe(true);
      };

      const quotaIds = (slot: string) =>
        [...document.querySelectorAll(`[data-workdesk-quota-slot="${slot}"] [data-quota-id]`)].map(
          (chip) => chip.getAttribute("data-quota-id"),
        );
      const accountIds = await vi.waitFor(() => {
        const ids = quotaIds("floating");
        expect(ids.length).toBeGreaterThan(0);
        return ids;
      });
      const rail = q('[data-workdesk-tool="team"] svg')!;
      expect(rail.getAttribute("data-stardust-icon")).toBe("team-robot");
      expect(getComputedStyle(rail).strokeWidth).toBe("1.75px");
      expect(q('[data-workdesk-tool="automations"] svg.lucide-refresh-cw')).not.toBeNull();
      const newThread = q("[data-workdesk-new-thread] svg")!;
      expect(newThread.getAttribute("data-stardust-icon")).toBe("pencil-edit-02");
      expect(getComputedStyle(newThread).strokeWidth).toBe("2px");
      expect(q('[data-inbox-fold="running"]')?.getAttribute("aria-expanded")).toBe("true");
      expect(q("[data-workdesk-row][data-busy] [data-workdesk-dots]")).not.toBeNull();
      expect(accountIds).toHaveLength(2);

      if (validationDir) {
        await page.viewport(1440, 1000);
        await page.screenshot({
          path: `${validationDir}/icons-sidebar.png`,
          animations: "disabled",
          element: q("[data-workdesk-sidebar]")!,
        } as never);
        await page.screenshot({
          path: `${validationDir}/icons-composer.png`,
          animations: "disabled",
          element: q("[data-chat-composer-form]")!,
        } as never);
      }

      try {
        const panel = useRightPanelStore.getState();
        for (const child of subagents) panel.openThread(host, child.id);
        panel.openThread(host, subagents[0]!.id);
        for (const width of [1280, 1440, 1728]) {
          await page.viewport(width, 1000);
          const tabbar = await vi.waitFor(() => {
            const bar = q("[data-right-panel-tabbar]");
            expect(bar?.querySelector('[data-right-panel-scroll="right"]:enabled')).toBeTruthy();
            expect(bar).not.toBeNull();
            return bar!;
          });
          const capsule = q('[data-workdesk-quota-slot="header"] [data-quota-topbar]')!;
          const capsuleBox = capsule.getBoundingClientRect();
          expect(quotaIds("header")).toEqual(accountIds);
          expect(capsuleBox.right).toBeLessThanOrEqual(tabbar.getBoundingClientRect().left);
          expect(getComputedStyle(capsule).getPropertyValue("-webkit-app-region")).toBe("no-drag");
          expect(q("[data-side-chat-pane]")).not.toBeNull();
          // Wait for the panel transition before checking the actual click target.
          await vi.waitFor(() => expectHit(capsule.querySelector<HTMLElement>("[data-quota-id]")!));
          expectHit(
            tabbar.querySelector<HTMLElement>('[data-active-tab="true"] button:last-child')!,
          );
          // Wait for the sliding tab strip to settle after a resize before hit-testing.
          await vi.waitFor(() =>
            expectHit(tabbar.querySelector<HTMLElement>('[data-right-panel-scroll="right"]')!),
          );
          expectHit(q("[data-right-panel-maximize]")!);
          expect(q("[data-right-panel-maximize] svg")?.getAttribute("data-stardust-icon")).toBe(
            "arrow-expand-01",
          );
          expectHit(q("[data-right-panel-toggle]")!);

          if (validationDir && width === 1440) {
            await page.screenshot({
              path: `${validationDir}/side-pane-open-1440.png`,
              animations: "disabled",
            });
          }
          await userEvent.click(q("[data-right-panel-maximize]")!);
          await vi.waitFor(() =>
            expect(q("[data-chat-column]")?.getAttribute("data-chat-column-maximized-away")).toBe(
              "true",
            ),
          );
          expectHit(q('[data-workdesk-quota-slot="maximized"] [data-quota-id]')!);
          await userEvent.click(q("[data-right-panel-maximize]")!);
          await vi.waitFor(() =>
            expect(q("[data-chat-column]")?.getAttribute("data-chat-column-maximized-away")).toBe(
              "false",
            ),
          );
        }
        await userEvent.click(q('[data-right-panel-scroll="right"]')!);
        await vi.waitFor(() =>
          expect(q('[data-right-panel-scroll="left"]')?.hasAttribute("disabled")).toBe(false),
        );
      } finally {
        useRightPanelStore.getState().close(host);
      }
      await vi.waitFor(() => expect(q('[data-workdesk-quota-slot="floating"]')).not.toBeNull());
    },
    subagents,
    providers,
  );
});

it("searches the chief ledger and returns to the conversation", async () => {
  await withChief(chiefChatThread("empty"), "light", async ({ q, all }) => {
    const snapshot = sampleOrgSnapshot();
    const item = {
      ...snapshot.workItems[0]!,
      id: "prior",
      title: "首页文案",
      goal: "样例网站文案",
      projectId: P_SITE,
      parentItemId: null,
      dutyId: null,
      threadId: "accepted",
      status: "done" as const,
      botId: "bot-media",
      reviewerBotId: "bot-radar",
      resultSummary: "保持简洁，保留引导按钮",
      evidence: "layout-721",
      reviewEvidence: "checked",
    };
    useOrgSnapshotOverride.setState({
      snapshot: {
        ...snapshot,
        bots: snapshot.bots.map((b) => ({ ...b, projectIds: [] })),
        decisions: [],
        workItems: [
          item,
          {
            ...item,
            id: "next",
            evidence: "",
            reviewEvidence: "",
            acceptance: "核对页面与构建结果",
            title: "首页构建检查",
            goal: "首页构建检查",
            botId: "bot-release",
            threadId: "queued",
            awaitingPredecessor: true,
            status: "queued",
            resultSummary: null,
            dependsOn: { itemId: item.id, expectedThreadId: item.threadId },
          },
        ],
      },
    });
    await vi.waitFor(() => expect(q("[data-workdesk-chief-intro]")).not.toBeNull());
    useOrcaBotStore.getState().setActivePanel({ kind: "chief", botId: "bot-chief", all: true });
    await vi.waitFor(() => expect(q("[data-chief-search]")).not.toBeNull());
    expect(all("[data-chief-item]")).toHaveLength(2);
    await userEvent.fill(q("[data-chief-search]")!, "layout-721");
    expect(all("[data-chief-item]")).toHaveLength(1);
    await userEvent.clear(q("[data-chief-search]")!);
    await shot("integrated-search");
    await userEvent.click(q('[data-chief-item="next"]')!);
    await vi.waitFor(() => expect(q("[data-task-state=prior]")).not.toBeNull());
    expect(q("[data-task-chat]")).toBeNull();
    await userEvent.click(q("[data-task-state=prior] button")!);
    await vi.waitFor(() => expect(q("[data-chief-toolbar]")?.textContent).toContain("首页文案"));
    expect(q("[data-task-state]")).toBeNull();
    await userEvent.click(q("[data-chief-toolbar] button:has(.lucide-chevron-left)")!);
    await vi.waitFor(() => expect(q("[data-chief-search]")).not.toBeNull());
    expect(q("[data-chief-goal]")).toBeNull();
    await userEvent.click(q("[data-chief-assign]")!);
    await vi.waitFor(() => expect(q("[data-chief-search]")).toBeNull());
    expect(q("[data-chief-plan]")).toBeNull();
  });
});

it("keeps the assistant desk on screen between clicks and scopes notes to each decision", async () => {
  await withChief(chiefChatThread("empty"), "light", async ({ q }) => {
    const base = dualSnapshot();
    const choice = {
      ...base.decisions[0]!,
      id: "desk-choice",
      botId: "bot-release",
      workItemId: null,
      threadId: "thread-chief",
      status: "open" as const,
      question: "确认安排？",
      options: [
        { id: "later", label: "以后再说", impact: null },
        { id: "today", label: "今天", impact: "当天完成" },
      ],
      recommendedOptionId: "today",
    };
    const review = {
      ...choice,
      id: "org-accept:desk-return",
      botId: "bot-media",
      recommendedOptionId: null,
      options: [{ id: "return", label: "退回修改", impact: null }],
    };
    useOrgSnapshotOverride.setState({
      snapshot: { ...base, workItems: [], decisions: [choice, review] },
    });
    const answers: unknown[] = [];
    using _answer = answerRpc(ORG_WS_METHODS.answerDecision, (input: never) => {
      answers.push(input);
      if (answers.length === 2) return Effect.fail({ _tag: "Unavailable" as const });
      return Effect.succeed({ ok: true as const });
    });
    const owner = () => q("[data-chief-owner]")?.dataset.chiefOwner;
    const row = (id: string) => q('[data-workdesk-assistant="' + id + '"]')!;
    await vi.waitFor(() => expect(row("bot-chief")).toBeTruthy());
    row("bot-chief").click();
    await vi.waitFor(() => expect(q("[data-workdesk-open-tasks]")).not.toBeNull());
    expect(owner()).toBeUndefined();
    await userEvent.click(q("[data-workdesk-open-tasks]")!);
    await vi.waitFor(() => expect(owner()).toBe("bot-chief"));
    const panels: Array<string | undefined> = [];
    using _watch = {
      [Symbol.dispose]: useOrcaBotStore.subscribe((s, prev) => {
        if (s.activePanel !== prev.activePanel) panels.push(s.activePanel?.kind);
      }),
    };
    const switchTo = async (id: string) => {
      row(id).click();
      await vi.waitFor(() => expect(owner()).toBe(id));
      expect(panels).not.toContain(undefined);
      expect(row(id).getAttribute("aria-current")).toBe("page");
    };
    await switchTo("bot-release");
    await switchTo("bot-media");
    const button = (label: string) =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          "[data-chief-owner] [data-chief-decision] button",
        ),
      ).find((b) => b.textContent === label);
    expect(button("验收通过")).toBeUndefined();
    await userEvent.click(button("退回修改")!);
    expect(button("提交修改意见")?.disabled).toBe(true);
    const note = () => q<HTMLTextAreaElement>("[data-chief-owner] [data-chief-decision] textarea");
    await userEvent.fill(note()!, "补齐测试结果");
    await switchTo("bot-release");
    expect(note()).toBeNull();
    // One press on an answer sends it; there is no separate confirm step.
    expect(answers).toHaveLength(0);
    await userEvent.click(q('[data-chief-owner] [data-workdesk-option="later"]')!);
    await vi.waitFor(() =>
      expect(answers).toEqual([{ decisionId: choice.id, optionId: "later", text: null }]),
    );
    row("bot-radar").click();
    row("bot-chief").click();
    await switchTo("bot-media");
    expect(note()?.value).toBe("补齐测试结果");
    await userEvent.click(button("提交修改意见")!);
    await vi.waitFor(() =>
      expect(answers[1]).toEqual({
        decisionId: review.id,
        optionId: "return",
        text: "补齐测试结果",
      }),
    );
    await vi.waitFor(() => expect(button("提交修改意见")?.disabled).toBe(false));
    expect(note()?.value).toBe("补齐测试结果");
    await userEvent.click(button("提交修改意见")!);
    await vi.waitFor(() => expect(answers[2]).toEqual(answers[1]));
  });
});

it("keeps a deferred decision across restarts, expires it, and never carries a thread approval forward", async () => {
  const { useWorkdeskStore: store, activeDeferrals } = await import("./workdeskStore");
  const id = "decision:resume-qa";
  const backup = store.getState().deferredUntil;
  try {
    store.getState().skipJudgment(id);
    store.getState().skipJudgment("thread:abc");
    const until = store.getState().deferredUntil[id]!;
    await store.persist.rehydrate();
    expect(store.getState().deferredUntil).toEqual({
      ...activeDeferrals(backup, Date.now(), true),
      [id]: until,
    });
    expect(activeDeferrals({ [id]: until }, until)).toEqual({});
    expect(activeDeferrals({ [id]: until }, until - 1)).toEqual({ [id]: until });
    expect(activeDeferrals({ bad: "forever", long: until + 86400001 }, until)).toEqual({});
    store.getState().restoreJudgment(id);
    await store.persist.rehydrate();
    expect(store.getState().deferredUntil[id]).toBeUndefined();
  } finally {
    store.setState({ deferredUntil: backup });
  }
});

it("keeps one execution chat across chief, publisher and inbox, and sends a rapid reply once", async () => {
  const execution = work(
    "batch-one-worker",
    "执行记录",
    P_STAR,
    2,
    {},
    { user: "原任务甲", assistant: "最新答复乙" },
  );
  await withChief(
    chiefChatThread("empty"),
    "light",
    async ({ q, router }) => {
      await vi.waitFor(() => expect(q("[data-workdesk-chief-intro]")).not.toBeNull());
      const base = sampleOrgSnapshot();
      const item = {
        ...base.workItems[0]!,
        id: "batch-one",
        reviewerBotId: "bot-media",
        title: "构建核对",
        botId: "bot-release",
        projectId: P_STAR,
        parentItemId: null,
        threadId: execution.id,
        awaitingPredecessor: false,
        status: "waiting_user" as const,
      };
      useOrgSnapshotOverride.setState({ snapshot: { ...base, decisions: [], workItems: [item] } });
      const assignments = vi.fn(() => Effect.fail({ _tag: "Unavailable" as const }));
      using _dispatch = answerRpc(ORG_WS_METHODS.dispatch, assignments);
      using _preview = answerRpc(ORG_WS_METHODS.previewAssignment, assignments);
      const pane = '[data-task-chat="batch-one-worker"]';
      for (const botId of ["bot-chief", "bot-release", "bot-media", undefined]) {
        if (botId) {
          useOrcaBotStore.getState().setActivePanel({ kind: "chief", botId });
          const row = '[data-chief-owner="' + botId + '"] [data-chief-item="batch-one"]';
          await vi.waitFor(() => expect(q(row)).not.toBeNull());
          await userEvent.click(q(row)!);
        } else {
          const inbox = '[data-workdesk-inbox-entry="held:batch-one"]';
          await vi.waitFor(() => expect(q(inbox)).not.toBeNull());
          await userEvent.click(q(inbox)!);
        }
        await vi.waitFor(
          () => {
            expect(q(pane)?.closest("[data-chief-owner]")?.getAttribute("data-chief-owner")).toBe(
              botId ?? "bot-chief",
            );
            expect(q(pane)?.textContent).toContain("原任务甲");
            expect(q(pane)?.textContent).toContain("最新答复乙");
          },
          { timeout: 5000 },
        );
        expect(q("[data-chief-goal]")).toBeNull();
        expect(getComputedStyle(q(pane + " [data-slot=composer-host]")!).borderTopLeftRadius).toBe(
          "16px",
        );
        expect(getComputedStyle(q(pane + " [data-chat-composer-body]")!).fontSize).toBe("16px");
        expect(q(pane + " [data-desk-window]")).not.toBeNull();
        expect(q(pane + " [data-workdesk-chief-intro]")).toBeNull();
        expect(q("[data-chief-toolbar] [data-all-tasks]")).toBeNull();
        expect(q("[data-task-state=reply]")).not.toBeNull();
        expect(
          Array.from(
            document.querySelectorAll("[data-chief-owner] aside button[aria-pressed]"),
            (b) => b.textContent,
          ),
        ).toEqual(["成果", "动态", "详情"]);
        expect(useWorkdeskStore.getState().lastItem).toEqual({
          environmentId: ENVIRONMENT_ID,
          threadId: execution.id,
        });
      }
      const before = dispatchedCommands().length;
      await vi.waitFor(() =>
        expect(q(pane + " [data-testid=composer-editor]")).toBe(document.activeElement),
      );
      await userEvent.keyboard("a{Enter}{Enter}");
      const sent = () =>
        dispatchedCommands()
          .slice(before)
          .filter((c) => c.type === "message.dispatch");
      await vi.waitFor(() => expect(sent()).toHaveLength(1));
      expect(sent()[0]).toMatchObject({ threadId: execution.id, text: "a" });
      expect(sent()[0]?.context?.chiefConversation).toBeUndefined();
      await shot("ledger-continue");
      await vi.waitFor(() =>
        expect(q(pane + " [data-task-destination]")?.textContent).toContain(item.title),
      );
      expect(q(pane + " [data-send-feedback]")).not.toBeNull();
      expect(q("[data-chief-confirm]")).toBeNull();
      expect(router.state.location.pathname).toBe("/" + ENVIRONMENT_ID + "/thread-chief");
      expect(assignments).not.toHaveBeenCalled();
      expect(sent()).toHaveLength(1);
    },
    [execution],
  );
});

it("sends changes from the original execution chat without replacing the task", async () => {
  await withChief(chiefChatThread("chat"), "light", async ({ q, router }) => {
    const base = sampleOrgSnapshot();
    const item = {
      ...base.workItems[0]!,
      id: "existing",
      threadId: "thread-chief",
      projectId: P_STAR,
      botId: "bot-release",
      reviewerBotId: "bot-radar",
      parentItemId: null,
      dutyId: null,
      workerModel: OPUS,
      reviewerModel: OPUS,
      status: "running" as const,
    };
    useOrgSnapshotOverride.setState({ snapshot: { ...base, workItems: [item] } });
    const assignments = vi.fn(() => Effect.fail({ _tag: "Unavailable" as const }));
    using _dispatch = answerRpc(ORG_WS_METHODS.dispatch, assignments);
    using _preview = answerRpc(ORG_WS_METHODS.previewAssignment, assignments);
    const editor = page.getByTestId("composer-editor");
    await expect.element(editor).toBeVisible();
    const before = dispatchedCommands().length;
    await vi.waitFor(() => expect(q('[data-testid="composer-editor"]')?.textContent).toBe(""));
    await userEvent.click(editor);
    await userEvent.keyboard("补充要求：改为蓝色{Enter}{Enter}");
    const sent = () =>
      dispatchedCommands()
        .slice(before)
        .filter((c) => c.type === "message.dispatch");
    await vi.waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ threadId: item.threadId, text: "补充要求：改为蓝色" });
    expect(q("[data-chief-confirm]")).toBeNull();
    expect(assignments).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/" + ENVIRONMENT_ID + "/thread-chief");
  });
});

it("keeps a pure question about a named project in the chief chat", async () => {
  await withChief(chiefChatThread("empty"), "light", async ({ q }) => {
    const assignments = vi.fn(() => Effect.fail({ _tag: "Unavailable" as const }));
    using _dispatch = answerRpc(ORG_WS_METHODS.dispatch, assignments);
    using _preview = answerRpc(ORG_WS_METHODS.previewAssignment, assignments);
    await vi.waitFor(() => expect(q("[data-workdesk-chief-intro]")).not.toBeNull());
    const before = dispatchedCommands().length;
    await userEvent.click(page.getByTestId("composer-editor"));
    await userEvent.keyboard("星尘怎么打包？{Enter}");
    await vi.waitFor(() =>
      expect(
        dispatchedCommands()
          .slice(before)
          .filter((c) => c.type === "message.dispatch"),
      ).toMatchObject([{ threadId: "thread-chief", text: "星尘怎么打包？" }]),
    );
    expect(assignments).not.toHaveBeenCalled();
    expect(q("[data-chief-confirm]")).toBeNull();
  });
});

it.each([
  "把官网首页改得更像 Mac，今天上线",
  "检查安装说明",
  "整理今天的备忘录",
  "把首页标题改成你好星尘",
  "检查构建错误并修复",
  "先列出发布前要做的事",
  "帮我给项目写个简介",
  "检查 https://example.org/a",
  "检查 /tmp/readme.md",
  "给星尘先做界面原型，验收后再做程序构建。两项均只做草稿，不发布。",
])("direct chief chat %s", async (goal) => {
  await withChief(chiefChatThread("empty"), "light", async ({ q, router }) => {
    useOrgSnapshotOverride.setState({
      snapshot: { ...dualSnapshot(), decisions: [], workItems: [] },
    });
    const assignments = vi.fn(() => Effect.fail({ _tag: "Unavailable" as const }));
    using _dispatch = answerRpc(ORG_WS_METHODS.dispatch, assignments);
    using _preview = answerRpc(ORG_WS_METHODS.previewAssignment, assignments);
    await vi.waitFor(() => expect(q("[data-workdesk-chief-intro]")).not.toBeNull());
    const before = dispatchedCommands().length;
    await userEvent.click(page.getByTestId("composer-editor"));
    await userEvent.keyboard(goal + "{Enter}");
    await vi.waitFor(() =>
      expect(
        q("[data-chief-plan]") ||
          dispatchedCommands()
            .slice(before)
            .find((c) => c.type === "message.dispatch"),
      ).toBeTruthy(),
    );
    if (goal.includes("Mac") || goal.includes("星尘"))
      await shot(goal.includes("Mac") ? "chat-mac" : "chat-multi");
    expect(q("[data-chief-plan]")).toBeNull();
    await vi.waitFor(() =>
      expect(
        dispatchedCommands()
          .slice(before)
          .filter((c) => c.type === "message.dispatch"),
      ).toMatchObject([
        { threadId: "thread-chief", text: goal, context: { chiefConversation: true } },
      ]),
    );
    expect(router.state.location.pathname).toBe("/" + ENVIRONMENT_ID + "/thread-chief");
    expect(assignments).not.toHaveBeenCalled();
    expect(q("[data-chief-confirm]")).toBeNull();
  });
});

it("restores distinct specialist conversations and drafts without entering a task or the chief chat", async () => {
  const ids = ["bot-release", "bot-media", "bot-radar"];
  const chats = new Map([
    ["bot-release", "thread-site-a"],
    ["bot-media", "thread-x"],
    ["bot-radar", "thread-site-b"],
  ]);
  await withChief(chiefChatThread("empty"), "light", async ({ q, router }) => {
    await vi.waitFor(() => expect(q("[data-workdesk-chief-intro]")).not.toBeNull());
    const store = useWorkdeskStore;

    for (const id of ids)
      store
        .getState()
        .setBotThread(id, { environmentId: ENVIRONMENT_ID, threadId: chats.get(id)! });
    store.getState().setLastItem({ environmentId: ENVIRONMENT_ID, threadId: "thread-demo-board" });
    store.getState().setGoalDraft("draft kept overnight");
    const saved = localStorage.getItem("stardust:workdesk:v1")!;
    store.setState({ botThreads: {}, goalDraft: "", lastItem: null });
    localStorage.setItem("stardust:workdesk:v1", saved);
    await store.persist.rehydrate();
    expect(store.getState().goalDraft).toBe("draft kept overnight");
    expect(store.getState().lastItem?.threadId).toBe("thread-demo-board");
    store.getState().setGoalDraft("");
    for (const id of [...ids, "bot-chief", ids[0]!]) {
      expect(store.getState().botThreads[id]?.threadId).toBe(
        id === "bot-chief" ? "thread-chief" : chats.get(id),
      );
      await userEvent.click(q('[data-workdesk-assistant="' + id + '"]')!);
      const thread = id === "bot-chief" ? "thread-chief" : chats.get(id)!;
      await vi.waitFor(() => {
        expect(router.state.location.pathname).toBe("/" + ENVIRONMENT_ID + "/" + thread);
        expect(q('[data-workdesk-bot-header="' + id + '"]')).not.toBeNull();
      });
      if (id !== "bot-chief") {
        await userEvent.click(q("[data-workdesk-open-tasks]")!);
        await vi.waitFor(() => expect(q('[data-direct-assistant="' + id + '"]')).not.toBeNull());
        await userEvent.click(q('[data-direct-assistant="' + id + '"]')!);
        await vi.waitFor(() => expect(q("[data-chief-owner]")).toBeNull());
        expect(router.state.location.pathname).toBe("/" + ENVIRONMENT_ID + "/" + thread);
      }
    }
  });
});

it("keeps blocked replies local, moves evidence into results, and confirms withdrawal once", async () => {
  const thread = work(
    "batch-four",
    "执行记录",
    P_STAR,
    2,
    {},
    { user: "交办", assistant: "还缺权限" },
  );
  await withChief(
    chiefChatThread("empty"),
    "light",
    async ({ q, all, retheme }) => {
      const base = sampleOrgSnapshot();
      const item = {
        ...base.workItems[0]!,
        id: "blocked-four",
        threadId: thread.id,
        projectId: P_STAR,
        botId: "bot-release",
        status: "blocked" as const,
        awaitingPredecessor: false,
        parentItemId: null,
        resultSummary: "请确认权限",
        evidence: "https://example.org/proof https://example.org/proof",
        reviewThreadId: "review-four",
      };
      const snapshot = { ...base, workItems: [item], decisions: [] };
      useOrgSnapshotOverride.setState({ snapshot });
      const cancelled: unknown[] = [];
      using _cancel = answerRpc(ORG_WS_METHODS.cancelWorkItem, (input: never) => {
        cancelled.push(input);
        return Effect.succeed({ ok: true as const });
      });
      useOrcaBotStore
        .getState()
        .setActivePanel({ kind: "chief", botId: "bot-chief", itemId: item.id });
      const editor = () => q("[data-task-chat] [data-testid=composer-editor]")!;
      const bar = "[data-task-state=blocked]";
      await vi.waitFor(() => expect(editor()).toBeTruthy());
      expect(q(bar)!.getBoundingClientRect().height).toBe(40);
      expect(q("[data-chief-toolbar]")!.getBoundingClientRect().height).toBe(52);
      expect(all(bar + " button")).toHaveLength(2);
      expect(q('[data-workdesk-inbox-entry="held:blocked-four"]')).toBeNull();
      expect(q("[data-desk-failures]")?.textContent).toContain("有 1 件没做成");
      const tabs = () => all("[data-chief-owner] aside button[aria-pressed]");
      expect(tabs()[0]?.getAttribute("aria-pressed")).toBe("true");
      expect(q("[data-chief-owner] aside details[open]")).toBeNull();
      expect(
        all("[data-chief-owner] aside [data-workdesk-evidence-link]").filter(
          (n) => !n.closest("details"),
        ),
      ).toHaveLength(1);
      await userEvent.click(tabs()[1]!);
      expect(q("[data-chief-owner] aside")?.textContent).toContain("复核会话");
      await userEvent.click(tabs()[2]!);
      expect(q("[data-chief-history]")?.hasAttribute("open")).toBe(false);
      const before = dispatchedCommands().length;
      await userEvent.click(q(bar + " [data-tone=primary]")!);
      await vi.waitFor(() => expect(editor().textContent).toContain("已处理，请继续。"));
      await vi.waitFor(() => expect(document.activeElement).toBe(editor()));
      await userEvent.keyboard("a");
      await userEvent.click(q(bar + " [data-tone=primary]")!);
      expect(editor().textContent).toContain("a");
      expect(
        dispatchedCommands()
          .slice(before)
          .filter((c) => c.type === "message.dispatch"),
      ).toHaveLength(0);
      retheme("dark");
      await userEvent.click(q('[data-chief-toolbar] [aria-label="任务操作"]')!);
      await vi.waitFor(() => expect(q("[role=menuitem]")).not.toBeNull());
      await userEvent.click(q("[role=menuitem]")!);
      await vi.waitFor(() => expect(q("[data-tone=danger]")).not.toBeNull());
      await userEvent.click(q("[data-tone=danger]")!.previousElementSibling!);
      await vi.waitFor(() => expect(q("[data-tone=danger]")).toBeNull());
      await userEvent.click(q(bar + " [data-tone=danger-text]")!);
      await vi.waitFor(() => expect(q("[data-tone=danger]")).not.toBeNull());
      expect(cancelled).toHaveLength(0);
      await userEvent.click(q("[data-tone=danger]")!);
      await vi.waitFor(() => expect(cancelled).toEqual([{ workItemId: item.id }]));
    },
    [thread],
  );
});
it("uses the delivery decision for both one-click acceptance and revision notes", async () => {
  await withChief(chiefChatThread("empty"), "dark", async ({ q }) => {
    const base = dualSnapshot();
    const item = {
      ...base.workItems[0]!,
      id: "approval-four",
      status: "waiting_user" as const,
      threadId: "thread-chief",
      parentItemId: null,
      awaitingPredecessor: false,
    };
    const decision = {
      ...base.decisions[0]!,
      id: "org-accept:approval-four",
      status: "open" as const,
      workItemId: item.id,
      threadId: item.threadId,
      options: [
        { id: "accept", label: "验收通过", impact: null },
        { id: "return", label: "退回修改", impact: null },
      ],
    };
    const answers: unknown[] = [];
    using _answer = answerRpc(ORG_WS_METHODS.answerDecision, (input: never) => {
      answers.push(input);
      return Effect.succeed({ ok: true as const });
    });
    useOrgSnapshotOverride.setState({
      snapshot: { ...base, workItems: [item], decisions: [decision] },
    });
    useOrcaBotStore
      .getState()
      .setActivePanel({ kind: "chief", botId: "bot-chief", itemId: item.id });
    const bar = "[data-task-state=accept]";
    await vi.waitFor(() => expect(q(bar)).not.toBeNull());
    await userEvent.click(q(bar + " [data-return-delivery]")!);
    await vi.waitFor(() =>
      expect(q("[data-chief-owner] [data-chief-decision] textarea")).not.toBeNull(),
    );
    expect(answers).toHaveLength(0);
    await userEvent.click(q(bar + " [data-return-delivery]")!);
    await userEvent.click(q(bar + " [data-tone=primary]")!);
    await vi.waitFor(() =>
      expect(answers).toEqual([{ decisionId: decision.id, optionId: "accept", text: null }]),
    );
  });
});

it("opens decisions inline, pages them, and collapses after a response", async () => {
  await withChief(chiefChatThread("empty"), "light", async ({ q }) => {
    const base = dualSnapshot();
    const item = {
      ...base.workItems[0]!,
      id: "questions-four",
      status: "waiting_user" as const,
      threadId: "thread-chief",
      parentItemId: null,
      awaitingPredecessor: false,
    };
    const decisions = ["first-four", "second-four"].map((id) => ({
      ...base.decisions[0]!,
      id,
      status: "open" as const,
      workItemId: item.id,
      threadId: item.threadId,
      options: [{ id: "yes", label: "同意", impact: null }],
    }));
    const answers: unknown[] = [];
    using _answer = answerRpc(ORG_WS_METHODS.answerDecision, (input: never) => {
      answers.push(input);
      return Effect.succeed({ ok: true as const });
    });
    useOrgSnapshotOverride.setState({ snapshot: { ...base, workItems: [item], decisions } });
    useOrcaBotStore
      .getState()
      .setActivePanel({ kind: "chief", botId: "bot-chief", itemId: item.id });
    const bar = "[data-task-state=answer]";
    await vi.waitFor(() => expect(q(bar)?.textContent).toContain("共 2 个"));
    expect(q("[data-chief-owner] [data-chief-decision]")).toBeNull();
    await userEvent.click(q(bar + " button")!);
    await userEvent.click(q('[data-chief-owner] [aria-label="下一项"]')!);
    await vi.waitFor(() =>
      expect(q("[data-chief-owner] [data-chief-decision=second-four]")).not.toBeNull(),
    );
    await userEvent.click(q('[data-chief-owner] [data-workdesk-option="yes"]')!);
    await vi.waitFor(() =>
      expect(answers).toEqual([{ decisionId: "second-four", optionId: "yes", text: null }]),
    );
    await vi.waitFor(() => expect(q("[data-chief-owner] [data-chief-decision]")).toBeNull());
  });
});

async function mobileShot(name: string) {
  const dir = import.meta.env.VITE_MOBILE_SHOTS;
  if (!dir) return;
  await document.fonts.ready;
  await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
  await Promise.all(
    document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().iterations === 1 && a.playState === "running")
      .map((a) => a.finished.catch(() => undefined)),
  );
  await page.screenshot({ path: dir + "/" + name + ".png", animations: "disabled" });
}

it("renders the phone workspace only below 640 pixels and keeps the conversation usable", async () => {
  await withChief(chiefChatThread("chat"), "light", async ({ q, all, retheme }) => {
    await vi.waitFor(() => expect(q("[data-workdesk-sidebar]")).not.toBeNull());
    for (const [width, height] of [
      [390, 844],
      [375, 667],
      [412, 915],
      [639, 844],
    ] as const) {
      await page.viewport(width, height);
      for (const theme of ["light", "dark"] as const) {
        retheme(theme);
        await vi.waitFor(() => {
          expect(q("[data-phone-shell]")).not.toBeNull();
          expect(
            q("[data-workdesk-sidebar], [data-chat-header], [data-preview-panel-mode]"),
          ).toBeNull();
          expect(q('[data-testid="composer-editor"]')).not.toBeNull();
          expect(all("[data-phone-tab]")).toHaveLength(3);
          expect(all('[data-timeline-row-kind="message"]').length).toBeGreaterThanOrEqual(3);
          expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
          expect(q("[data-phone-shell]")!.scrollWidth).toBeLessThanOrEqual(width);
          expect(
            parseFloat(getComputedStyle(q('[data-testid="composer-editor"]')!).fontSize),
          ).toBeGreaterThanOrEqual(16);
        });
        await vi.waitFor(() => {
          const tab = q("[data-phone-tab]")!;
          const composer = q("[data-chat-composer-form]")!;
          expect(tab.getBoundingClientRect().height).toBeGreaterThanOrEqual(40);
          expect(composer.getBoundingClientRect().bottom).toBeLessThanOrEqual(
            tab.getBoundingClientRect().top,
          );
        });
        if (width === 390) await mobileShot("phone-" + theme + "-chat");
      }
    }
    await page.viewport(390, 844);
    retheme("light");
    useWorkbenchMode.getState().setMode("custom");
    const editor = q('[data-testid="composer-editor"]')!;
    await userEvent.click(editor);
    await vi.waitFor(() => expect(q("[data-phone-tab]")?.getClientRects().length).toBe(0));
    (document.activeElement as HTMLElement).blur();
    await vi.waitFor(() => expect(q("[data-phone-tab]")?.getClientRects().length).toBe(1));
    await userEvent.click(q('[aria-label="成果、动态与详情"]')!);
    await vi.waitFor(() => expect(q(".phone-sheet")?.textContent).toContain("新会话"));
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(q(".phone-sheet")).toBeNull());
    for (const tab of ["assistants", "todo"]) {
      await userEvent.click(q('[data-phone-tab="' + tab + '"]')!);
      await vi.waitFor(() => expect(all(".phone-list button").length).toBeGreaterThan(0));
      await mobileShot("phone-light-" + tab);
      await userEvent.click(q(".phone-list button")!);
      await vi.waitFor(() =>
        expect(q('[data-phone-tab="chat"]')?.getAttribute("aria-pressed")).toBe("true"),
      );
    }
    for (const width of [640, 767, 1024]) {
      await page.viewport(width, 844);
      await vi.waitFor(() => expect(q("[data-phone-shell]")).toBeNull());
    }
  });
}, 45000);

it("shows the phone assistants tab only on a computer that has used assistants", async () => {
  const chat = { ...chiefChatThread("chat"), title: "修个错别字" };
  await withChief(chat, "light", async ({ q, all }) => {
    const used = useOrgSnapshotOverride.getState().snapshot!;
    useOrgSnapshotOverride.setState({
      snapshot: {
        ...used,
        // The shared fixtures already hold assistant conversations; these names match none.
        bots: used.bots.map((bot) => ({ ...bot, name: "未用过的" + bot.name })),
        workItems: [],
        duties: [],
        decisions: [],
        rounds: [],
      },
    });
    await page.viewport(390, 844);
    await vi.waitFor(() => expect(all("[data-phone-tab]")).toHaveLength(2));
    expect(q('[data-phone-tab="assistants"]')).toBeNull();
    expect(q("[data-phone-shell] > header [data-stardust-mark]")).not.toBeNull();
    useOrgSnapshotOverride.setState({ snapshot: used });
    await vi.waitFor(() => expect(all("[data-phone-tab]")).toHaveLength(3));
    await userEvent.click(q('[data-phone-tab="assistants"]')!);
    await vi.waitFor(() =>
      expect(q(".phone-list [data-assistant-mascot] > svg")?.getBoundingClientRect().width).toBe(
        44,
      ),
    );
  });
});

it("opens the mobile pairing dialog, rotates the credential and revokes on close", async () => {
  await withChief(chiefChatThread("chat"), "light", async ({ q, all }) => {
    await vi.waitFor(() => expect(q("[data-workdesk-sidebar]")).not.toBeNull());
    const oldFetch = globalThis.fetch;
    const oldBridge = window.desktopBridge;
    let issued = 0,
      revoked = 0;
    const origin = "http://192.168.1.50:3773";
    let enabled = false;
    let serve = false;
    const remote = "https://desktop.example.ts.net";
    localStorage.removeItem("stardust:mobile-mode");
    try {
      window.desktopBridge = {
        getWindowZoomFactor: () => 1,
        getLocalEnvironmentBootstraps: () => [],
        onMenuAction: () => () => {},
        getLocalEnvironmentEnabled: () => true,
        getServerExposureState: async () => ({
          mode: enabled ? "network-accessible" : "local-only",
          endpointUrl: enabled ? origin : null,
          tailscaleServeEnabled: serve,
        }),
        setServerExposureMode: async () => {
          enabled = true;
        },
        getAdvertisedEndpoints: async () =>
          enabled
            ? [
                {
                  id: "desktop-lan:" + origin,
                  source: "desktop-core",
                  provider: { id: "desktop-core" },
                  reachability: "lan",
                  status: "available",
                  httpBaseUrl: origin,
                },
                ...(serve
                  ? [
                      {
                        id: "tailscale-magicdns:" + remote,
                        source: "desktop-addon",
                        provider: { id: "tailscale" },
                        reachability: "private-network",
                        status: "available",
                        httpBaseUrl: remote,
                      },
                    ]
                  : []),
              ]
            : [],
      } as unknown as NonNullable<typeof window.desktopBridge>;
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (url.pathname === "/api/auth/pairing-token") {
          issued++;
          return Response.json({
            id: "demo-" + issued,
            credential: "inactive-browser-fixture-" + issued,
            expiresAt: new Date(Date.now() + 300000).toISOString(),
          });
        }
        if (url.pathname === "/api/auth/pairing-links/revoke") {
          revoked++;
          return Response.json({ revoked: true });
        }
        return oldFetch(input, init);
      };
      await page.viewport(600, 844);
      await vi.waitFor(() => expect(q("[data-workdesk-sidebar]")).toBeNull());
      await page.viewport(1440, 900);
      await vi.waitFor(() => expect(q('[data-workdesk-rail-button="mobile"]')).not.toBeNull());
      expect(all("[data-workdesk-rail-button]").map((e) => e.dataset.workdeskRailButton)).toEqual([
        "automations",
        "skills",
        "usage",
        "mobile",
        "settings",
      ]);
      const dock = all("[data-workdesk-rail] button");
      expect(dock).toHaveLength(6);
      expect(new Set(dock.map((button) => button.getBoundingClientRect().top)).size).toBe(1);
      await userEvent.click(q('[data-workdesk-rail-button="mobile"]')!);
      await vi.waitFor(() => expect(q(".mobile-actions")?.textContent).toContain("开启局域网访问"));
      expect(issued).toBe(0);
      await userEvent.click(q(".mobile-actions button")!);
      await vi.waitFor(() =>
        expect(q(".mobile-connect")?.textContent).toContain("/pair#token=••••••"),
      );
      expect(q(".mobile-connect")?.textContent).not.toContain("inactive-browser-fixture");
      expect(q(".mobile-code svg path")).not.toBeNull();
      await mobileShot("desktop-mobile-modal-wifi");
      await mobileShot("modal-light-wifi");
      await userEvent.click(q(".mobile-actions button")!);
      await vi.waitFor(() => expect(issued).toBe(2));
      expect(revoked).toBe(1);
      const thumbLeft = () => q(".mobile-thumb")!.getBoundingClientRect().left;
      const slot = (index: number) =>
        all(".mobile-modes button")[index]!.getBoundingClientRect().left;
      expect(Math.abs(thumbLeft() - slot(0))).toBeLessThan(4);
      const from = thumbLeft();
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      await userEvent.click(all(".mobile-modes button")[1]!);
      // The thumb glides to the second slot instead of jumping there.
      if (!reduced) {
        await vi.waitFor(() => {
          const now = thumbLeft();
          expect(now).toBeGreaterThan(from);
          expect(now).toBeLessThan(slot(1) - 1);
        });
      }
      await vi.waitFor(() => expect(Math.abs(thumbLeft() - slot(1))).toBeLessThan(1));
      // Quick back-and-forth is never swallowed: the last click wins and the thumb settles on it.
      const [wifi, away] = all(".mobile-modes button") as [HTMLElement, HTMLElement];
      for (const button of [wifi, away, wifi, away, wifi]) await userEvent.click(button);
      expect(localStorage.getItem("stardust:mobile-mode")).toBe("wifi");
      expect(wifi.getAttribute("aria-pressed")).toBe("true");
      await vi.waitFor(() => expect(Math.abs(thumbLeft() - slot(0))).toBeLessThan(1));
      expect(getComputedStyle(wifi).fontWeight).toBe(getComputedStyle(away).fontWeight);
      // Reduced motion: the thumb lands in place on the click, with nothing left to animate.
      await cdp().send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "reduce" }],
      });
      try {
        await userEvent.click(away);
        expect(Math.abs(thumbLeft() - slot(1))).toBeLessThan(1);
        await userEvent.click(wifi);
        expect(Math.abs(thumbLeft() - slot(0))).toBeLessThan(1);
        await userEvent.click(away);
        expect(Math.abs(thumbLeft() - slot(1))).toBeLessThan(1);
        expect(q(".mobile-swap")!.getAnimations()).toHaveLength(0);
      } finally {
        await cdp().send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
        });
      }
      await vi.waitFor(() =>
        expect(q(".mobile-code")?.textContent).toContain("还没检测到 Tailscale"),
      );
      await mobileShot("desktop-mobile-modal-tailscale");
      serve = true;
      await userEvent.click(q(".mobile-actions button")!);
      await vi.waitFor(() =>
        expect(q(".mobile-connect code")?.textContent).toBe(remote + "/pair#token=••••••"),
      );
      expect(issued).toBe(2);
      await mobileShot("modal-light-remote");
      await userEvent.click(all(".mobile-modes button")[0]!);
      await vi.waitFor(() => expect(q(".mobile-code svg path")).not.toBeNull());
      applyThemePalette("stardust", "dark");
      setAppearanceMode("dark");
      document.documentElement.classList.add("dark");
      await new Promise((resolve) => setTimeout(resolve, 400));
      await mobileShot("modal-dark-wifi");
      applyThemePalette("stardust", "light");
      setAppearanceMode("light");
      document.documentElement.classList.remove("dark");
      await userEvent.click(all(".mobile-modes button")[1]!);
      await vi.waitFor(() =>
        expect(q(".mobile-connect code")?.textContent).toBe(remote + "/pair#token=••••••"),
      );
      serve = false;
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(revoked).toBe(2));
      openCommandPalette({ query: "连手机" });
      await vi.waitFor(() => expect(q("[data-command-palette]")?.textContent).toContain("连手机"));
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() =>
        expect(q(".mobile-code")?.textContent).toContain("还没检测到 Tailscale"),
      );
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => expect(q(".mobile-connect")).toBeNull());
    } finally {
      if (oldBridge) window.desktopBridge = oldBridge;
      else Reflect.deleteProperty(window, "desktopBridge");
      globalThis.fetch = oldFetch;
      localStorage.removeItem("stardust:mobile-mode");
    }
  });
}, 30000);

it.each([1440, 900])(
  "keeps chief chat horizontally anchored at %i",
  async (width) => {
    const long = width === 900;
    await withChief(
      long
        ? work("thread-chief", "星尘总管家", P_STAR, 1, {}, undefined, 80)
        : chiefChatThread("empty"),
      "light",
      async ({ q }) => {
        await page.viewport(width, long ? 640 : 900);
        const editor = () => q('[data-testid="composer-editor"]')!;
        const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
        await vi.waitFor(() => expect(editor()).toBeTruthy());
        await document.fonts.ready;
        await frame();
        await frame();
        const positions = () =>
          [
            "[data-workdesk-sidebar]",
            "[data-chat-header]",
            "[data-chat-canvas]",
            '[data-testid="composer-editor"]',
          ].map((sel) => Math.round(q(sel)!.getBoundingClientRect().x));
        if (!long) await vi.waitFor(() => expect(q("[data-workdesk-chief-intro]")).toBeTruthy());
        const desk = q("[data-desk-window]")!;
        await settle();
        const initial = positions();
        const stable = () => {
          expect(desk.scrollLeft).toBe(0);
          expect(positions()).toEqual(initial);
          expect(document.activeElement).toBe(editor());
        };
        let scroll = q("[data-timeline-root]");
        while (
          scroll &&
          !(
            scroll.scrollHeight > scroll.clientHeight &&
            /auto|scroll/.test(getComputedStyle(scroll).overflowY)
          )
        )
          scroll = scroll.parentElement;
        if (long && scroll) {
          await userEvent.wheel(scroll, {
            delta: { y: -Math.round((scroll.scrollHeight - scroll.clientHeight) / 2) },
          });
          await settle();
          expect(scroll.scrollTop).toBeGreaterThan(0);
          expect(scroll.scrollTop).toBeLessThan(scroll.scrollHeight - scroll.clientHeight - 200);
        }
        const top = scroll?.scrollTop;

        const measurements = [desk.scrollLeft];
        editor().focus();
        await frame();
        measurements.push(desk.scrollLeft);
        for (const event of ["pointerdown", "mousedown", "mouseup", "click"])
          editor().addEventListener(event, () => measurements.push(desk.scrollLeft), {
            once: true,
          });
        await userEvent.click(page.getByTestId("composer-editor"));
        measurements.push(desk.scrollLeft);
        await userEvent.keyboard("把官网首页改得更像 Mac，今天上线");
        measurements.push(desk.scrollLeft);
        if (!long) await shot("anchor-after");
        expect(measurements).toEqual(Array(8).fill(0));
        stable();
        const extra = "连续输入中文草稿，检查位置和焦点。".repeat(9);
        await userEvent.keyboard(extra);
        stable();
        const draft = editor().textContent;
        expect(draft).toContain(extra);
        const toggle = () => q("[data-thread-panel-toggle] button")!;
        for (const repeat of [1, 1, 6]) {
          const wasOpen = toggle().getAttribute("aria-pressed");
          const before = positions();
          for (let i = 0; i < repeat; i++) {
            toggle().click();
            await frame();
            expect(desk.scrollLeft).toBe(0);
          }
          await settle();
          expect(desk.scrollLeft).toBe(0);
          if (repeat === 1) expect(toggle().getAttribute("aria-pressed")).not.toBe(wasOpen);
          else expect(positions()).toEqual(before);
          expect(positions().slice(0, 3)).toEqual(initial.slice(0, 3));
          expect(editor().textContent).toBe(draft);
          expect(document.activeElement).toBe(editor());
        }
        if (long) {
          expect(scroll).toBeTruthy();
          expect(scroll!.scrollTop).toBeCloseTo(top!, 0);
        }
        stable();
        await userEvent.keyboard("{Enter}");
        await vi.waitFor(() => expect(editor().textContent).toBe(""));
        stable();
      },
    );
  },
  30000,
);
