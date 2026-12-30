import { useWorkdeskCopy } from "./useWorkdeskCopy";
import type { OrgBot } from "@t3tools/contracts";
import { useState } from "react";

import { useOrcaBotStore } from "../orcaSidebar/orcaBotStore";
import { prettyModelSlug } from "../organization/orgLogic";
import { AssistantSettingsDialog } from "./AssistantSettingsDialog";
import { LiveAssistantAvatar } from "./AssistantAvatar";

/**
 * The top bar over a Bot's own conversation: 「(星) 星尘总管家 Opus 5.5 · 设定」.
 * 设定 opens the Bot's existing settings dialog.
 */
export function WorkdeskBotHeader({
  bot,
  model,
  desk = false,
}: {
  readonly desk?: boolean;
  readonly bot: OrgBot;
  /** Current conversation model. Only fall back to the assistant preset when absent. */
  readonly model: string | null;
}) {
  const { text: uiText, name: assistantDisplayName } = useWorkdeskCopy();
  const [editing, setEditing] = useState(false);
  const slug = desk ? null : (model ?? bot.modelSelection?.model ?? null);
  return (
    <div
      data-workdesk-bot-header={bot.id}
      className="flex min-w-0 flex-1 items-center gap-2 [-webkit-app-region:no-drag]"
    >
      <LiveAssistantAvatar bot={bot} size={24} />
      <span className="min-w-0 max-w-[55%] shrink-0 truncate text-sm font-semibold text-foreground">{assistantDisplayName(bot)}</span>
      <span className="flex min-w-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
        {!desk ? (
          <button
            data-workdesk-open-tasks=""
            type="button"
            className="cursor-pointer hover:text-foreground"
            onClick={() =>
              useOrcaBotStore.getState().setActivePanel({ kind: "chief", botId: bot.id })
            }
          >
            {uiText("Tasks")}
          </button>
        ) : null}
        {slug ? <span className="truncate" data-workdesk-bot-model="">{prettyModelSlug(slug)}</span> : null}
        {slug ? <span aria-hidden>·</span> : null}
        <button
          type="button"
          data-workdesk-bot-settings=""
          onClick={() => setEditing(true)}
          className="cursor-pointer hover:underline"
          style={{ color: "var(--stardust-accent,#6d5ce8)" }}
        >
          {uiText("Configure assistant")}
        </button>
      </span>
      {editing ? (
        <AssistantSettingsDialog
          key={bot.id}
          bot={bot}
          onClose={() => setEditing(false)}
          onDeleted={() => useOrcaBotStore.getState().setActivePanel(null)}
        />
      ) : null}
    </div>
  );
}
