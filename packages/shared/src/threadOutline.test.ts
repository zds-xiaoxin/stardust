import { MessageId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildThreadOutline,
  isShortReply,
  isSlashCommand,
  isTypedByPerson,
  outlineOwnWords,
  outlineSummary,
  outlineTitle,
  replyConclusion,
  type OutlineSourceMessage,
} from "./threadOutline.ts";

describe("replyConclusion", () => {
  it.each([
    ["**结论：图标换好了。**\n\n细节", "图标换好了"],
    ["**结论**：图标换好了。后面还有话。", "图标换好了"],
    ["结论：图标换好了", "图标换好了"],
    ["结论: **图标换好了**。", "图标换好了"],
    ["前言。\n\n先说结论：可以发。", "可以发"],
    ["## 结论\n\n图标换好了。", "图标换好了"],
    ["**结论：**\n\n- 图标换好了。", "图标换好了"],
    ["**Bottom line:** the icon is fixed. More below.", "the icon is fixed"],
    ["Conclusion: ready to ship.", "ready to ship"],
  ])("reads %j", (reply, expected) => {
    expect(replyConclusion(reply)).toBe(expected);
  });

  it("falls back to the first sentence without links, images or heading marks", () => {
    expect(
      replyConclusion(
        "# 报告\n\n![截图](/a.png)\n\n改好了 [提交](https://example.com/c)，请看。然后是别的。",
      ),
    ).toBe("改好了 提交，请看");
  });

  it("is empty rather than symbols alone", () => {
    expect(replyConclusion("结论：\n\n---\n\n```\ncode\n```")).toBe("");
    expect(replyConclusion("**结论：**")).toBe("");
    expect(replyConclusion("")).toBe("");
  });
});

describe("own words", () => {
  it("drops a bot preset and keeps the goal", () => {
    expect(outlineOwnWords("[BOT: 助手]\n\n职责：统筹\n\n本轮目标：\n整理一下下载文件夹")).toBe(
      "整理一下下载文件夹",
    );
    expect(outlineOwnWords("[大管家常驻主控台 · 助手]\n\n你现在是……")).toBe("");
    expect(
      outlineOwnWords(
        "[User attached one or more files without additional text. Respond using the conversation context and the attached files.]",
      ),
    ).toBe("");
  });

  it("is one line without markdown targets", () => {
    expect(outlineOwnWords("看看 [这里](https://example.com)\n\n- 第二行")).toBe(
      "看看 这里 第二行",
    );
  });

  it("knows commands from paths", () => {
    expect(isSlashCommand("/compact")).toBe(true);
    expect(isSlashCommand("/goal set 目标")).toBe(true);
    expect(isSlashCommand("/Users/me/file 打不开")).toBe(false);
  });

  it("knows replies too short to recognise", () => {
    for (const words of ["ok", "可以", "好了", "继续", "发吧", "行，改吧", "OK."])
      expect(isShortReply(words), words).toBe(true);
    expect(isShortReply("可以把按钮改小吗")).toBe(false);
  });
});

it("tells people from agents and tasks by source fields only", () => {
  const typed = { role: "user", createdBy: "user" } as const;
  expect(isTypedByPerson(typed)).toBe(true);
  expect(isTypedByPerson({ ...typed, createdBy: "agent" })).toBe(false);
  expect(isTypedByPerson({ ...typed, scheduledTaskId: "daily" })).toBe(false);
  expect(isTypedByPerson({ ...typed, notification: { summary: "done" } })).toBe(false);
  expect(isTypedByPerson({ ...typed, delegatedCompletion: true })).toBe(false);
});

it("titles a short reply with the conclusion it led to, and waits without one", () => {
  expect(outlineTitle({ words: "发吧", conclusion: "新版已发出" }, "附件")).toEqual({
    title: "新版已发出",
    tag: "发吧",
  });
  expect(outlineTitle({ words: "发吧", conclusion: "" }, "附件")).toEqual({
    title: "发吧",
    tag: "",
  });
  expect(outlineTitle({ words: "", conclusion: "", attachments: true }, "附件").title).toBe("附件");
  expect(outlineSummary({ summary: "结论：新版已发出。链接在下面。" }, "新版已发出")).toBe(
    "链接在下面。",
  );
});

it("keeps the original words while the reply is still streaming", () => {
  const message = (
    id: string,
    role: OutlineSourceMessage["role"],
    text: string,
    streaming = false,
  ): OutlineSourceMessage => ({
    id: MessageId.make(id),
    role,
    text,
    streaming,
    at: "2026-12-30T00:00:00.000Z",
    createdBy: role === "user" ? "user" : "agent",
  });
  const [entry] = buildThreadOutline([
    message("u", "user", "继续"),
    message("a", "assistant", "结论：还在写", true),
  ]);
  expect(entry).toMatchObject({ words: "继续", conclusion: "", summary: "" });
});

it("skips how a message opens and names what it is about", () => {
  const title = (words: string) => outlineTitle({ words, conclusion: "" }, "附件").title;
  expect(title("OK，还有一件事。右侧的面板在窄窗里被挡住了。帮我看看")).toBe(
    "右侧的面板在窄窗里被挡住了",
  );
  expect(title("哦，对了，侧栏的图标是不是换过")).toBe("侧栏的图标是不是换过");
  expect(title("Also, the export button is too small")).toBe("the export button is too small");
  expect(title("OK，还有一件事")).toBe("OK，还有一件事");
  expect(title("好的按钮应该看得出能点")).toBe("好的按钮应该看得出能点");
});

it("reads an approval that picks an option as a short reply", () => {
  expect(outlineTitle({ words: "可以 A", conclusion: "按 A 开工" }, "附件")).toEqual({
    title: "按 A 开工",
    tag: "可以 A",
  });
  expect(isShortReply("可以 改小")).toBe(false);
});
