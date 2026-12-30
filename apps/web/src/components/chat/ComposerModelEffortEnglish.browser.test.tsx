import "~/index.css";

import { ProviderDriverKind, ProviderInstanceId, type RuntimeMode } from "@t3tools/contracts";
import { createModelCapabilities } from "@t3tools/shared/model";
import { expect, it } from "vite-plus/test";

import { render } from "../../../test/render";
import { testUiLocale } from "../../../test/uiLocale";
import { ComposerEffortColumn, ComposerPickerFooter } from "./ComposerModelEffort";
import { resolveRuntimeModeOption, runtimeModeOptions } from "./runtimeModeConfig";
import type { TraitsSelectionInput } from "./TraitsPicker";

const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max", "ultrathink", "ultracode"];
const LABELS = ["Minimal", "Low", "Medium", "High", "Extra High", "Max", "Ultrathink", "Ultracode"];

function traits(level: string, speed: boolean): TraitsSelectionInput {
  return {
    provider: ProviderDriverKind.make("acpRegistry"),
    instanceId: ProviderInstanceId.make("test"),
    models: [
      {
        slug: "m",
        name: "M",
        isCustom: false,
        capabilities: createModelCapabilities({
          optionDescriptors: [
            {
              id: "effort",
              label: "Reasoning",
              type: "select",
              role: "reasoning",
              currentValue: level,
              options: LEVELS.map((id, i) => ({ id, label: LABELS[i]! })),
            },
            ...(speed
              ? [{ id: "fastMode", label: "Fast Mode", type: "boolean" as const }]
              : []),
          ],
        }),
      },
    ],
    model: "m",
    modelOptions: [],
    onModelOptionsChange: () => {},
  };
}

/** The docked picker is 292 wide with 8 of padding; the compact one is 304 with none. */
const WIDTHS = [
  { width: 292, padding: 8 },
  { width: 304, padding: 0 },
];

/** Everything that carries words has to sit inside the menu, uncut. */
function cut(menu: HTMLElement) {
  const box = menu.getBoundingClientRect();
  const padding = Number.parseFloat(getComputedStyle(menu).paddingRight);
  return [
    ...menu.querySelectorAll<HTMLElement>(
      ".gx-t, .gx-v, .gx-stage, [data-v9-perm-label], [data-composer-permission-option], [data-picker-speed] button",
    ),
  ]
    .filter((element) => element.getClientRects().length > 0)
    .filter((element) => {
      const rect = element.getBoundingClientRect();
      return (
        // The thumb of the capsule overhangs its ends by design; only its box counts.
        (!element.matches(".gx-stage") && element.scrollWidth > element.clientWidth + 1) ||
        rect.right > box.right - padding + 0.5 ||
        rect.left < box.left + padding - 0.5
      );
    })
    .map((element) => element.textContent || element.className);
}

async function menus(level: string, speed: boolean, mode: RuntimeMode, width: number, pad: number) {
  const container = document.createElement("div");
  document.body.append(container);
  const options = runtimeModeOptions
    .filter((item) => mode === "auto-accept-edits" || item !== "auto-accept-edits")
    .map((item) => resolveRuntimeModeOption(item));
  const view = await render(
    <div
      data-slot="popover-popup"
      data-v9-model-picker-popup=""
      style={{ width, padding: pad, boxSizing: "border-box", transition: "none" }}
    >
      <ComposerEffortColumn traits={traits(level, speed)} />
      <ComposerPickerFooter
        traits={traits(level, speed)}
        runtimeMode={mode}
        runtimeModeOptions={options}
        onRuntimeModeChange={() => {}}
      />
    </div>,
    { container, router: false },
  );
  return view;
}

it("shows every English level and permission in full inside the menu", async () => {
  using _locale = testUiLocale("en");
  const failures: string[] = [];
  for (const { width, padding } of WIDTHS)
    for (const speed of [false, true])
      for (const mode of runtimeModeOptions)
        for (const level of LEVELS) {
          await using view = await menus(level, speed, mode, width, padding);
          const menu = view.container.firstElementChild as HTMLElement;
          for (const text of cut(menu))
            failures.push(`${width} speed=${speed} ${mode} ${level}: ${text}`);
          // The capsule keeps its size.
          expect(menu.querySelector(".gx-ch")!.getBoundingClientRect().width).toBe(168);
        }
  expect([...new Set(failures)]).toEqual([]);
});

it("keeps the Chinese row as it was: name, capsule and level on one line", async () => {
  using _locale = testUiLocale("zh-CN");
  await using view = await menus("high", true, "full-access", 292, 8);
  const tops = [".gx-t", ".gx-stage", ".gx-v"].map((selector) => {
    const rect = view.container.querySelector(selector)!.getBoundingClientRect();
    return Math.round(rect.top + rect.height / 2);
  });
  expect(new Set(tops).size).toBe(1);
  expect(view.container.querySelector("[data-stacked]")).toBeNull();
});
