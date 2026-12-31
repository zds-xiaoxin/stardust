import { usageSurface } from "~/lib/documentSurface";
import { UsageSegments } from "./UsageSegments";
import { Toggle } from "../ui/toggle-group";
import { useLocale } from "gt-react";
import { useAtomValue } from "@effect/atom-react";
import { AuthProvidersManageScope, type ProviderInstanceId } from "@t3tools/contracts";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  Clock3Icon,
  GaugeIcon,
  RefreshCwIcon,
  SlidersHorizontalIcon,
  ZapIcon,
} from "~/components/stardust-icons";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useNavigate, useParams } from "@tanstack/react-router";
import { resolveThreadProviderStack } from "@t3tools/client-runtime/state/models";
import { useQuietThreadShell } from "../../state/entities";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { resolveThreadRouteTarget } from "../../threadRoutes";
import { useComposerQuotaSources } from "../chat/composerQuotaSource";
import { readUiLocale, uiText as copy } from "~/i18n";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { Switch } from "../ui/switch";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  DEFAULT_QUOTA_PREFERENCES,
  QUOTA_PREFERENCES_KEY,
  QUOTA_TOPBAR_FRESH_MS,
  QUOTA_TOPBAR_REFRESH_MS,
  QUOTA_CAPSULE_MAX,
  isQuotaLow,
  quotaCapsuleBadges,
  quotaCapsuleHeadline,
  quotaCapsuleLayout,
  QuotaPreferencesSchema,
  createQuotaAccountsSelector,
  reconcileQuotaPreferences,
  pinnedQuotaIdentity,
  quotaPins,
  quotaShownIds,
  quotaInstanceEnvironment,
  quotaState,
  quotaWindow,
  sortQuotaAccounts,
  chatGptUsageLink,
  type QuotaAccount,
  type QuotaPreferences,
  type QuotaProfileMigration,
} from "./quotaTopbarModel";
import styles from "./quotaTopbar.module.css";
import { ensureLocalApi } from "../../localApi";
import { QuotaCapsuleChip } from "./QuotaCapsule";
import { useLiteGlassActive } from "../../liteGlassActive";
import { useStableCallback } from "../../hooks/useStableCallback";
import { quotaPlanLabel, quotaWindowLabel } from "./usageQuotaPresentation";
import { formatUsd, orgUsageSummary } from "../organization/orgLogic";
import { useOrgPrefs, useOrgSnapshot } from "../../state/organization";

function windowName(window: NonNullable<ReturnType<typeof quotaWindow>>, compact = false) {
  if (window.id === "3p-weekly") return copy("Claude/GPT shared · wk");
  if (window.kind === "weekly" && /^(weekly|week)$/i.test(window.label))
    return copy(compact ? "wk" : "Weekly");
  if (window.kind === "monthly" && /^(monthly|month)$/i.test(window.label))
    return copy(compact ? "mo" : "Monthly");
  if (
    window.kind === "session" &&
    window.windowDurationMins &&
    /^(session|5h|5 hours?|five hour)$/i.test(window.label)
  )
    return readUiLocale() === "zh-CN"
      ? `${window.windowDurationMins / 60}H`
      : copy("{count}h", { count: window.windowDurationMins / 60 });
  const label = quotaWindowLabel(window.label, readUiLocale() === "zh-CN");
  return readUiLocale() === "zh-CN"
    ? label.replace(/(?<!\d)5\s*(?:h\b|\u5c0f\u65f6)/i, "5H")
    : label;
}
function NameTip({ account }: { readonly account: QuotaAccount }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<strong />}>{account.title}</TooltipTrigger>
      <TooltipPopup side="top">{fullName(account)}</TooltipPopup>
    </Tooltip>
  );
}
/** The name shown for a login, with its driver after it when they differ. */
function fullName(account: QuotaAccount) {
  return account.title === account.label ? account.label : `${account.title} · ${account.label}`;
}
function antigravityNotice(account: QuotaAccount) {
  if (account.driver !== "antigravity") return undefined;
  const message = account.limits?.unavailable?.message;
  if (!message || readUiLocale() !== "zh-CN") return message;
  const version = message.match(/^Update Antigravity to ([\d.]+) or newer/);
  if (version) return `请将 Antigravity 更新至 ${version[1]} 或更高版本以查看额度。`;
  if (message.startsWith("Sign in with Google"))
    return "请先登录 Google 账号以查看 Antigravity 额度。";
  return "无法读取 Antigravity 额度，请刷新服务状态后重试。";
}

function stateLabel(state: ReturnType<typeof quotaState>["state"]) {
  return state === "unknown"
    ? copy("Quota unavailable")
    : state === "reset"
      ? copy("Refresh due")
      : state === "stale"
        ? copy("Cached")
        : "";
}
/** When a window resets, as a plain time ("今天 02:20 重置"); countdowns live on the limits page. */
function resetLabel(window: ReturnType<typeof quotaWindow>, now: number, bare = false) {
  const reset = Date.parse(window?.resetsAt ?? "");
  if (!Number.isFinite(reset) || reset <= now) return "";
  const at = new Date(reset);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const days = Math.floor((at.getTime() - today.getTime()) / 86_400_000);
  const locale = readUiLocale();
  const time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
  const day =
    days === 0
      ? copy("Today")
      : days === 1
        ? copy("Tomorrow")
        : days < 7
          ? at.toLocaleDateString(locale, { weekday: "short" })
          : at.toLocaleDateString(locale, { month: "numeric", day: "numeric" });
  return bare ? `${day} ${time}` : copy("Resets {day} {time}", { day, time });
}
type QuotaWindowRow = NonNullable<ReturnType<typeof quotaWindow>>;
/** Splits "Gemini · 本周" into a group and a window so shared pools read as small groups. */
function windowParts(window: QuotaWindowRow) {
  if (window.id === "3p-weekly") return { group: copy("Claude/GPT shared"), name: copy("Weekly") };
  const name = windowName(window);
  const at = name.lastIndexOf(" · ");
  return at > 0 ? { group: name.slice(0, at), name: name.slice(at + 3) } : { group: "", name };
}
function groupedWindows(windows: readonly QuotaWindowRow[]) {
  const groups = new Map<string, Array<{ window: QuotaWindowRow; name: string }>>();
  for (const window of windows) {
    const { group, name } = windowParts(window);
    groups.set(group, [...(groups.get(group) ?? []), { window, name }]);
  }
  const order = (w: QuotaWindowRow) => (w.kind === "session" ? 0 : w.kind === "weekly" ? 1 : 2);
  return [...groups].map(([group, rows]) => ({
    group,
    rows: rows.toSorted((a, b) => order(a.window) - order(b.window)),
  }));
}
function latestStamp(accounts: readonly QuotaAccount[]) {
  const checked = Math.max(...accounts.map((a) => Date.parse(a.limits?.checkedAt ?? "") || 0), 0);
  return checked
    ? new Date(checked).toLocaleString(readUiLocale(), {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
}
function QuotaIcon({
  account,
  remaining,
  dim = false,
}: {
  readonly account: QuotaAccount;
  readonly remaining: number | null;
  readonly dim?: boolean;
}) {
  return (
    <span
      className={styles["quota-ring"]}
      data-dim={dim || undefined}
      data-driver={account.driver}
      data-remaining={remaining ?? undefined}
      data-apple-low={remaining !== null && remaining <= 30 ? "" : undefined}
      style={{ "--quota-progress": `${remaining ?? 0}%` } as CSSProperties}
    >
      <ProviderInstanceIcon
        driverKind={account.driver}
        displayName={account.title}
        className="size-5"
        iconClassName="size-3.5"
      />
    </span>
  );
}
function workdeskWindowName(window: QuotaWindowRow, compact = false) {
  if (readUiLocale() === "zh-CN") {
    if (
      window.kind === "weekly" &&
      (/^(weekly|week)$/i.test(window.label) || window.label === copy("Weekly"))
    )
      return copy(compact ? "Weekly left" : "Weekly");
    if (window.kind === "session" && /^(session|5h|5 hours?|five hour)$/i.test(window.label))
      return compact || window.windowDurationMins === 300
        ? windowName(window, true)
        : copy("Current window");
  }
  return windowName(window, compact);
}

function WorkdeskQuotaDetail({
  account,
  modelLabel,
  fast,
  now,
  refreshing,
  refresh,
  showAll,
  showUsage,
}: {
  readonly account: QuotaAccount;
  readonly modelLabel: string | undefined;
  readonly fast: boolean;
  readonly now: number;
  readonly refreshing: boolean;
  readonly refresh: () => void;
  readonly showAll: () => void;
  readonly showUsage: () => void;
}) {
  const windows =
    account.limits?.unavailable?.reason === "unsupported"
      ? []
      : (account.limits?.windows ?? []).toSorted(
          (a, b) => Number(b.kind === "weekly") - Number(a.kind === "weekly"),
        );
  const note = !account.connected
    ? copy("Offline · showing cached data")
    : account.failed
      ? copy("Probe failed; showing cached data")
      : "";
  const stamp = latestStamp([account]);
  return (
    <div data-workdesk-quota-detail={account.id} className={styles["workdesk-detail"]}>
      <div className="flex items-center gap-2 border-b border-border/70 pb-2.5">
        <ProviderInstanceIcon
          driverKind={account.driver}
          displayName={account.title}
          className="size-5 shrink-0"
        />
        <PopoverTitle className="min-w-0 truncate" title={fullName(account)}>
          {account.title}
        </PopoverTitle>
        {modelLabel ? (
          <span className="min-w-0 truncate text-xs text-muted-foreground" title={modelLabel}>
            {modelLabel}
          </span>
        ) : null}
        <Button
          variant="ghost-muted"
          className="ml-auto shrink-0"
          size="icon-sm"
          disabled={refreshing}
          aria-label={copy("Refresh quotas")}
          onClick={refresh}
        >
          <RefreshCwIcon className={refreshing ? "motion-safe:animate-spin" : undefined} />
        </Button>
      </div>
      {fast ? (
        <p
          data-quota-fast=""
          className="mt-2.5 flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
        >
          <ZapIcon className="size-3 fill-current" aria-hidden />
          {copy("Fast mode uses more quota")}
        </p>
      ) : null}
      <div className={styles["workdesk-windows"]}>
        {windows.map((window) => {
          const { remaining, state } = quotaState(account, window, now);
          const value = state === "reset" ? null : remaining;
          const reset = resetLabel(window, now);
          return (
            <div key={window.kind + ":" + window.id} data-quota-window={window.kind}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{workdeskWindowName(window)}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {value !== null ? (
                    <>
                      {state === "stale" ? stateLabel(state) : copy("Left")}{" "}
                      <strong className="ml-1 text-sm font-semibold text-foreground tabular-nums">
                        {value}%
                      </strong>
                    </>
                  ) : (
                    stateLabel(state)
                  )}
                </span>
              </div>
              {value !== null ? (
                <div
                  className={styles["workdesk-track"]}
                  data-low={(state === "current" && isQuotaLow(value)) || undefined}
                  aria-hidden
                >
                  <i style={{ width: value + "%" }} />
                </div>
              ) : null}
              {reset ? (
                <span className="text-xs text-muted-foreground" data-quota-reset-line="">
                  {reset}
                </span>
              ) : null}
            </div>
          );
        })}
        {!windows.length ? <p>{antigravityNotice(account) ?? copy("Quota unavailable")}</p> : null}
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      <div className="mb-2.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{stamp ? copy("Updated ") + stamp : null}</span>
        <button
          type="button"
          className="cursor-pointer rounded px-1.5 py-1 hover:bg-accent hover:text-foreground"
          onClick={showAll}
        >
          {copy("All accounts")}
        </button>
      </div>
      <button
        type="button"
        data-workdesk-full-usage=""
        onClick={showUsage}
        className="flex w-full cursor-pointer items-center gap-2 border-t border-border/70 pt-3 text-[13px] hover:text-muted-foreground"
      >
        <GaugeIcon className="size-4" aria-hidden />
        {copy("Full usage")}
        <ChevronRightIcon className="ml-auto size-3.5" aria-hidden />
      </button>
    </div>
  );
}

/** The popup's open spring (apple.css, 180ms) plus a frame; deferred work starts after it settles. */
const QUOTA_OPEN_SETTLE_MS = 200;
function placeQuotaPopupOrigin(
  popup: HTMLElement | null,
  host: HTMLElement | null,
  origin: HTMLElement | null,
): boolean {
  const width = popup?.offsetWidth ?? 0;
  if (!popup || !host || !origin || !width) return false;
  // Measure the unscaled positioner wrapper so mid-transition scale() never shifts originX.
  const posRect = popup.parentElement?.getBoundingClientRect();
  const hostRect = host.getBoundingClientRect();
  const isPositioned =
    posRect !== undefined && posRect.width > 0 && (posRect.left > 0 || posRect.top > 0);
  const popLeft = isPositioned ? posRect.left : Math.max(0, hostRect.right - width);
  const originRect = origin.getBoundingClientRect();
  const x = Math.max(24, Math.min(width - 24, originRect.left + originRect.width / 2 - popLeft));
  popup.style.setProperty("transform-origin", `${Math.round(x)}px -16px`);
  return true;
}

export interface QuotaBotUsage {
  readonly overnight: number;
  readonly botsToday: number;
  readonly budget: number | null;
  readonly rows: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly usd: number;
  }>;
}

/** The small settings area at the foot of the popover: one switch per row, hints on hover. */
export interface QuotaRules {
  /** Null while no organization is live: the rule has nothing to pause yet. */
  readonly pauseLowPriority: boolean | null;
  readonly onPauseLowPriority: (value: boolean) => void;
}

/** 「Bot 今日 $4.9 / $10」: the one-line total shown on the folded 谁在用 header. */
export function quotaBotsTotal(bots: QuotaBotUsage): string {
  return bots.budget !== null
    ? `Bot 今日 ${formatUsd(bots.botsToday)} / ${formatUsd(bots.budget)}`
    : `Bot 今日 ${formatUsd(bots.botsToday)}`;
}

/** 「谁在用（今天）」, folded by default: the user's own spend apart from each Bot's, and the Bot budget. */
function QuotaBotsSection({ bots }: { readonly bots: QuotaBotUsage }) {
  const [expanded, setExpanded] = useState(false);
  const share = bots.budget ? Math.min(100, (bots.botsToday / bots.budget) * 100) : null;
  return (
    <section
      aria-label="谁在用（今天）"
      className={styles["quota-bots"]}
      data-quota-bots-section=""
    >
      <button
        type="button"
        className={styles["quota-bots-head"]}
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <ChevronRightIcon aria-hidden className={styles["quota-bots-chevron"]} />
        <span className={styles["quota-bots-title"]}>谁在用（今天）</span>
        <span className={styles["quota-bots-total"]} data-quota-bots-total="">
          {quotaBotsTotal(bots)}
        </span>
      </button>
      {expanded ? (
        <div className={styles["quota-bots-body"]}>
          <ul className={styles["quota-bots-rows"]}>
            {bots.rows.map((row) => (
              <li key={row.id}>
                <span>{row.label}</span>
                <span>{formatUsd(row.usd)}</span>
              </li>
            ))}
          </ul>
          {bots.budget !== null && share !== null ? (
            <div className={styles["quota-bots-budget"]}>
              <span>Bot 预算</span>
              <span className={styles["quota-bots-bar"]} aria-hidden>
                <i style={{ width: `${share}%` }} data-low={share >= 80 || undefined} />
              </span>
              <span>
                {formatUsd(bots.botsToday)} / {formatUsd(bots.budget)}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function QuotaRuleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  readonly label: string;
  readonly hint: string;
  readonly checked: boolean;
  readonly onChange: (value: boolean) => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<label className={styles["quota-rule"]} data-quota-rule="" />}>
        <span>{label}</span>
        <Switch
          aria-label={label}
          checked={checked}
          onCheckedChange={(next) => onChange(Boolean(next))}
        />
      </TooltipTrigger>
      <TooltipPopup side="top">{hint}</TooltipPopup>
    </Tooltip>
  );
}

function QuotaRulesSection({ rules }: { readonly rules: QuotaRules }) {
  if (rules.pauseLowPriority === null) return null;
  return (
    <section aria-label="额度规则" className={styles["quota-rules"]} data-quota-rules="">
      {rules.pauseLowPriority !== null ? (
        <QuotaRuleRow
          label="快用完时先暂停低优先级职责"
          hint="额度快用完时，先暂停低优先级的职责，再来问你。"
          checked={rules.pauseLowPriority}
          onChange={rules.onPauseLowPriority}
        />
      ) : null}
    </section>
  );
}

export function QuotaTopbarView({
  accounts: reportedAccounts,
  now,
  preferences,
  onPreferences,
  onRefresh,
  refreshing = false,
  onUsage,
  onOpenChange,
  current = null,
  modelLabel,
  fast = false,
  bots = null,
  rules = null,
  variant = "header",
}: {
  readonly accounts: readonly QuotaAccount[];
  readonly now: number;
  readonly preferences: QuotaPreferences;
  readonly onPreferences: (preferences: QuotaPreferences) => void;
  readonly onRefresh: (automatic: boolean) => void;
  readonly refreshing?: boolean;
  readonly onUsage: () => void;
  readonly onOpenChange?: (open: boolean) => void;
  /** The open thread's provider instance, whose login is shown first while following is on. */
  readonly current?: { readonly environmentId: string; readonly instanceId: string } | null;
  readonly modelLabel?: string | undefined;
  readonly fast?: boolean | undefined;
  /** What Bots spent: the 「夜间」 segment and the popover's 「谁在用」 and Bot budget. */
  readonly bots?: QuotaBotUsage | null;
  /** The low-priority pause rule, when available. */
  readonly rules?: QuotaRules | null;
  /** The workbench has a single login and its remaining quota. The regular header keeps its pins. */
  readonly variant?: "header" | "workdesk";
}) {
  const workdesk = variant === "workdesk";
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"overview" | "all" | "settings">("overview");
  // Which top-bar chip opened the panel (for aria-expanded); rows no longer collapse.
  const [expanded, setExpanded] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  // V9: the panel grows out of (and shrinks back into) whichever chip or button opened it.
  const topbarRef = useRef<HTMLDivElement>(null);
  const originRef = useRef<HTMLElement | null>(null);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const attachPopup = useCallback((popup: HTMLDivElement | null) => {
    popupRef.current = popup;
    const release = usageSurface(popup);
    return () => {
      popupRef.current = null;
      release?.();
    };
  }, []);
  // V11 smoothness: the automatic quota probe re-renders provider state app-wide, so it starts
  // only after the 180ms open spring instead of competing with it for frames.
  const refreshTimerRef = useRef<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the deferred open-refresh timeout on unmount
  useEffect(
    () => () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    },
    [],
  );
  const applyTransformOrigin = (originEl?: HTMLElement | null): boolean =>
    placeQuotaPopupOrigin(
      popupRef.current,
      topbarRef.current ?? anchorRef.current,
      originEl ?? originRef.current ?? anchorRef.current ?? topbarRef.current,
    );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the popup DOM node's transform-origin on the opening chip before the open transition paints
  useLayoutEffect(() => {
    if (!open) return;
    // The portal can mount (and get its width) a frame after `open` flips; retry briefly.
    let frame = 0;
    const retry = { left: 6 };
    const place = () => {
      const synced = placeQuotaPopupOrigin(
        popupRef.current,
        topbarRef.current ?? anchorRef.current,
        originRef.current ?? anchorRef.current ?? topbarRef.current,
      );
      if (!synced && retry.left > 0) {
        retry.left -= 1;
        frame = requestAnimationFrame(place);
      }
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const accounts = reportedAccounts.map((account) => pinnedQuotaIdentity(account, preferences));
  const pins = quotaPins(preferences, accounts);
  const shown = quotaShownIds(preferences, accounts, current);
  const sorted = sortQuotaAccounts(
    shown.ids.flatMap((id) => accounts.find((a) => a.id === id) ?? []),
    preferences,
    now,
    shown.followedId,
  );
  // The pinned accounts side by side, the open thread's login first.
  const selected = sorted.slice(0, QUOTA_CAPSULE_MAX);
  // The panel is about the account whose ring opened it.
  const compact =
    workdesk && view === "overview"
      ? (selected.find((account) => account.id === expanded) ?? selected[0])
      : undefined;
  const followsModel = compact?.id === shown.followedId;
  const fastBadge = workdesk && fast && selected[0]?.id === shown.followedId;
  const fastHint = copy("Fast mode uses more quota");
  const layout = quotaCapsuleLayout(selected.length);
  const badges = quotaCapsuleBadges(selected, accounts);
  const lite = useLiteGlassActive();
  const update = (patch: Partial<QuotaPreferences>) => onPreferences({ ...preferences, ...patch });
  const choose = (id: string, checked: boolean) => {
    if (checked && pins.length >= 4) {
      setFeedback(copy("Unpin an item before adding a fifth."));
      return;
    }
    setFeedback("");
    update({ pins: checked ? [...pins, id] : pins.filter((pin) => pin !== id), pinsEdited: true });
  };
  const move = (id: string, delta: number) => {
    const next = [...pins],
      index = next.indexOf(id),
      target = index + delta;
    if (index < 0 || target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    update({ pins: next, pinsEdited: true, sortByRemaining: false });
  };
  const scheduleRefresh = () => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      onRefresh(true);
    }, QUOTA_OPEN_SETTLE_MS);
  };
  const show = (id: string | null, from: HTMLElement | null) => {
    originRef.current = from;
    if (open && expanded === id) {
      applyTransformOrigin(from);
      setOpen(false);
      onOpenChange?.(false);
      return;
    }
    setView("overview");
    setExpanded(id);
    if (open) {
      applyTransformOrigin(from);
      return;
    }
    setOpen(true);
    onOpenChange?.(true);
    scheduleRefresh();
  };
  const title = copy("Quotas");
  const displayAccounts =
    view === "all" ? sortQuotaAccounts(accounts, preferences, now, shown.followedId) : selected;
  const selectedWindows = selected.map((account) => quotaWindow(account, preferences));
  const windowLabels = [
    ...new Set(selectedWindows.flatMap((window) => (window ? [windowName(window)] : []))),
  ];
  const sharedWindow = windowLabels.length === 1 ? windowLabels[0] : null;
  const remainingLabel = sharedWindow
    ? copy("{window} remaining", { window: sharedWindow })
    : copy("Remaining quota");
  return (
    <div
      ref={topbarRef}
      className={styles["quota-topbar"]}
      data-quota-topbar=""
      data-variant={workdesk ? "workdesk" : undefined}
      data-names={preferences.showNames}
      data-has-chips={selected.length > 0 || undefined}
    >
      {workdesk && selected.length > 0 ? null : (
        <button
          type="button"
          className={styles["quota-summary"]}
          onClick={(event) => show(null, event.currentTarget)}
        >
          {remainingLabel}
        </button>
      )}
      <div
        className={styles["quota-chips"]}
        data-quota-segments={workdesk ? selected.length : undefined}
      >
        {selected.map((account) => {
          const window = quotaWindow(account, preferences),
            status =
              layout === "num"
                ? quotaCapsuleHeadline(account, preferences, now)
                : quotaState(account, window, now);
          const checkedAt = Date.parse(account.limits?.checkedAt ?? "");
          const readTime =
            (status.state === "stale" || status.state === "reset") && Number.isFinite(checkedAt)
              ? ` ${new Date(checkedAt).toLocaleTimeString(readUiLocale(), { hour: "2-digit", minute: "2-digit" })}`
              : "";
          // One short line: 「Claude 81 号 · 本周 · 剩 23%」. Name, window and state are each said
          // once; the panel behind the click has the plan and reset time.
          const usageLink = chatGptUsageLink(account);
          const stateText = usageLink ? copy("View usage") : stateLabel(status.state);
          const fastChip = fastBadge && account.id === shown.followedId;
          const label = [
            account.title,
            fastChip ? fastHint : "",
            window ? windowParts(window).name : "",
            stateText ? `${stateText}${readTime}` : "",
            status.remaining === null || (workdesk && status.state === "reset")
              ? ""
              : copy("{remaining}% left", { remaining: status.remaining }),
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <Tooltip key={account.id}>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    className={styles["quota-chip"]}
                    data-quota-id={account.id}
                    data-current={account.id === shown.followedId || undefined}
                    data-stale={status.state !== "current" || undefined}
                    aria-label={label}
                    aria-expanded={open && expanded === account.id}
                    onPointerDown={(event) => {
                      if (open) event.stopPropagation();
                    }}
                    onClick={(event) => {
                      if (usageLink) void ensureLocalApi().shell.openExternal(usageLink);
                      else show(account.id, event.currentTarget);
                    }}
                  />
                }
              >
                <QuotaCapsuleChip
                  account={account}
                  layout={layout}
                  preferences={preferences}
                  now={now}
                  badge={badges.get(account.id)}
                  fast={fastChip}
                  tagged={sharedWindow === null}
                  keepAfterReset={!workdesk}
                />
              </TooltipTrigger>
              <TooltipPopup side="bottom">{label}</TooltipPopup>
            </Tooltip>
          );
        })}
      </div>
      {!workdesk && bots && bots.overnight > 0 ? (
        <button
          type="button"
          className={styles["quota-bots-chip"]}
          data-quota-bots=""
          aria-label={`夜间 Bot 用量 ${formatUsd(bots.overnight)}`}
          onClick={(event) => show(null, event.currentTarget)}
        >
          <Clock3Icon aria-hidden />
          夜间 {formatUsd(bots.overnight)}
        </button>
      ) : null}
      <Popover
        open={open}
        onOpenChange={(next, eventDetails) => {
          if (
            !next &&
            eventDetails.reason === "outside-press" &&
            eventDetails.event?.target instanceof Node &&
            topbarRef.current?.contains(eventDetails.event.target)
          ) {
            eventDetails.cancel();
            return;
          }
          if (!next) {
            applyTransformOrigin();
          }
          setOpen(next);
          onOpenChange?.(next);
          if (next) {
            setView("overview");
            setFeedback("");
            scheduleRefresh();
          }
        }}
      >
        <PopoverTrigger
          render={
            <Button
              ref={anchorRef}
              variant="ghost-muted"
              size="icon"
              aria-label={copy("View quotas")}
              onClick={(event) => {
                originRef.current = event.currentTarget;
              }}
            />
          }
        >
          {pins.length ? <ChevronDownIcon /> : <GaugeIcon />}
        </PopoverTrigger>
        <PopoverPopup
          ref={attachPopup}
          anchor={topbarRef}
          initialFocus={popupRef}
          sideOffset={8}
          data-usage-portal
          data-liquid-quota-popup=""
          className={compact ? styles["workdesk-popup"] : undefined}
          // Lite glass: the panel spans the right panel, from the capsule's left edge.
          align={lite && workdesk ? "start" : "end"}
          width="lg"
          padding="default"
          keepMounted
          touchBackdrop
        >
          {compact ? (
            <WorkdeskQuotaDetail
              account={compact}
              modelLabel={followsModel ? modelLabel : undefined}
              fast={fastBadge}
              now={now}
              refreshing={refreshing}
              refresh={() => onRefresh(false)}
              showAll={() => setView("all")}
              showUsage={() => {
                setOpen(false);
                onOpenChange?.(false);
                onUsage();
              }}
            />
          ) : (
            <div className={styles["quota-panel"]}>
              <div className={styles["quota-panel-heading"]}>
                {view !== "overview" ? (
                  <Button
                    variant="ghost-muted"
                    size="icon-sm"
                    aria-label={copy("Back to quotas")}
                    onClick={() => {
                      setView("overview");
                      setFeedback("");
                    }}
                  >
                    <ArrowLeftIcon />
                  </Button>
                ) : null}
                <div className={styles["quota-heading-copy"]}>
                  <PopoverTitle>
                    {view === "settings"
                      ? copy("Pinned quotas")
                      : view === "all"
                        ? copy("All quotas")
                        : title}
                  </PopoverTitle>
                  <p>
                    {view === "settings"
                      ? copy("Choose accounts, windows and order")
                      : copy("Remaining · resets")}
                  </p>
                </div>
                {view === "settings" ? (
                  <span className={styles["quota-counter"]}>{pins.length} / 4</span>
                ) : (
                  <div className={styles["quota-heading-actions"]}>
                    <Button
                      variant="ghost-muted"
                      size="icon-sm"
                      disabled={refreshing}
                      aria-label={copy("Refresh quotas")}
                      onClick={() => onRefresh(false)}
                    >
                      <RefreshCwIcon />
                    </Button>
                    <button
                      type="button"
                      className={styles["quota-done-btn"]}
                      onClick={() => {
                        applyTransformOrigin();
                        setOpen(false);
                        onOpenChange?.(false);
                      }}
                    >
                      {copy("Finish setup")}
                    </button>
                  </div>
                )}
              </div>
              {view === "settings" ? (
                <>
                  <div className={styles["quota-list"]}>
                    {[
                      ...pins.flatMap((id) => accounts.find((a) => a.id === id) ?? []),
                      ...accounts.filter((a) => !pins.includes(a.id)),
                    ].map((account) => {
                      const checked = pins.includes(account.id),
                        index = pins.indexOf(account.id),
                        window = quotaWindow(account, preferences);
                      return (
                        <div className={styles["quota-pick"]} key={account.id}>
                          <Checkbox
                            id={`quota-pin-${account.id}`}
                            checked={checked}
                            onCheckedChange={(value) => choose(account.id, value)}
                          />
                          <div className={styles["quota-pick-content"]}>
                            <label htmlFor={`quota-pin-${account.id}`}>
                              <span className="sr-only">{copy("Pin ")}</span>
                              <QuotaIcon account={account} remaining={null} />
                              <span>
                                <NameTip account={account} />
                                <small>
                                  {copy("Account ")}
                                  {quotaPlanLabel(account.alias)}
                                </small>
                              </span>
                            </label>
                            {checked && account.limits?.windows.length ? (
                              <UsageSegments
                                aria-label={
                                  copy("Quota window ") + account.title + " · " + account.alias
                                }
                                value={window ? [`${window.kind}:${window.id}`] : []}
                                onValueChange={(values) => {
                                  if (values[0])
                                    update({
                                      windows: { ...preferences.windows, [account.id]: values[0] },
                                    });
                                }}
                              >
                                {account.limits.windows.map((w) => (
                                  <Toggle
                                    key={`${w.kind}:${w.id}`}
                                    value={`${w.kind}:${w.id}`}
                                    aria-pressed={window === w}
                                  >
                                    {windowName(w)} · {Math.round(100 - w.usedPercent)}%
                                  </Toggle>
                                ))}
                              </UsageSegments>
                            ) : null}
                          </div>
                          {checked ? (
                            <div className={styles["quota-order"]}>
                              <Button
                                variant="ghost-muted"
                                size="icon-xs"
                                disabled={index === 0}
                                aria-label={
                                  copy("Move up ") + account.title + " · " + account.alias
                                }
                                onClick={() => move(account.id, -1)}
                              >
                                <ArrowUpIcon />
                              </Button>
                              <Button
                                variant="ghost-muted"
                                size="icon-xs"
                                disabled={index === pins.length - 1}
                                aria-label={
                                  copy("Move down ") + account.title + " · " + account.alias
                                }
                                onClick={() => move(account.id, 1)}
                              >
                                <ArrowDownIcon />
                              </Button>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    {pins
                      .filter((id) => !accounts.some((a) => a.id === id))
                      .map((id) => (
                        <div className={styles["quota-missing"]} key={id}>
                          <span>{copy("Pinned account unavailable")}</span>
                          <Button variant="ghost-muted" size="xs" onClick={() => choose(id, false)}>
                            {copy("Unpin.")}
                          </Button>
                        </div>
                      ))}
                    {!accounts.length ? (
                      <p className={styles["quota-empty"]}>
                        {copy("Connect an environment to choose accounts.")}
                      </p>
                    ) : null}
                  </div>
                  <div className={styles["quota-name-setting"]}>
                    <label htmlFor="quota-show-names">{copy("Show provider names")}</label>
                    <Switch
                      id="quota-show-names"
                      size="sm"
                      checked={preferences.showNames}
                      onCheckedChange={(value) => update({ showNames: value })}
                    />
                  </div>
                  <div className={styles["quota-name-setting"]}>
                    <label htmlFor="quota-sort-remaining">{copy("Sort by remaining quota")}</label>
                    <Switch
                      id="quota-sort-remaining"
                      size="sm"
                      checked={preferences.sortByRemaining !== false}
                      onCheckedChange={(value) => update({ sortByRemaining: value })}
                    />
                  </div>
                  <div className={styles["quota-name-setting"]}>
                    <label htmlFor="quota-follow-session">
                      {copy("Follow the open thread's account")}
                    </label>
                    <Switch
                      id="quota-follow-session"
                      size="sm"
                      checked={preferences.followSession !== false}
                      onCheckedChange={(value) => update({ followSession: value })}
                    />
                  </div>
                  <div className={styles["quota-panel-footer"]}>
                    <span>{copy("Saved on this device")}</span>
                    <Button size="sm" onClick={() => setView("overview")}>
                      {copy("Finish setup")}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className={styles["quota-list"]}>
                    {displayAccounts.map((account) => {
                      const window = quotaWindow(account, preferences),
                        status = quotaState(account, window, now);
                      const windows =
                        account.limits?.unavailable?.reason === "unsupported"
                          ? []
                          : account.limits?.windows.length
                            ? account.limits.windows
                            : window
                              ? [window]
                              : [];
                      const showRows = status.state !== "unknown" && windows.length > 0;
                      const note = !account.connected
                        ? copy("Offline · showing cached data")
                        : account.failed
                          ? copy("Probe failed; showing cached data")
                          : "";
                      return (
                        <div
                          className={styles["quota-account"]}
                          data-focused={expanded === account.id || undefined}
                          key={account.id}
                          role="group"
                          aria-label={copy("{provider} · {plan} quota", {
                            provider: fullName(account),
                            plan: quotaPlanLabel(account.alias),
                          })}
                        >
                          <div className={styles["quota-account-row"]}>
                            <QuotaIcon
                              account={account}
                              remaining={status.remaining}
                              dim={status.state !== "current"}
                            />
                            <span className={styles["quota-identity"]}>
                              <NameTip account={account} />
                              <small>
                                <span className={styles["quota-account-prefix"]}>
                                  {copy("Account ")}
                                </span>
                                {quotaPlanLabel(account.alias)}
                              </small>
                            </span>
                            <span
                              className={styles["quota-numbers"]}
                              data-low={
                                (status.state === "current" && (status.remaining ?? 100) <= 20) ||
                                undefined
                              }
                            >
                              <strong>
                                {status.remaining === null
                                  ? stateLabel(status.state)
                                  : `${status.remaining}%`}
                              </strong>
                              {status.state === "stale" || status.state === "reset" || !showRows ? (
                                <small>
                                  {status.state === "stale"
                                    ? copy("Cached.")
                                    : status.state === "reset"
                                      ? stateLabel(status.state)
                                      : (antigravityNotice(account) ??
                                        (account.limits?.unavailable?.reason === "unsupported"
                                          ? account.driver === "codex" &&
                                            account.limits.externalUsage
                                            ? copy(
                                                "This ChatGPT connection does not expose quota readings.",
                                              )
                                            : copy("No quota interface for this channel")
                                          : copy("No verified quota available")))}
                                </small>
                              ) : null}
                            </span>
                          </div>
                          {showRows ? (
                            <div className={styles["quota-detail"]}>
                              {groupedWindows(windows).map(({ group, rows }) => (
                                <div className={styles["quota-group"]} key={group || "main"}>
                                  {group ? (
                                    <p className={styles["quota-group-name"]}>{group}</p>
                                  ) : null}
                                  {rows.map(({ window: w, name }) => {
                                    const left = Math.max(
                                      0,
                                      Math.min(100, Math.round(100 - w.usedPercent)),
                                    );
                                    const reset = resetLabel(w, now, true);
                                    return (
                                      <div
                                        className={styles["quota-window"]}
                                        key={`${w.kind}:${w.id}`}
                                        data-quota-window
                                      >
                                        <span>{name}</span>
                                        <span className={styles["quota-track"]}>
                                          <i
                                            data-low={left <= 20 || undefined}
                                            style={{ scale: `${left / 100} 1` }}
                                          />
                                        </span>
                                        <b>{left}%</b>
                                        <small className={styles["quota-window-reset"]}>
                                          {reset ||
                                            (Date.parse(w.resetsAt ?? "") <= now
                                              ? stateLabel("reset")
                                              : copy("Not started"))}
                                        </small>
                                      </div>
                                    );
                                  })}
                                </div>
                              ))}
                              {note ? <p>{note}</p> : null}
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                    {!displayAccounts.length ? (
                      <p className={styles["quota-empty"]}>
                        {accounts.length
                          ? copy("Choose pinned accounts in settings.")
                          : copy("No quota sources yet. Connect or refresh to check.")}
                      </p>
                    ) : null}
                  </div>
                  {bots && (workdesk || view === "overview") ? (
                    <QuotaBotsSection bots={bots} />
                  ) : null}
                  {rules && (workdesk || view === "overview") ? (
                    <QuotaRulesSection rules={rules} />
                  ) : null}
                  {latestStamp(displayAccounts) ? (
                    <p className={styles["quota-stamp"]}>
                      {copy("Updated ")}
                      {latestStamp(displayAccounts)}
                    </p>
                  ) : null}
                  <div className={styles["quota-panel-footer"]}>
                    <Button variant="ghost-muted" size="xs" onClick={() => setView("settings")}>
                      <SlidersHorizontalIcon />
                      {copy("Customize")}
                    </Button>
                    <Button
                      variant="ghost-muted"
                      size="xs"
                      onClick={() => setView(view === "all" ? "overview" : "all")}
                    >
                      {view === "all"
                        ? copy("Pinned.")
                        : copy("All {count} sources", { count: accounts.length })}
                    </Button>

                    <Button
                      variant="ghost-muted"
                      size="xs"
                      onClick={() => {
                        setOpen(false);
                        onOpenChange?.(false);
                        onUsage();
                      }}
                    >
                      {copy("Full usage and costs")}
                    </Button>
                  </div>
                </>
              )}
              {feedback ? (
                <p className={styles["quota-feedback"]} role="status">
                  {feedback}
                </p>
              ) : null}
            </div>
          )}
        </PopoverPopup>
      </Popover>
    </div>
  );
}
export function QuotaTopbar({
  variant = "header",
  instanceId,
  environmentId,
  modelLabel,
  fast,
}: {
  readonly variant?: "header" | "workdesk";
  readonly instanceId?: ProviderInstanceId | null | undefined;
  readonly environmentId?: string | null | undefined;
  readonly modelLabel?: string | undefined;
  readonly fast?: boolean | undefined;
} = {}) {
  useLocale();
  const [selectAccounts, setSelectAccounts] = useState(() => createQuotaAccountsSelector());
  const accounts = useAtomValue(
    environmentPresentations.presentationsWithProvidersAtom,
    selectAccounts,
  );
  const [storedPreferences, setPreferences] = useLocalStorage(
    QUOTA_PREFERENCES_KEY,
    DEFAULT_QUOTA_PREFERENCES,
    QuotaPreferencesSchema,
  );
  const preferences = reconcileQuotaPreferences(storedPreferences, accounts);
  const needsLookup =
    accounts.length > 0 &&
    (Boolean(storedPreferences.pins?.length) || Object.keys(storedPreferences.windows).length > 0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Recover preferences from the desktop profile only after the new host has connected.
  useEffect(() => {
    if (!needsLookup) return;
    let active = true;
    const bridge:
      | (NonNullable<typeof window.desktopBridge> & {
          getQuotaProfileMigration?: () => Promise<QuotaProfileMigration | null>;
        })
      | undefined = window.desktopBridge;
    void bridge
      ?.getQuotaProfileMigration?.()
      .then((result) => {
        if (active && result) setSelectAccounts(() => createQuotaAccountsSelector(result));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [needsLookup]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Persist proven ID changes, re-reading current edits before the write.
  useEffect(() => {
    if (preferences !== storedPreferences)
      setPreferences((latest) => reconcileQuotaPreferences(latest, accounts));
  }, [accounts, preferences, storedPreferences, setPreferences]);
  const [now, setNow] = useState(() => Date.now());
  const connectedEnvironments = useConnectedEnvironmentIds();
  const [panelOpen, setPanelOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const org = useOrgSnapshot();
  const pauseLowPriority = useOrgPrefs((state) => state.pauseLowPriorityDuties);
  const setPauseLowPriority = useOrgPrefs((state) => state.setPauseLowPriorityDuties);
  const botUsage: QuotaBotUsage | null = org.live ? orgUsageSummary(org.snapshot) : null;
  const rules: QuotaRules = {
    pauseLowPriority: org.live ? pauseLowPriority : null,
    onPauseLowPriority: setPauseLowPriority,
  };
  const [failed, setFailed] = useState(false);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const navigate = useNavigate();
  const params = useParams({ strict: false });
  const target = resolveThreadRouteTarget(params);
  const routeThread = target?.kind === "server" ? target.threadRef : null;
  const threadShell = useQuietThreadShell(routeThread);
  const key = routeThread
    ? scopedThreadKey(routeThread)
    : target?.kind === "draft"
      ? target.draftId
      : null;
  const composer = useComposerQuotaSources((sources) =>
    variant === "workdesk" && !instanceId && key ? sources.get(key) : undefined,
  );
  const current = instanceId
    ? {
        instanceId,
        environmentId:
          environmentId ??
          quotaInstanceEnvironment(accounts, instanceId) ??
          routeThread?.environmentId ??
          "",
      }
    : (composer ??
      (routeThread && threadShell
        ? {
            environmentId: routeThread.environmentId,
            instanceId: resolveThreadProviderStack(threadShell).at(-1)!,
          }
        : null));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Maintain the visibility listener and minute timer that advance quota age labels.
  useEffect(() => {
    if (!panelOpen) return;
    // While the popup is open only the age labels advance; probes come from the visible-only refresh timer.
    const advance = () => {
      if (!document.hidden) setNow(Date.now());
    };
    const timer = window.setInterval(advance, 60_000);
    document.addEventListener("visibilitychange", advance);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", advance);
    };
  }, [panelOpen]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Schedule only the next reading-expiry boundary while the native quota popup is closed.
  useEffect(() => {
    if (panelOpen) return;
    const time = Math.max(now, Date.now());
    const expiries = accounts
      .map((account) => Date.parse(account.limits?.checkedAt ?? "") + QUOTA_TOPBAR_FRESH_MS + 1)
      .filter((at) => Number.isFinite(at) && at > time);
    if (!expiries.length) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(...expiries) - time);
    return () => window.clearTimeout(timer);
  }, [accounts, panelOpen, now]);
  const refresh = async (automatic: boolean) => {
    if (refreshing) return;
    setRefreshing(true);
    setFailed(false);
    await (async () => {
      try {
        const results = await Promise.all(
          [...appAtomRegistry.get(environmentPresentations.presentationsWithProvidersAtom)].map(
            ([environmentId, p]) => {
              if (
                p.connection.phase !== "connected" ||
                !readEnvironmentScope(environmentId, AuthProvidersManageScope)
              )
                return;
              return refreshUsageLimits(
                environmentId,
                () => refreshProviders({ environmentId, input: {} }),
                automatic,
              );
            },
          ),
        );
        if (results.some((result) => result?._tag === "Failure")) setFailed(true);
      } catch {
        setFailed(true);
      }
    })().finally(() => {
      setNow(Date.now());
      setRefreshing(false);
    });
  };
  const autoRefresh = useStableCallback(() => refresh(true));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Own the visible-only quota refresh timer so readings stay current without opening the popup.
  useEffect(() => {
    if (!connectedEnvironments.length) return;
    const tick = () => {
      if (!document.hidden) void autoRefresh();
    };
    tick();
    const timer = window.setInterval(tick, QUOTA_TOPBAR_REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [autoRefresh, connectedEnvironments]);
  const nextReset = Math.min(
    ...accounts.flatMap((account) =>
      account.connected
        ? (account.limits?.windows ?? [])
            .map((window) => Date.parse(window.resetsAt ?? ""))
            .filter((at) => at > now && at <= now + QUOTA_TOPBAR_REFRESH_MS)
        : [],
    ),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Wake once at an upcoming reset; the regular probe covers later windows.
  useEffect(() => {
    const delay = nextReset - Date.now();
    if (!Number.isFinite(delay)) return;
    const timer = window.setTimeout(
      () => {
        if (!document.hidden) void autoRefresh();
      },
      Math.max(0, delay),
    );
    return () => window.clearTimeout(timer);
  }, [autoRefresh, nextReset]);
  if (
    !accounts.some(
      (account) =>
        (account.limits?.windows.length ?? 0) > 0 ||
        (account.driver === "codex" && account.limits?.externalUsage),
    )
  )
    return null;
  return (
    <div className={styles["quota-topbar-host"]}>
      <QuotaTopbarView
        onOpenChange={(value) => {
          setPanelOpen(value);
          if (value) setNow(Date.now());
        }}
        accounts={accounts}
        current={current}
        modelLabel={modelLabel ?? composer?.modelLabel}
        fast={fast ?? composer?.fast}
        bots={botUsage}
        rules={rules}
        now={now}
        preferences={preferences}
        onPreferences={setPreferences}
        onRefresh={(automatic) => void refresh(automatic)}
        refreshing={refreshing}
        onUsage={() => void navigate({ to: "/usage" })}
        variant={variant}
      />
      {failed ? (
        <span className="sr-only" role="status">
          {copy("Quota refresh failed; keeping previous data.")}
        </span>
      ) : null}
    </div>
  );
}
