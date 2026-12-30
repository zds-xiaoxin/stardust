import { useWorkdeskCopy } from "../workdesk/useWorkdeskCopy";
import { readLocalApi } from "../../localApi";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { ModelSelection, OrgBot, OrgBotDraft, OrgBotLook } from "@t3tools/contracts";
import { ChevronRight, PencilIcon } from "lucide-react";
import { useRef, useState } from "react";
import { OrgModelChip } from "../organization/OrgDispatch";
import { AssistantAvatar } from "../workdesk/AssistantAvatar";
import { lookColors } from "../workdesk/assistantLooks";
import { AssistantLookPicker } from "../workdesk/AssistantLookPicker";
import { sidebarAvatarAppearance } from "../workdesk/SidebarAssistantAvatar";
import { Button } from "../ui/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "../ui/collapsible";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { cn } from "../../lib/utils";
import { lookCopy } from "../../i18n/assistantLookCopy";
import type { BotAccent, OrcaBot } from "./orcaBotLogic";
import type { NewBotInput } from "./orcaBotStore";

export function botAccentClasses(accent: BotAccent): string {
  switch (accent) {
    case "amber":
      return "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/25";
    case "emerald":
      return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/25";
    case "violet":
      return "bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/25";
    case "rose":
      return "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/25";
    default:
      return "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/25";
  }
}

/** Stands in for the server copy while a new assistant has none; only the model chip reads it. */
const NEW_ORG_BOT: OrgBot = {
  id: "",
  name: "新助手",
  avatar: "",
  accent: "blue",
  isChief: false,
  role: "",
  soul: "",
  memory: "",
  modelSelection: null,
  authority: "",
  dailyBudgetUsd: null,
  projectIds: [],
  createdAt: "",
  updatedAt: "",
};

/** What the server keeps for a Bot and this dialog can change. */
export interface OrgBotSettings {
  readonly modelSelection: ModelSelection | null;
  readonly authority: string;
  readonly dailyBudgetUsd: number | null;
}

/** Only what was changed: a field left alone keeps the server's text, byte for byte. */
export type OrgBotSettingsPatch = Partial<
  OrgBotSettings & {
    readonly name: string;
    readonly role: string;
    readonly soul: string;
    readonly memory: string;
    /** null goes back to the automatic look. */
    readonly look: OrgBotLook | null;
  }
>;

/** Written into the authority text as is. They are what the assistant is asked, not a lock. */
export const AUTHORITY_CHOICES: readonly string[] = [
  "放手做，发布和删除前问我",
  "每一步都先问我",
  "只看不改",
];

export function OrcaBotEditorDialog({
  open,
  onOpenChange,
  initialBot,
  projects,
  onSubmit,
  onDelete,
  orgBot,
  onDraft,
  onSubmitOrg,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialBot: OrcaBot | null;
  readonly projects: readonly EnvironmentProject[];
  /** `org` comes with a new assistant only, for the server copy the caller creates. */
  readonly onSubmit: (input: NewBotInput, org?: OrgBotSettings) => void;
  readonly onDelete?: (() => void) | undefined;
  /** The server's copy of this Bot; adds model, authority and budget to the form. */
  readonly orgBot?: OrgBot | null;
  readonly onDraft?: () => Promise<OrgBotDraft | null>;
  readonly onSubmitOrg?: (patch: OrgBotSettingsPatch) => void;
}) {
  const { choose } = useWorkdeskCopy();
  // What the form opened with. The server's text wins: it is what the assistant runs with.
  const [start] = useState(() => {
    const text = orgBot ?? initialBot;
    return {
      name: text?.name ?? "",
      role: text?.role ?? "",
      soul: text?.soul ?? "",
      memory: text?.memory ?? "",
      modelSelection: orgBot?.modelSelection ?? null,
      authority: orgBot?.authority ?? "",
      budgetText: orgBot?.dailyBudgetUsd == null ? "" : String(orgBot.dailyBudgetUsd),
      keywordsText: (initialBot?.keywords ?? []).join("，"),
      // The server's copy wins even when it has none: another device may have reset it.
      look: (orgBot ? orgBot.look : initialBot?.look) ?? null,
    };
  });
  const [modelSelection, setModelSelection] = useState<ModelSelection | null>(start.modelSelection);
  const ownAuthority =
    start.authority.trim() !== "" && !AUTHORITY_CHOICES.includes(start.authority);
  // null picks the written-by-hand text.
  const [choice, setChoice] = useState<string | null>(ownAuthority ? null : start.authority);
  const [customAuthority, setCustomAuthority] = useState(start.authority);
  const authority = choice ?? customAuthority;
  const [budgetText, setBudgetText] = useState(start.budgetText);
  const [name, setName] = useState(start.name);
  const [role, setRole] = useState(start.role);
  const [soul, setSoul] = useState(start.soul);
  const [memory, setMemory] = useState(start.memory);
  const [keywordsText, setKeywordsText] = useState(start.keywordsText);
  const [projectKeys, setProjectKeys] = useState<string[]>([...(initialBot?.projectKeys ?? [])]);
  const [drafting, setDrafting] = useState(false);
  const editedText = useRef(false);
  const canDraft = onDraft && orgBot && !orgBot.isChief && name === start.name && soul === start.soul &&
    (!start.role.trim() || start.role.trim() === start.name.trim()) && role === start.role;
  const fillDraft = async () => {
    if (!canDraft || drafting) return;
    editedText.current = false;
    setDrafting(true);
    const draft = await onDraft();
    setDrafting(false);
    if (!draft || editedText.current) return;
    setRole(draft.role);
    if (!start.soul.trim()) setSoul(draft.soul);
  };
  const [more, setMore] = useState(false);
  const [look, setLook] = useState<OrgBotLook | null>(start.look);
  const [picking, setPicking] = useState(false);
  const face = {
    id: initialBot?.id ?? "",
    isChief: orgBot?.isChief ?? initialBot?.isChief ?? false,
    name,
    ...(look ? { look } : {}),
  };
  const [shape, light] = sidebarAvatarAppearance(face);

  const liveProjects = projects.filter((project) => project.archivedAt == null);
  // Model, authority and budget live on the server: a new assistant sends them along.
  const serverFields = orgBot != null || initialBot === null;

  const toggleProject = (projectKey: string) => {
    setProjectKeys((prev) =>
      prev.includes(projectKey) ? prev.filter((k) => k !== projectKey) : [...prev, projectKey],
    );
  };

  const handleSave = () => {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const keywords =
      initialBot && keywordsText === start.keywordsText
        ? [...initialBot.keywords]
        : keywordsText
            .split(/[,，、\n]+/)
            .map((item) => item.trim())
            .filter(Boolean);
    const budget = Number.parseFloat(budgetText);
    const dailyBudgetUsd = Number.isFinite(budget) && budget > 0 ? budget : null;
    // Both copies only take the fields that were edited; the rest stay exactly as each had them.
    const lookChanged = look?.shape !== start.look?.shape || look?.color !== start.look?.color;
    const edited = {
      ...(lookChanged ? { look } : {}),
      ...(name !== start.name ? { name: trimmedName } : {}),
      ...(role !== start.role ? { role } : {}),
      ...(soul !== start.soul ? { soul } : {}),
      ...(memory !== start.memory ? { memory } : {}),
    };
    if (initialBot) {
      onSubmit({
        name: initialBot.name,
        avatar: initialBot.avatar,
        accent: initialBot.accent,
        role: initialBot.role,
        soul: initialBot.soul,
        memory: initialBot.memory,
        ...edited,
        projectKeys,
        keywords,
      });
    } else {
      onSubmit(
        {
          name: trimmedName,
          avatar: trimmedName.slice(0, 1),
          accent: "blue",
          role,
          soul,
          memory,
          projectKeys,
          keywords,
          ...(look ? { look } : {}),
        },
        { modelSelection, authority: authority.trim(), dailyBudgetUsd },
      );
    }
    if (orgBot && onSubmitOrg) {
      const patch: OrgBotSettingsPatch = {
        ...edited,
        ...(modelSelection !== start.modelSelection ? { modelSelection } : {}),
        ...(authority !== start.authority ? { authority: authority.trim() } : {}),
        ...(budgetText !== start.budgetText ? { dailyBudgetUsd } : {}),
      };
      if (Object.keys(patch).length > 0) onSubmitOrg(patch);
    }
    onOpenChange(false);
  };

  const chip = (selected: boolean) =>
    cn(
      "cursor-pointer rounded-md border px-2.5 py-1 text-xs transition-colors",
      selected
        ? "border-foreground/50 bg-accent font-medium text-foreground"
        : "border-border bg-background text-muted-foreground hover:text-foreground",
    );
  const label = "block text-xs text-muted-foreground";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-[420px]" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{initialBot ? choose("编辑助手", "Edit assistant") : choose("新建助手", "New assistant")}</DialogTitle>
          {initialBot ? null : (
            <DialogDescription>{choose("给一类长期的活找个固定负责人。", "Assign recurring work to a dedicated assistant.")}</DialogDescription>
          )}
        </DialogHeader>

        <DialogPanel
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            if (!(event.target instanceof HTMLInputElement)) return;
            event.preventDefault();
            handleSave();
          }}
        >
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-assistant-look=""
              aria-label={choose(lookCopy.change[0], lookCopy.change[1])}
              aria-expanded={picking}
              onClick={() => setPicking((open) => !open)}
              className="relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <AssistantAvatar bot={face} size={34} />
              <span className="absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full border border-border bg-popover text-muted-foreground">
                <PencilIcon aria-hidden className="size-2.5" />
              </span>
            </button>
            <Input
              aria-label={choose("名称", "Name")}
              className="min-w-0 flex-1"
              value={name}
              onChange={(e) => { editedText.current = true; setName(e.target.value); }}
              placeholder={choose("起个名字，例如：视觉总监", "Name, e.g. Art director")}
              autoFocus
            />
          </div>
          {picking ? (
            <AssistantLookPicker
              shape={shape}
              color={lookColors.find((item) => item.light === light)?.id ?? ""}
              automatic={look === null}
              onPick={setLook}
              onReset={() => setLook(null)}
            />
          ) : null}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="assistant-role" className={label}>
                {choose("负责什么", "Responsibilities")}
              </label>
              {canDraft ? (
                <Button type="button" size="sm" variant="ghost" className="h-5 text-xs" disabled={drafting} onClick={fillDraft}>
                  {drafting ? choose("正在写…", "Drafting…") : choose("帮我写", "Draft for me")}
                </Button>
              ) : null}
            </div>
            <Input
              id="assistant-role"
              value={role}
              onChange={(e) => { editedText.current = true; setRole(e.target.value); }}
              placeholder={choose("例如：做界面和配图", "For example, design screens and illustrations")}
            />
          </div>
          {serverFields ? (
            <div data-assistant-model="" className="flex items-center justify-between gap-3">
              <span className={label}>{choose("用哪个模型", "Model")}</span>
              <OrgModelChip
                bot={{
                  ...(orgBot ?? NEW_ORG_BOT),
                  modelSelection: null,
                }}
                value={modelSelection}
                onChange={setModelSelection}
                compact
              />
            </div>
          ) : null}

          <Collapsible open={more} onOpenChange={setMore}>
            <CollapsibleTrigger
              data-assistant-more=""
              className="flex cursor-pointer items-center gap-0.5 rounded-sm text-xs text-muted-foreground hover:text-foreground"
            >
              {choose("更多", "More")}
              <ChevronRight
                aria-hidden
                className={cn("size-3.5 transition-transform", more && "rotate-90")}
              />
            </CollapsibleTrigger>
            <CollapsiblePanel>
              <div className="space-y-3 pt-3">
                {serverFields ? (
                  <div className="space-y-1.5">
                    <span id="assistant-authority" className={label}>
                      {choose("让它做到哪一步", "Permissions")}
                    </span>
                    <div
                      role="group"
                      aria-labelledby="assistant-authority"
                      className="flex flex-wrap gap-1.5"
                    >
                      {AUTHORITY_CHOICES.map((item) => (
                        <button
                          key={choose(item, ["Work independently, ask before publishing or deleting", "Ask before each step", "Read only"][AUTHORITY_CHOICES.indexOf(item)] ?? item)}
                          type="button"
                          aria-pressed={choice === item}
                          onClick={() => setChoice(choice === item ? "" : item)}
                          className={chip(choice === item)}
                        >
                          {choose(item, ["Work independently, ask before publishing or deleting", "Ask before each step", "Read only"][AUTHORITY_CHOICES.indexOf(item)] ?? item)}
                        </button>
                      ))}
                      {ownAuthority ? (
                        <button
                          type="button"
                          aria-pressed={choice === null}
                          onClick={() => setChoice(null)}
                          className={chip(choice === null)}
                        >
                          {choose("自定义", "Custom")}
                        </button>
                      ) : null}
                    </div>
                    {ownAuthority && choice === null ? (
                      <Textarea
                        aria-label={choose("自定义的内容", "Custom instructions")}
                        value={customAuthority}
                        onChange={(e) => setCustomAuthority(e.target.value)}
                        rows={2}
                      />
                    ) : null}
                    {ownAuthority && choice !== null ? (
                      <p className={label}>{choose("保存后会替换原来的自定义内容。", "Saving replaces the existing instructions.")}</p>
                    ) : null}
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label htmlFor="assistant-soul" className={label}>
                    {choose("一直要遵守的", "Instructions")}
                  </label>
                  <Textarea
                    id="assistant-soul"
                    value={soul}
                    onChange={(e) => { editedText.current = true; setSoul(e.target.value); }}
                    rows={2}
                    placeholder={choose("例如：发布前先停下问我", "For example, ask me before publishing")}
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="assistant-memory" className={label}>
                    {choose("它该记住的", "Memory")}
                  </label>
                  <Textarea
                    id="assistant-memory"
                    value={memory}
                    onChange={(e) => setMemory(e.target.value)}
                    rows={2}
                    placeholder={choose("例如：常用的文件夹、喜欢的风格", "For example, favorite folders or styles")}
                  />
                </div>

                {serverFields ? (
                  <div className="space-y-1">
                    <label htmlFor="assistant-budget" className={label}>
                      {choose("每天最多花多少（美元）", "Daily limit (USD)")}
                    </label>
                    <Input
                      id="assistant-budget"
                      inputMode="decimal"
                      value={budgetText}
                      onChange={(e) => setBudgetText(e.target.value.replace(/[^0-9.]/g, ""))}
                      placeholder={choose("不填就不限", "Leave blank for no limit")}
                    />
                  </div>
                ) : null}

                {liveProjects.length > 0 ? (
                  <div className="space-y-1.5">
                    <span className={label}>{choose("归它管的项目", "Projects")}</span>
                    <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                      {liveProjects.map((project) => {
                        const key = scopedProjectKey(
                          scopeProjectRef(project.environmentId, project.id),
                        );
                        const selected = projectKeys.includes(key);
                        return (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleProject(key)}
                            className={chip(selected)}
                          >
                            {project.title === "No project" ? choose("无项目", "No project") : project.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-1">
                  <label htmlFor="assistant-keywords" className={label}>
                    {choose("标题里带这些词的会话也归它", "Also assign conversations with these words in the title")}
                  </label>
                  <Input
                    id="assistant-keywords"
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    placeholder={choose("用逗号隔开，例如：发版，打包", "Separate with commas, e.g. release, build")}
                  />
                </div>
              </div>
            </CollapsiblePanel>
          </Collapsible>
        </DialogPanel>

        <DialogFooter className="sm:justify-between">
          {initialBot && onDelete ? (
            <Button
              type="button"
              size="sm"
              variant="destructive-outline"
              onClick={async () => {
                const confirmed = await readLocalApi()?.dialogs.confirm(
                  choose(`删除助手“${initialBot.name}”？\n助手设定、记忆和预算会删除。会话和任务保留，已有定时任务仍按原配置执行。运行中的助手不能删除。`, `Delete “${initialBot.name}”? Its settings, memory and budget will be deleted. Conversations and tasks will remain. Scheduled tasks keep their current settings. Running assistants cannot be deleted.`),
                  { variant: "destructive", confirmLabel: choose("删除助手", "Delete assistant") },
                );
                if (!confirmed) return;
                onDelete();
                onOpenChange(false);
              }}
            >
              {choose("删除助手", "Delete assistant")}
            </Button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              {choose("取消", "Cancel")}
            </Button>
            <Button type="button" size="sm" disabled={!name.trim()} onClick={handleSave}>
              {initialBot ? choose("保存修改", "Save changes") : choose("创建助手", "Create assistant")}
            </Button>
          </div>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
