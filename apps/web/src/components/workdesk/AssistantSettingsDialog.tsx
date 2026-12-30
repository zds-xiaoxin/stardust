import { parseScopedThreadKey } from "@t3tools/client-runtime/environment";
import type { OrgBot } from "@t3tools/contracts";

import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { usePrimaryEnvironmentId } from "../../state/environments";
import { useOrgCommands } from "../../state/organization";
import { OrcaBotEditorDialog } from "../orcaSidebar/OrcaBotEditorDialog";
import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { toastManager } from "../ui/toast";
import { isAssistantTask } from "./assistantUse";
import { useWorkdeskCopy } from "./useWorkdeskCopy";
import { legacyBotOf } from "./useWorkdesk";
import { isWorking } from "./workdeskLogic";
import { useWorkdeskStore } from "./workdeskStore";

/** An existing assistant's settings, with saving and deleting. Its chat and the team page share it. */
export function AssistantSettingsDialog({
  bot,
  onClose,
  onDeleted,
}: {
  readonly bot: OrgBot;
  readonly onClose: () => void;
  readonly onDeleted?: () => void;
}) {
  const { locale, text: uiText, choose: deskText } = useWorkdeskCopy();
  const projects = useProjects();
  const threads = useVisibleThreadShells();
  const environmentId = usePrimaryEnvironmentId();
  const commands = useOrgCommands();
  const localBots = useOrcaBotStore((state) => state.bots);
  const updateLocalBot = useOrcaBotStore((state) => state.updateBot);
  const deleteLocalBot = useOrcaBotStore((state) => state.deleteBot);
  return (
    <OrcaBotEditorDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      initialBot={legacyBotOf(bot, localBots)}
      projects={projects}
      orgBot={bot}
      onSubmit={(input) => updateLocalBot(bot.id, input)}
      onDraft={() => commands.draftBot({botId: bot.id, language: locale, applyOnCreate: false})}
      onSubmitOrg={(patch) => {
        void commands
          .upsertBot({ ...bot, ...patch, updatedAt: new Date().toISOString() })
          .then((result) => {
            if (!result.ok) {
              toastManager.add({
                type: "error",
                title: uiText("Could not save assistant settings to the server"),
                description: result.message,
              });
            }
          });
      }}
      onDelete={
        bot.isChief
          ? undefined
          : async () => {
              const local = localBots.find((b) => b.id === bot.id);
              const refs = [
                useWorkdeskStore.getState().botThreads[bot.id],
                ...[local?.primaryThreadKey, ...(local?.threadKeys ?? [])].map((k) =>
                  k ? parseScopedThreadKey(k) : null,
                ),
              ].filter((ref) => !ref || !threads.some(
                (thread) => thread.id === ref.threadId && thread.environmentId === ref.environmentId && isAssistantTask(thread),
              ));
              if (refs.some((r) => r && r.environmentId !== environmentId)) {
                toastManager.add({ type: "error", title: deskText("请先核实其他环境中的助手会话。", "Check this assistant’s conversations in other environments first.") });
                return;
              }
              if (
                threads.some(
                  (t) =>
                    refs.some(
                      (r) => r?.threadId === t.id && r.environmentId === t.environmentId,
                    ) && isWorking(t),
                )
              ) {
                toastManager.add({
                  type: "error",
                  title: deskText("助手还有正在运行的会话", "This assistant is still working"),
                  description: deskText("请等它结束或先停止，再删除助手。", "Wait for the conversation to finish or stop it before deleting the assistant."),
                });
                return;
              }
              const result = await commands.deleteBot(
                bot.id,
                refs.flatMap((r) => (r ? [r.threadId] : [])),
              );
              if (!result.ok) {
                toastManager.add({
                  type: "error",
                  title: deskText("暂不能删除助手", "Cannot delete this assistant yet"),
                  description: deskText("请先检查是否还有运行中或待回答的任务，再确认服务连接。", "Check for running tasks or unanswered questions, then check your connection."),
                });
                return;
              }
              deleteLocalBot(bot.id);
              useWorkdeskStore.setState((state) => {
                const botThreads = { ...state.botThreads };
                delete botThreads[bot.id];
                return {
                  botThreads,
                  teamBotId: state.teamBotId === bot.id ? null : state.teamBotId,
                };
              });
              onDeleted?.();
            }
      }
    />
  );
}
