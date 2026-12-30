import type { OrgBot } from "@t3tools/contracts";
import type { CSSProperties } from "react";
import { isLookShape, lookColorOf, shapes } from "./assistantLooks";
import { mascotId, type MascotState } from "./assistantMascotState";
import "./sidebarAssistantAvatar.css";

const identities = {
  xingbao: ["crown", "#8271e6", "#a492ff"],
  fabanguan: ["launch", "#df8050", "#f49b68"],
  zhubian: ["page", "#d66888", "#f086a7"],
  xunjian: ["radar", "#399885", "#64c4ad"],
} as const;

const customShapes = ["star", "sq", "circ", "hex"] as const;
const customColors = [
  ["#4F78B6", "#7096D1"],
  ["#7D893D", "#9AA956"],
  ["#887064", "#A98D7F"],
] as const;

type Bot = Pick<OrgBot, "id" | "isChief" | "look"> & { readonly name?: string | undefined };

/** What the assistant looks like when nothing was picked. */
function automaticAppearance(bot: Bot) {
  const id = mascotId(bot);
  if (id !== "default") return identities[id];

  let hash = 2166136261;
  for (const character of (bot.name || bot.id).normalize("NFC")) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  }
  const key = hash >>> 0;
  const shape = customShapes[key % customShapes.length]!;
  const [light, dark] = customColors[Math.floor(key / customShapes.length) % customColors.length]!;
  return [shape, light, dark] as const;
}

/** A shape or colour this build does not know falls back to the automatic one. */
export function sidebarAvatarAppearance(bot: Bot) {
  const [shape, light, dark] = automaticAppearance(bot);
  const picked = bot.look;
  const color = picked && lookColorOf(picked.color);
  return [
    picked && isLookShape(picked.shape) ? picked.shape : shape,
    color ? color.light : light,
    color ? color.dark : dark,
  ] as const;
}

export function sidebarAvatarState(state: MascotState | "thinking" = "idle") {
  return state;
}

export function SidebarAssistantAvatar({
  bot,
  state,
  size,
}: {
  bot: Bot;
  size?: number | undefined;
  state?: MascotState | "thinking" | undefined;
}) {
  const [shape, light, dark] = sidebarAvatarAppearance(bot);
  const face = shapes[shape];
  const native = "ex" in face;
  const { d, ey, dx } = face;
  const x = native ? face.ex : 16;
  const width = native ? 10 : 3.4;
  const height = native ? 21.5 : 7.8;
  return (
    <span
      aria-hidden="true"
      className="sidebar-assistant-avatar"
      data-assistant-mascot={mascotId(bot)}
      data-assistant-mascot-state={sidebarAvatarState(state)}
      style={
        {
          "--avatar-light": light,
          "--avatar-dark": dark,
          "--sz": size === undefined ? undefined : size + "px",
        } as CSSProperties
      }
    >
      <svg viewBox="0 0 32 32" data-assistant-mascot-visible="" data-shape={shape}>
        <circle className="ring" cx="16" cy="16" r="14.6" />
        <g data-crew-pose="">
          <g transform={native ? "scale(.32)" : undefined}>
            <path className="body" d={d} />
            <g className="f">
              {[-1, 1].map((dir) => (
                <g className={dir === -1 ? "e l" : "e r"} key={dir}>
                  <rect
                    x={x + dir * dx - width / 2}
                    y={ey - height / 2}
                    width={width}
                    height={height}
                    rx={width / 2}
                  />
                </g>
              ))}
              <circle className="d3" cx={x} cy={ey} r={width / 2} />
            </g>
          </g>
        </g>
      </svg>
      <span className="badge" />
    </span>
  );
}
