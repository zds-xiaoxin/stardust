import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";
import { EnvironmentId, ProjectId, type OrgDispatchResult } from "@t3tools/contracts";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";

import { render } from "../../../test/render";
import "../../index.css";
import { sampleOrgSnapshot } from "./orgFixtures";

const NOW = Date.parse("2026-12-03T08:20:00");
const snapshot = sampleOrgSnapshot(NOW);

const calls = vi.hoisted(() => ({
  dispatch: [] as unknown[],
  answer: [] as unknown[],
  convert: [] as unknown[],
}));

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: () =>
    [
      {
        environmentId: EnvironmentId.make("env-local"),
        id: ProjectId.make("proj-stardust"),
        title: "星尘",
        workspaceRoot: "/tmp/stardust",
        archivedAt: null,
      },
    ] as unknown as EnvironmentProject[],
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: () => EnvironmentId.make("env-local"),
}));
vi.mock(import("../../state/organization"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useOrgCommands: () => ({
      draftBot: async () => null,
      previewAssignment: async () => ({ ok: false as const, message: "No preview fixture" }),
      dispatch: async (input: unknown) => {
        calls.dispatch.push(input);
        const { sampleOrgSnapshot: sample } = await import("./orgFixtures");
        const workItem = sample().workItems.find((item) => item.id === "wi-dispatch")!;
        const result: OrgDispatchResult = {
          workItem: { ...workItem, workerLabel: "总管家统筹 → 拆给 Codex（修）+ Sonnet（复核）" },
          duty: null,
          threadId: "thread-dispatch",
          interpretedKind: "task",
          modelLabel: "Opus 5.5",
        };
        return { ok: true as const, value: result };
      },
      answerDecision: async (input: unknown) => {
        calls.answer.push(input);
        return { ok: true as const, value: { ok: true } };
      },
      deleteBot: async () => ({ ok: true as const, value: {} }),
      upsertBot: async () => ({ ok: true as const, value: {} }),
      setDutyActive: async () => ({ ok: true as const, value: {} }),
      revokeDuty: async () => ({ ok: true as const, value: {} }),
      convertWorkItem: async (...input: unknown[]) => {
        calls.convert.push(input);
        return { ok: true as const, value: {} };
      },
      cancelWorkItem: async () => ({ ok: true as const, value: {} }),
    }),
  };
});

/** Partial text match that tolerates CJK punctuation; retries like `expect.element`. */
async function expectText(target: { element(): Element } | Element, text: string) {
  await vi.waitFor(() => {
    const element = target instanceof Element ? target : target.element();
    expect(element.textContent ?? "").toContain(text);
  });
}
import { OrgOverview } from "./OrgOverview";

describe("organization pages", () => {
  it("shows the three overview lanes and answers a decision in one click", async () => {
    await page.viewport(1440, 900);
    await using screen = await render(
      <OrgOverview
        snapshot={snapshot}
        nowMs={NOW}
        onOpenThread={() => {}}
        onOpenAllWork={() => {}}
      />,
    );
    await expect.element(screen.getByText("早上好")).toBeVisible();
    await expect.element(screen.getByText("3 件事需要你")).toBeVisible();

    const decide = screen.getByRole("region", { name: "需要你决定" });
    const help = screen.getByRole("region", { name: "需要你帮忙" });
    const progress = screen.getByRole("region", { name: "成果与进展" });
    await expectText(decide, "样例看板 要不要作为下一版正式方向？");
    await expectText(decide, "首页是否应展示待办清单");
    await expectText(help, "示例包准备就绪，请选择安装时间");
    await expectText(progress, "样例列表图标被裁已修复");
    await expectText(progress, "样稿标尺跳动");

    // The three lanes sit side by side on a wide window.
    const tops = [decide, help, progress].map((lane) => lane.element().getBoundingClientRect().top);
    expect(new Set(tops.map(Math.round)).size).toBe(1);

    await userEvent.click(decide.getByRole("button", { name: "按推荐" }));
    await vi.waitFor(() =>
      expect(calls.answer.at(-1)).toEqual({
        decisionId: "dec-demo-board",
        optionId: "opt-rec",
        text: null,
      }),
    );

    await userEvent.click(decide.getByRole("button", { name: "我来说…" }));
    await userEvent.type(decide.getByRole("textbox", { name: "你的回答" }), "下周再说");
    await userEvent.click(decide.getByRole("button", { name: "回答" }));
    await vi.waitFor(() =>
      expect(calls.answer.at(-1)).toEqual({
        decisionId: "dec-demo-board",
        optionId: null,
        text: "下周再说",
      }),
    );

    // Spend lives only in the quota capsule (DESIGN.md 原则 2); the footer keeps running work.
    const footer = screen.container.querySelector("[data-org-overview-footer]")!;
    await expectText(footer, "正在运行");
    expect(footer.textContent).not.toContain("今日用量");
  });
});
