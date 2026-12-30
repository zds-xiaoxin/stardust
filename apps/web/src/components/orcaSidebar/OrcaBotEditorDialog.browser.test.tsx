import { ConfirmDialogHost } from "../ConfirmDialogHost";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import stylesheet from "~/index.css?inline";

import { render as renderApp } from "../../../test/render";
import { GTProvider } from "gt-react";
import type { ReactElement } from "react";
import zh from "../../i18n/translations/zh.json";

const render = (node: ReactElement) => renderApp(
  <GTProvider locale="zh" translations={{ zh, en: {} } as never}>{node}</GTProvider>,
);
import { AUTHORITY_CHOICES, OrcaBotEditorDialog } from "./OrcaBotEditorDialog";

/** The dialog needs its layout: without it the backdrop sits over the buttons. */
function styled(): Disposable {
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.prepend(style);
  return { [Symbol.dispose]: () => style.remove() };
}

const dialog = () => document.querySelector('[role="dialog"]')!;
const fields = () => dialog().querySelectorAll("input:not([type=hidden]), textarea").length;
const more = () => userEvent.click(page.getByRole("button", { name: "更多", exact: true }));
const save = () => userEvent.click(page.getByRole("button", { name: "保存修改" }));

it("asks for a name, a job and a model; nothing else needs filling in", async () => {
  const onSubmit = vi.fn();
  await page.viewport(1200, 900);
  using _style = styled();
  await using _screen = await render(
    <OrcaBotEditorDialog
      open
      onOpenChange={() => {}}
      initialBot={null}
      projects={[]}
      onSubmit={onSubmit}
    />,
  );
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(fields()).toBe(2);
  expect(dialog().querySelector("[data-assistant-model]")).not.toBeNull();
  await userEvent.fill(page.getByLabelText("名称"), " 视觉总监 ");
  await userEvent.click(page.getByRole("button", { name: "创建助手" }));
  expect(onSubmit).toHaveBeenCalledWith(
    {
      name: "视觉总监",
      avatar: "视",
      accent: "blue",
      role: "",
      soul: "",
      memory: "",
      projectKeys: [],
      keywords: [],
    },
    { modelSelection: null, authority: "", dailyBudgetUsd: null },
  );
});

it("sends what was filled in under 更多 for a new assistant", async () => {
  const onSubmit = vi.fn();
  await page.viewport(1200, 900);
  using _style = styled();
  await using _screen = await render(
    <OrcaBotEditorDialog
      open
      onOpenChange={() => {}}
      initialBot={null}
      projects={[]}
      onSubmit={onSubmit}
    />,
  );
  await userEvent.fill(page.getByLabelText("名称"), "视觉总监");
  await userEvent.fill(page.getByLabelText("负责什么"), "界面和配图");
  await more();
  // No hand-written text to keep, so no 「自定义」 choice.
  expect(page.getByRole("button", { name: "自定义" }).elements()).toHaveLength(0);
  await userEvent.click(page.getByRole("button", { name: AUTHORITY_CHOICES[1]! }));
  await userEvent.fill(page.getByLabelText("一直要遵守的"), "发布前先问我");
  await userEvent.fill(page.getByLabelText("它该记住的"), "喜欢现在的样子");
  await userEvent.fill(page.getByLabelText("每天最多花多少（美元）"), "5");
  await userEvent.fill(page.getByLabelText("标题里带这些词的会话也归它"), "界面，配图");
  // Folding the extra settings away again loses nothing.
  await more();
  await userEvent.click(page.getByRole("button", { name: "创建助手" }));
  expect(onSubmit).toHaveBeenCalledWith(
    {
      name: "视觉总监",
      avatar: "视",
      accent: "blue",
      role: "界面和配图",
      soul: "发布前先问我",
      memory: "喜欢现在的样子",
      projectKeys: [],
      keywords: ["界面", "配图"],
    },
    { modelSelection: null, authority: AUTHORITY_CHOICES[1], dailyBudgetUsd: 5 },
  );
});

// Texts that any trimming, splitting or re-parsing would change.
const local = {
  name: " 发版官 ",
  avatar: "发版官",
  accent: "amber" as const,
  role: "打包 ",
  soul: "先验签\n\n",
  memory: "  别动在用版本",
  projectKeys: ["env:proj"],
  keywords: ["发版、打包", " 上游 "],
};
const custom = "  可改代码、本地提交；\n不发布、不删数据 ";
const server = {
  id: "bot",
  name: "发版官（服务端） ",
  avatar: "版",
  accent: "blue",
  isChief: false,
  role: "服务端职责\n",
  soul: " 服务端守则 ",
  memory: "服务端记忆\n\n",
  modelSelection: null,
  authority: custom,
  dailyBudgetUsd: 0,
  projectIds: ["proj"],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

async function editor() {
  const onSubmit = vi.fn();
  const onSubmitOrg = vi.fn();
  await page.viewport(1200, 900);
  const style = styled();
  const screen = await render(
    <OrcaBotEditorDialog
      open
      onOpenChange={() => {}}
      initialBot={{ id: "bot", createdAt: "2026-01-01T00:00:00.000Z", ...local } as never}
      projects={[]}
      onSubmit={onSubmit}
      orgBot={server as never}
      onSubmitOrg={onSubmitOrg}
    />,
  );
  await expect.element(page.getByRole("button", { name: "保存修改" })).toBeVisible();
  return {
    onSubmit,
    onSubmitOrg,
    async [Symbol.asyncDispose]() {
      await screen[Symbol.asyncDispose]();
      style[Symbol.dispose]();
    },
  };
}

it("opens folded, and saving untouched changes neither copy", async () => {
  await using view = await editor();
  expect(fields()).toBe(2);
  await more();
  await expect.element(page.getByLabelText("一直要遵守的")).toHaveValue(server.soul);
  await save();
  expect(view.onSubmit).toHaveBeenCalledWith(local);
  expect(view.onSubmitOrg).not.toHaveBeenCalled();
});

it("sends only the edited field to the server and leaves the rest byte for byte", async () => {
  await using view = await editor();
  await userEvent.fill(page.getByLabelText("负责什么"), "只管打包");
  await save();
  expect(view.onSubmitOrg).toHaveBeenCalledWith({ role: "只管打包" });
  expect(view.onSubmit).toHaveBeenCalledWith({ ...local, role: "只管打包" });
});

it("keeps a hand-written authority unless a choice is picked on purpose", async () => {
  await using view = await editor();
  await more();
  const own = page.getByRole("button", { name: "自定义" });
  await expect.element(own).toHaveAttribute("aria-pressed", "true");
  await expect.element(page.getByLabelText("自定义的内容")).toHaveValue(custom);
  // Try a choice, then go back: the old text returns exactly.
  await userEvent.click(page.getByRole("button", { name: AUTHORITY_CHOICES[2]! }));
  await expect.element(page.getByText("保存后会替换原来的自定义内容。")).toBeVisible();
  await userEvent.click(own);
  await expect.element(page.getByLabelText("自定义的内容")).toHaveValue(custom);
  await save();
  expect(view.onSubmitOrg).not.toHaveBeenCalled();
});

it("replaces the authority with the picked choice", async () => {
  await using view = await editor();
  await more();
  await userEvent.click(page.getByRole("button", { name: AUTHORITY_CHOICES[0]! }));
  await save();
  expect(view.onSubmitOrg).toHaveBeenCalledWith({ authority: AUTHORITY_CHOICES[0] });
});

it("keeps edits on cancellation and deletes only after explicit confirmation", async () => {
  const onDelete = vi.fn();
  const close = vi.fn();
  await page.viewport(1200, 900);
  using _style = styled();
  await using _screen = await render(
    <>
      <OrcaBotEditorDialog
        open
        onOpenChange={close}
        initialBot={
          {
            id: "bot",
            name: "发版官",
            role: "打包",
            avatar: "发",
            accent: "amber",
            projectKeys: [],
            keywords: [],
            soul: "",
            memory: "",
          } as never
        }
        projects={[]}
        onSubmit={vi.fn()}
        onDelete={onDelete}
      />
      <ConfirmDialogHost />
    </>,
  );
  const editor = page.getByRole("dialog");
  const alert = page.getByRole("alertdialog");
  await userEvent.fill(page.getByLabelText("名称"), "未保存");
  await userEvent.click(editor.getByRole("button", { name: "删除助手" }));
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent).toContain("发版官");
  await userEvent.keyboard("{Enter}");
  expect(onDelete).not.toHaveBeenCalled();
  await userEvent.click(alert.getByRole("button", { name: /取消|Cancel/ }));
  await expect.element(alert).not.toBeInTheDocument();
  expect(close).not.toHaveBeenCalled();
  expect(onDelete).not.toHaveBeenCalled();
  await expect.element(page.getByLabelText("名称")).toHaveValue("未保存");
  await userEvent.click(editor.getByRole("button", { name: "删除助手" }));
  await userEvent.click(alert.getByRole("button", { name: "删除助手" }));
  await vi.waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
  expect(close).toHaveBeenCalledWith(false);
});

const picker = () => document.querySelector("[data-assistant-look-picker]");
const faceShape = () =>
  document.querySelector("[data-assistant-look] svg[data-shape]")!.getAttribute("data-shape");
const changeAvatar = () => userEvent.click(page.getByRole("button", { name: "换头像" }));

it("picks a shape and a colour in place and saves them with the other changes", async () => {
  await using view = await editor();
  expect(picker()).toBeNull();
  const automatic = faceShape();
  await changeAvatar();
  const reset = page.getByRole("button", { name: "恢复默认" });
  await expect.element(reset).toBeDisabled();
  expect(picker()!.querySelectorAll('[role="radio"]')).toHaveLength(19 + 8);
  await userEvent.click(page.getByRole("radio", { name: "水滴" }));
  await userEvent.click(page.getByRole("radio", { name: "石墨" }));
  expect(faceShape()).toBe("drop");
  expect(automatic).not.toBe("drop");
  await expect.element(reset).toBeEnabled();
  await save();
  const look = { shape: "drop", color: "graphite" };
  expect(view.onSubmitOrg).toHaveBeenCalledWith({ look });
  expect(view.onSubmit).toHaveBeenCalledWith({ ...local, look });
});

it("is picked with the keyboard, and going back to automatic sends nothing new", async () => {
  await using view = await editor();
  const automatic = faceShape();
  await changeAvatar();
  const radio = () => document.activeElement as HTMLElement;
  picker()!.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')!.focus();
  await userEvent.keyboard("{End}");
  expect(radio().getAttribute("aria-label")).toBe("爱心");
  expect(faceShape()).toBe("heart");
  await userEvent.keyboard("{ArrowLeft}{ArrowUp}");
  expect(radio().getAttribute("aria-checked")).toBe("true");
  expect(faceShape()).not.toBe("heart");
  await userEvent.click(page.getByRole("button", { name: "恢复默认" }));
  expect(faceShape()).toBe(automatic);
  await save();
  expect(view.onSubmitOrg).not.toHaveBeenCalled();
});

it("sends null when a stored look is reset", async () => {
  const onSubmitOrg = vi.fn();
  await page.viewport(1200, 900);
  using _style = styled();
  await using _screen = await render(
    <OrcaBotEditorDialog
      open
      onOpenChange={() => {}}
      initialBot={{ id: "bot", createdAt: "2026-01-01T00:00:00.000Z", ...local } as never}
      projects={[]}
      onSubmit={vi.fn()}
      orgBot={{ ...server, look: { shape: "drop", color: "blue" } } as never}
      onSubmitOrg={onSubmitOrg}
    />,
  );
  await changeAvatar();
  await userEvent.click(page.getByRole("button", { name: "恢复默认" }));
  await save();
  expect(onSubmitOrg).toHaveBeenCalledWith({ look: null });
});

it("only drafts legacy placeholders on request and leaves unsaved typing intact", async () => {
  using style = styled();
  const pending = Promise.withResolvers<{role:string;soul:string}>();
  const onDraft = vi.fn(() => pending.promise);
  const onSubmitOrg = vi.fn();
  await using screen = await render(
    <OrcaBotEditorDialog open onOpenChange={()=>{}} initialBot={{...local,id:"bot"} as never}
      projects={[]} orgBot={{...server, role:server.name} as never} onSubmit={()=>{}}
      onSubmitOrg={onSubmitOrg} onDraft={onDraft} />
  );
  expect(onDraft).not.toHaveBeenCalled();
  await userEvent.click(page.getByRole("button",{name:"帮我写"}));
  await userEvent.fill(page.getByLabelText("负责什么"),"手动改写");
  pending.resolve({role:"建议职责",soul:"建议方式"});
  await pending.promise;
  await save();
  expect(onSubmitOrg).toHaveBeenCalledWith({role:"手动改写"});
});
