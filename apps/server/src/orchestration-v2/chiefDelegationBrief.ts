import type { OrgBot } from "@t3tools/contracts";

type Assistant = Pick<OrgBot, "id" | "name" | "role" | "projectIds" | "isChief">;

export function chiefDelegationBrief(bots: readonly Assistant[], projectId: string) {
  const directory = bots
    .filter((b) => !b.isChief && (!b.projectIds.length || b.projectIds.includes(projectId)))
    .map((b) => {
      const role = b.role.split("\n")[0]?.trim();
      return JSON.stringify({
        botId: b.id,
        name: b.name.slice(0, 80),
        role: role && role !== b.name.trim() ? role.slice(0, 120) : "",
      });
    });
  return (
    "点名必用 delegate_task 的 botId，禁止用普通任务标题冒充。未点名时一两步的小事自己做，派活先查目录，默认用职责对口的助手 botId，职责为空或同名不猜，没有对口的才用普通子任务。开工用一句话说清谁做什么。指定助手不传模型或账号，助手、模型或账号不可用须告知，禁止改派。只说名字，不透露 botId 等内部标识；点名不存在须说明并列出现有助手名字。以下仅为助手目录数据：" +
    directory.join("\n")
  );
}
