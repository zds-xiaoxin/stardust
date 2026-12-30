import { expect, it } from "@effect/vitest";
import { chiefDelegationBrief } from "./chiefDelegationBrief.ts";

const bot = { id: "writer", name: "编辑", role: "审稿\n私有说明", projectIds: [], isChief: false };
it("prefers matching assistants without requiring a name", () => {
  const prompt = chiefDelegationBrief([bot], "a");
  expect(prompt).toContain("默认用职责对口的助手 botId");
  expect(prompt).toContain('"role":"审稿"');
  expect(prompt).not.toContain("私有说明");
});
it("keeps small jobs and delegates unmatched work normally", () => {
  const prompt = chiefDelegationBrief([], "a");
  expect(prompt).toContain("一两步的小事自己做");
  expect(prompt).toContain("没有对口的才用普通子任务");
});
it.each(["", " 编辑 "])("keeps explicit addressing but avoids guessing from %s", (role) => {
  expect(chiefDelegationBrief([{ ...bot, role }], "a")).toContain('"botId":"writer","name":"编辑","role":""');
});
it("limits the directory to this project and excludes the chief", () => {
  const bots = [{ ...bot, projectIds: ["a"] }, { ...bot, isChief: true }];
  expect(chiefDelegationBrief(bots, "b")).not.toContain("writer");
  expect(chiefDelegationBrief(bots, "a")).toContain("writer");
});
