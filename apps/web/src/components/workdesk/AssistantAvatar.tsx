import type { OrgBot } from "@t3tools/contracts";
import { useMemo } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useVisibleThreadShells } from "../../state/entities";
import { useOrgSnapshot } from "../../state/organization";
import { assistantMascotStates, type MascotState } from "./assistantMascotState";
import { useBotThreadOwners } from "./useWorkdesk";
import { SidebarAssistantAvatar } from "./SidebarAssistantAvatar";

type BotIdentity = Pick<OrgBot, "id" | "isChief" | "look"> & {
  readonly name?: string | undefined;
};

export function useAssistantMascotStates() {
  const { snapshot } = useOrgSnapshot();
  const threads = useVisibleThreadShells();
  const owners = useBotThreadOwners();
  const minute = useNowMinute();
  return useMemo(
    () => assistantMascotStates(snapshot, threads, owners, Date.parse(minute + ":00Z")),
    [snapshot, threads, owners, minute],
  );
}

interface AvatarProps {
  readonly bot: BotIdentity;
  readonly size?: number;
}

export function LiveAssistantAvatar(props: AvatarProps) {
  const states = useAssistantMascotStates();
  const { snapshot } = useOrgSnapshot();
  // Some callers only know the chief's id; the picked look is on the stored Bot.
  const look = props.bot.look ?? snapshot.bots.find((bot) => bot.id === props.bot.id)?.look;
  const bot = look ? { ...props.bot, look } : props.bot;
  return <AssistantAvatar {...props} bot={bot} state={states.get(bot.id)} />;
}

export function AssistantAvatar({
  bot,
  state = "idle",
  size = 32,
}: AvatarProps & { readonly state?: MascotState | undefined }) {
  return <SidebarAssistantAvatar bot={bot} state={state} size={size} />;
}
