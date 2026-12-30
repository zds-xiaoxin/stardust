/* oxlint-disable shadcn/no-unknown-classes -- The slider is styled by the local galaxyEffort.css stylesheet. */
import { LightbulbIcon } from "~/components/stardust-icons";
import { createPortal } from "react-dom";
import { isElectron } from "../../env";
import { useEffect, useState, useRef, type CSSProperties, type PointerEvent } from "react";
import { readUiLocale } from "~/i18n";
import { useUiText } from "~/i18n/useUiText";
import { useRenderedAppearance } from "../../hooks/useTheme";
import type { CosmicEffortOption } from "./CosmicEffortSlider";
import {
  GALAXY_EFFORT_LABELS,
  galaxyEffortStops,
  namedGalaxyEffortLevel,
} from "./galaxyEffortLevels";
import { bindEffortFace, GalaxyEffortFace } from "./GalaxyEffortFace";
import "./galaxyEffort.css";
import { MOTION } from "../../lib/workbenchMotion";

/** Half the 24px capsule: where the thumb's centre sits at either end. */
export const effortThumbInset = 12;

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * 推理: a 168×24 capsule with 星宝 as the thumb (DESIGN.md 推理条). The fill runs from deep to
 * bright violet with two layers of slowly drifting stars and a soft diagonal sheen about every
 * 2.6s; on a level change 星宝 springs to the new stop and blinks. Everything moves with
 * transform and opacity only, and all of it stands still under prefers-reduced-motion.
 */
export function GalaxyEffortSlider({
  options,
  value,
  disabled,
  onChange,
}: {
  options: readonly CosmicEffortOption[];
  value: string | undefined;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const ui = useUiText();
  const appearance = useRenderedAppearance();
  const foundIndex = options.findIndex((option) => option.id === value);
  const index = Math.max(
    0,
    foundIndex < 0 ? options.findIndex((option) => option.isDefault) : foundIndex,
  );
  const choice = options[index];
  const stops = galaxyEffortStops(options);
  const level = stops[index] ?? 0;
  const namedLevel = namedGalaxyEffortLevel(choice?.id);
  const text = choice
    ? ui(namedLevel === undefined ? choice.label : GALAXY_EFFORT_LABELS[namedLevel]!)
    : "";
  const label = ui("Reasoning effort");
  const stage = useRef<HTMLDivElement>(null);
  const previousChoice = useRef(choice?.id);
  const dragBounds = useRef<DOMRect | null>(null);
  const position = options.length > 5 ? index / (options.length - 1) : level / 4;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- poses 星宝's face for the selected level
  useEffect(() => {
    if (!stage.current || dragBounds.current) return;
    bindEffortFace(stage.current)(position);
  }, [position]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one blink as 星宝 lands on a new level
  useEffect(() => {
    const changed = previousChoice.current !== choice?.id;
    previousChoice.current = choice?.id;
    if (!changed || !stage.current || reducedMotion()) return;
    const blinks = [...stage.current.querySelectorAll<SVGGElement>("[data-eye]")].map((eye) =>
      eye.animate(
        [
          { transform: "scaleY(1)" },
          { transform: "scaleY(0.1)", offset: 0.5 },
          { transform: "scaleY(1)" },
        ],
        { duration: 200, delay: 280, easing: MOTION.ease.standard },
      ),
    );
    return () => {
      for (const blink of blinks) blink.cancel();
    };
  }, [choice?.id]);

  function select(next: number) {
    const option = options[Math.min(options.length - 1, Math.max(0, next))];
    if (option && option.id !== value) onChange(option.id);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const rect = dragBounds.current;
    if (!rect) return;
    const pointerRatio =
      (event.clientX - rect.left - effortThumbInset) /
      Math.max(1, rect.width - 2 * effortThumbInset);
    const ratio = Math.min((stops.at(-1) ?? 4) / 4, Math.max((stops[0] ?? 0) / 4, pointerRatio));
    const target = 4 * ratio;
    // While held, 星宝 follows the pointer between stops; on release it springs to the level.
    event.currentTarget.style.setProperty("--gx-pos", String(ratio));
    bindEffortFace(event.currentTarget)(ratio);
    const next =
      options.length > 5
        ? Math.round(ratio * (options.length - 1))
        : stops.reduce(
            (nearest, stop, i) =>
              Math.abs(stop - target) < Math.abs(stops[nearest]! - target) ? i : nearest,
            index,
          );
    select(next);
  }

  return (
    <div
      className="gx"
      data-mode={appearance}
      data-lv={level}
      // Chinese words fit beside the capsule; longer ones take their own line above it.
      data-stacked={readUiLocale() === "zh-CN" ? undefined : ""}
    >
      <div className="gx-row">
        <span className="gx-t">
          <LightbulbIcon className="gx-ico" strokeWidth={1.9} aria-hidden />
          {ui("Reasoning")}
        </span>
        <div
          ref={stage}
          className="gx-stage"
          style={
            {
              "--gx-stop": position,
              "--gx-level": level,
              "--gx-inset": `${effortThumbInset}px`,
            } as CSSProperties
          }
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={label}
          aria-disabled={disabled || undefined}
          aria-valuemin={0}
          aria-valuemax={options.length - 1}
          aria-valuenow={index}
          aria-valuetext={text}
          data-effort-row
          data-effort-slider
          onKeyDown={(event) => {
            if (disabled || event.altKey || event.ctrlKey || event.metaKey) return;
            const next =
              event.key === "ArrowRight" || event.key === "ArrowUp"
                ? index + 1
                : event.key === "ArrowLeft" || event.key === "ArrowDown"
                  ? index - 1
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? options.length - 1
                      : null;
            if (next === null) return;
            event.preventDefault();
            event.stopPropagation();
            select(next);
          }}
          onPointerDown={(event) => {
            if (disabled || !event.isPrimary || event.button !== 0) return;
            event.currentTarget.focus({ preventScroll: true });
            dragBounds.current = event.currentTarget.getBoundingClientRect();
            event.currentTarget.dataset.dragging = "";
            event.currentTarget.setPointerCapture(event.pointerId);
            move(event);
          }}
          onPointerMove={(event) => {
            if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) move(event);
          }}
          onLostPointerCapture={(event) => {
            delete event.currentTarget.dataset.dragging;
            dragBounds.current = null;
            event.currentTarget.style.removeProperty("--gx-pos");
            bindEffortFace(event.currentTarget)(position);
          }}
        >
          <EffortArtwork />
        </div>
        <b className="gx-v">{text}</b>
      </div>
    </div>
  );
}

function EffortArtwork() {
  return (
    <>
      <div className="gx-ch" aria-hidden>
        <div className="gx-fill">
          <span className="gx-stars" data-layer="far" />
          <span className="gx-stars" data-layer="near" />
          <span className="gx-sheen" />
        </div>
        <div className="gx-rest" />
      </div>
      <div className="gx-thumb" aria-hidden>
        <div className="gx-mascot">
          <GalaxyEffortFace />
        </div>
      </div>
    </>
  );
}

// A fresh Metal cache compiles the star layers synchronously on their first draw.
// Draw just the artwork once after startup, without focus, providers or slider events.
let artworkPainted = false;
export function IdleEffortArtwork({ open }: { open: boolean }) {
  const [painting, setPainting] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mount the transient paint surface only for the idle callback
  useEffect(() => {
    if (open) artworkPainted = true;
    if (artworkPainted || !isElectron || !window.requestIdleCallback) return;
    let idle: number | undefined;
    const delay = window.setTimeout(() => {
      idle = window.requestIdleCallback(() => {
        if (artworkPainted || document.hidden) return;
        artworkPainted = true;
        setPainting(true);
      });
    }, 2000);
    return () => {
      window.clearTimeout(delay);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [open]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- discard the animated layers after the first paint
  useEffect(() => {
    if (!painting) return;
    const timer = window.setTimeout(() => setPainting(false), 350);
    return () => window.clearTimeout(timer);
  }, [painting]);
  if (!painting || open) return null;
  return createPortal(
    <div
      inert
      aria-hidden
      className="gx"
      style={{
        position: "fixed",
        top: "50%",
        left: "50%",
        opacity: 0.001,
        pointerEvents: "none",
        willChange: "transform, opacity",
        zIndex: 100,
      }}
    >
      <div
        className="gx-stage"
        style={{ "--gx-stop": 0.75, "--gx-inset": effortThumbInset + "px" } as CSSProperties}
      >
        <EffortArtwork />
      </div>
    </div>,
    document.body,
  );
}
