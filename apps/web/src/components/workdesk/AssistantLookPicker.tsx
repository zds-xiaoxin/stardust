import type { OrgBotLook } from "@t3tools/contracts";
import type { KeyboardEvent, ReactNode } from "react";

import { lookColorNames, lookCopy, lookShapeNames } from "../../i18n/assistantLookCopy";
import { cn } from "../../lib/utils";
import { lookColors, lookShapes } from "./assistantLooks";
import { SidebarAssistantAvatar } from "./SidebarAssistantAvatar";
import { useWorkdeskCopy } from "./useWorkdeskCopy";

const COLUMNS = 10;

/** Arrows move and pick, as in any radio group; Tab enters and leaves the group once. */
function moveWithArrows(event: KeyboardEvent<HTMLDivElement>) {
  const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
  const at = radios.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const step =
    event.key === "ArrowRight"
      ? 1
      : event.key === "ArrowLeft"
        ? -1
        : event.key === "ArrowDown"
          ? COLUMNS
          : event.key === "ArrowUp"
            ? -COLUMNS
            : null;
  const next =
    event.key === "Home"
      ? radios[0]
      : event.key === "End"
        ? radios.at(-1)
        : step === null
          ? undefined
          : radios[at + step];
  if (step !== null || event.key === "Home" || event.key === "End") event.preventDefault();
  if (!next) return;
  next.focus();
  next.click();
}

function Choice(props: {
  readonly selected: boolean;
  readonly label: string;
  readonly className: string;
  readonly onPick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      aria-label={props.label}
      tabIndex={props.selected ? 0 : -1}
      onClick={props.onPick}
      className={cn(
        "grid aspect-square cursor-pointer place-items-center border-2 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        props.selected ? "border-foreground" : "border-transparent",
        props.className,
      )}
    >
      {props.children}
    </button>
  );
}

/** The shape and colour rows that open under the avatar in the assistant's settings. */
export function AssistantLookPicker({
  shape,
  color,
  automatic,
  onPick,
  onReset,
}: {
  /** What the avatar shows now, picked or not. */
  readonly shape: string;
  readonly color: string;
  readonly automatic: boolean;
  readonly onPick: (look: OrgBotLook) => void;
  readonly onReset: () => void;
}) {
  const { choose: pick } = useWorkdeskCopy();
  const choose = (...words: readonly [string, string]) => pick(words[0], words[1]);
  const label = "text-xs text-muted-foreground";
  return (
    <div data-assistant-look-picker="" className="rounded-xl border border-border px-2 py-2">
      <div className="flex items-center justify-between px-0.5 pb-1">
        <span id="assistant-look-shape" className={label}>
          {choose(...lookCopy.shape)}
        </span>
        <button
          type="button"
          data-assistant-look-reset=""
          disabled={automatic}
          onClick={onReset}
          className="cursor-pointer rounded-sm text-xs disabled:cursor-default disabled:text-muted-foreground disabled:opacity-50"
          style={automatic ? undefined : { color: "var(--stardust-accent,#6d5ce8)" }}
        >
          {choose(...lookCopy.reset)}
        </button>
      </div>
      <div
        role="radiogroup"
        aria-labelledby="assistant-look-shape"
        className="grid grid-cols-10 gap-0.5"
        onKeyDown={moveWithArrows}
      >
        {lookShapes.map((item) => (
          <Choice
            key={item}
            selected={item === shape}
            label={choose(...lookShapeNames[item])}
            className="rounded-lg hover:bg-accent aria-checked:bg-accent"
            onPick={() => onPick({ shape: item, color })}
          >
            <SidebarAssistantAvatar
              bot={{ id: "", isChief: false, look: { shape: item, color } }}
              size={24}
            />
          </Choice>
        ))}
      </div>
      <div id="assistant-look-color" className={cn(label, "px-0.5 pt-2 pb-1")}>
        {choose(...lookCopy.color)}
      </div>
      <div
        role="radiogroup"
        aria-labelledby="assistant-look-color"
        className="grid grid-cols-8 justify-items-center"
        onKeyDown={moveWithArrows}
      >
        {lookColors.map((item) => (
          <Choice
            key={item.id}
            selected={item.id === color}
            label={choose(...lookColorNames[item.id])}
            className="size-[30px] rounded-full"
            onPick={() => onPick({ shape, color: item.id })}
          >
            <span
              className="size-5 rounded-full"
              style={{ background: `light-dark(${item.light}, ${item.dark})` }}
            />
          </Choice>
        ))}
      </div>
    </div>
  );
}
