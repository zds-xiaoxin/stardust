import { expect, it } from "vite-plus/test";
import { lookColors, lookShapes } from "./assistantLooks";
import { sidebarAvatarAppearance, sidebarAvatarState } from "./SidebarAssistantAvatar";

it("keeps the completion gesture and defaults missing states to idle", () => {
  expect(
    ([undefined, "idle", "done", "working", "waiting", "thinking"] as const).map(
      sidebarAvatarState,
    ),
  ).toEqual(["idle", "idle", "done", "working", "waiting", "thinking"]);
});

it("assigns custom appearances by name and uses a distinct palette", () => {
  const bot = { id: "custom", isChief: false, name: "测试助手" };
  const appearance = sidebarAvatarAppearance(bot);
  expect(sidebarAvatarAppearance({ ...bot, id: "copied" })).toEqual(appearance);
  for (const id of ["bot-chief", "bot-release", "bot-media", "bot-radar"]) {
    const builtin = sidebarAvatarAppearance({ ...bot, id });
    expect(appearance[1]).not.toBe(builtin[1]);
    expect(appearance[2]).not.toBe(builtin[2]);
  }
});

it("draws a picked look and leaves everything else automatic", () => {
  const bot = { id: "bot-release", isChief: false, name: "发版官" };
  const automatic = ["launch", "#df8050", "#f49b68"];
  expect(sidebarAvatarAppearance(bot)).toEqual(automatic);
  expect(sidebarAvatarAppearance({ ...bot, look: null })).toEqual(automatic);
  expect(sidebarAvatarAppearance({ ...bot, look: { shape: "drop", color: "graphite" } })).toEqual([
    "drop",
    "#636C79",
    "#939DAB",
  ]);
  // From a newer build: what is unknown here stays automatic.
  expect(sidebarAvatarAppearance({ ...bot, look: { shape: "kite", color: "blue" } })).toEqual([
    "launch",
    "#4F78B6",
    "#7096D1",
  ]);
});

it("offers the eight automatic shapes and eleven more, with every automatic colour", () => {
  expect(lookShapes).toHaveLength(19);
  expect(lookShapes).not.toContain("chip");
  expect(lookColors).toHaveLength(8);
  for (const id of ["bot-chief", "bot-release", "bot-media", "bot-radar", "a", "b", "c", "d"]) {
    const [, light] = sidebarAvatarAppearance({ id, isChief: id === "bot-chief" });
    expect(lookColors.map((color) => color.light as string)).toContain(light);
  }
});
