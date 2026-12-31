import { ProviderDriverKind, EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { useState } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import "~/index.css";
import { applyThemePalette } from "~/themePalette";
import { QuotaTopbarView } from "./QuotaTopbar";
import {
  DEFAULT_QUOTA_PREFERENCES,
  QUOTA_PREFERENCES_KEY,
  QuotaPreferencesSchema,
  type QuotaAccount,
  type QuotaPreferences,
} from "./quotaTopbarModel";

const now = Date.parse("2026-10-24T12:00:00Z");
const accounts: readonly QuotaAccount[] = ["Codex", "Claude", "Gemini", "Cursor", "Grok"].map(
  (label, i) => ({
    id: String(i),
    label,
    title: label,
    name: "",
    instances: [],
    driver: ProviderDriverKind.make(["codex", "claudeAgent", "antigravity", "cursor", "grok"][i]!),
    alias: "1",
    connected: true,
    failed: false,
    limits: {
      checkedAt: new Date(now).toISOString(),
      windows: [
        {
          id: "short",
          kind: "session",
          label: "5h",
          usedPercent: 28,
          windowDurationMins: 300,
          resetsAt: new Date(now + 3600000).toISOString(),
        },
        {
          id: "week",
          kind: "weekly",
          label: "Week",
          usedPercent: 38,
          resetsAt: new Date(now + 86400000).toISOString(),
        },
      ],
    },
  }),
);
const noop = () => {};
function Harness({
  refresh = noop,
  usage = noop,
  fresh = accounts,
  at = now,
  initialPreferences = DEFAULT_QUOTA_PREFERENCES,
}: {
  readonly at?: number;
  readonly initialPreferences?: QuotaPreferences;
  readonly refresh?: (automatic: boolean) => void;
  readonly usage?: () => void;
  readonly fresh?: readonly QuotaAccount[];
}) {
  const [prefs, set] = useState(initialPreferences);
  return (
    <div style={{ containerType: "inline-size", containerName: "quota-header", width: "100%" }}>
      <QuotaTopbarView
        accounts={fresh}
        now={at}
        preferences={prefs}
        onPreferences={set}
        onRefresh={refresh}
        onUsage={usage}
      />
    </div>
  );
}
function Persisted() {
  const [prefs, set] = useLocalStorage(
    QUOTA_PREFERENCES_KEY,
    DEFAULT_QUOTA_PREFERENCES,
    QuotaPreferencesSchema,
  );
  return (
    <QuotaTopbarView
      accounts={accounts}
      now={now}
      preferences={prefs}
      onPreferences={set}
      onRefresh={() => {}}
      onUsage={() => {}}
    />
  );
}
const twoClaude: readonly QuotaAccount[] = [
  ["pro2", "Claude 示例甲 的一个特别长的实例名称用来检验省略显示", 10],
  ["pro3", "Claude 示例乙", 60],
].map(([instance, name, used], index) => ({
  ...accounts[1]!,
  id: String(instance),
  title: String(name),
  name: String(name),
  alias: `${index + 1} · ${name}`,
  instances: [{ environmentId: "env" as never, instanceId: String(instance) as never }],
  limits: {
    ...accounts[1]!.limits!,
    windows: accounts[1]!.limits!.windows.map((window) => ({
      ...window,
      usedPercent: Number(used),
    })),
  },
}));
function Following({
  current,
}: {
  readonly current: { environmentId: string; instanceId: string } | null;
}) {
  const [prefs, set] = useState<QuotaPreferences>({
    ...DEFAULT_QUOTA_PREFERENCES,
    pinsEdited: true,
    pins: ["pro2"],
  });
  return (
    <div style={{ containerType: "inline-size", containerName: "quota-header", width: "100%" }}>
      <QuotaTopbarView
        accounts={twoClaude}
        current={current}
        now={now}
        preferences={prefs}
        onPreferences={set}
        onRefresh={() => {}}
        onUsage={() => {}}
      />
    </div>
  );
}
describe("quota topbar interactions", () => {
  it("uses one remaining label and preserves actual names for mixed windows", async () => {
    await page.viewport(1440, 900);
    await using screen = await render(<Harness />);
    await expect
      .element(screen.getByRole("button", { name: "Weekly remaining", exact: true }))
      .toBeVisible();
    expect(screen.container.querySelectorAll("[data-quota-id] [data-quota-ring]").length).toBe(3);
    await screen.getByRole("button", { name: "View quotas" }).click();
    await page.getByRole("button", { name: "Customize", exact: true }).click();
    const shortWindow = page
      .getByRole("group", { name: "Quota window Codex · 1" })
      .getByRole("button", { name: "5h · 72%", exact: true });
    await shortWindow.click();
    await expect.element(shortWindow).toHaveAttribute("aria-pressed", "true");
    await expect
      .element(screen.getByRole("button", { name: "Remaining quota", exact: true }))
      .toBeVisible();
    expect(screen.container.querySelector('[data-quota-id="0"]')?.textContent).toContain("5h");
    expect(screen.container.querySelector('[data-quota-id="1"]')?.textContent).toContain("wk");
  });
  it("grows the panel out of the chip that opened it", async () => {
    await page.viewport(1440, 900);
    await using screen = await render(<Harness />);
    const first = screen.container.querySelector<HTMLElement>('[data-quota-id="0"]')!;
    const last = screen.container.querySelector<HTMLElement>('[data-quota-id="2"]')!;
    first.click();
    const popup = await vi.waitFor(() => {
      const node = document.querySelector<HTMLElement>("[data-liquid-quota-popup]");
      expect(node?.style.transformOrigin).toMatch(/^\d+px -16px$/);
      return node!;
    });
    const fromFirst = parseInt(popup.style.transformOrigin, 10);
    await userEvent.keyboard("{Escape}");
    last.click();
    await vi.waitFor(() =>
      expect(parseInt(popup.style.transformOrigin, 10)).toBeGreaterThan(fromFirst),
    );
  });
  it("shows each window's reset time exactly once, without expanding", async () => {
    await page.viewport(1440, 900);
    await using screen = await render(<Harness />);
    await screen.getByRole("button", { name: "View quotas" }).click();
    const claude = document.querySelector('[role="group"][aria-label="Claude · 1 quota"]')!;
    expect(claude.querySelectorAll("[data-quota-window]")).toHaveLength(2);
    const stamps = [...claude.querySelectorAll("small")].map((e) => e.textContent ?? "");
    const times = stamps.join(" ").match(/\d{2}:\d{2}/g) ?? [];
    expect(times).toHaveLength(2);
    expect(new Set(times).size).toBe(2);
    expect(claude.textContent).not.toMatch(/Resets/);
  });
  it("keeps the pinned Claude reading through a weekly reset until a new reading arrives", async () => {
    await page.viewport(1440, 900);
    const account = twoClaude[1]!;
    const weekly = account.limits!.windows.find((window) => window.kind === "weekly")!;
    const resetAt = Date.parse(weekly.resetsAt!);
    const preferences = {
      ...DEFAULT_QUOTA_PREFERENCES,
      pinsEdited: true,
      pins: [account.id],
      windows: { [account.id]: `weekly:${weekly.id}` },
    };
    const view = (at: number, reading: QuotaAccount) => (
      <Harness at={at} fresh={[reading]} initialPreferences={preferences} />
    );
    await using screen = await render(view(now, account));
    const chip = screen.getByRole("button", { name: /Claude 示例乙.*%/ });
    await expect.element(chip).toMatchTextContent(/40%/);
    // The tooltip and label are one short line: name once, the window, what is left.
    await expect.element(chip).toHaveAttribute("aria-label", "Claude 示例乙 · Weekly · 40% left");
    await screen.rerender(view(resetAt, account));
    await expect.element(chip).toHaveAttribute("data-stale", "true");
    await expect.element(chip).toMatchTextContent(/40%/);
    await expect.element(chip).not.toMatchTextContent(/Refresh due|Quota unavailable/i);

    await screen.rerender(
      view(resetAt, {
        ...account,
        limits: {
          checkedAt: new Date(resetAt).toISOString(),
          windows: [
            {
              ...weekly,
              resetsAt: new Date(resetAt + 7 * 86_400_000).toISOString(),
              usedPercent: 2,
            },
          ],
        },
      }),
    );
    await expect.element(chip).toMatchTextContent(/98%/);
    await expect.element(chip).not.toHaveAttribute("data-stale");
  });
  it("keeps unavailable distinct from zero and shows cached values with their read time", async () => {
    await page.viewport(1440, 900);
    const fresh = accounts.map((account, index) =>
      index === 0
        ? { ...account, connected: false }
        : index === 1
          ? { ...account, limits: undefined }
          : account,
    );
    await using screen = await render(<Harness fresh={fresh} />);
    const cached = screen.container.querySelector('[data-quota-id="0"]');
    expect(cached?.textContent).toContain("62%");
    expect(cached?.textContent).not.toMatch(/Readings expired/);
    expect(cached?.hasAttribute("data-stale")).toBe(true);
    expect(cached?.getAttribute("aria-label")).toMatch(/Cached \d{1,2}:\d{2}.* 62%/);
    await screen.getByRole("button", { name: "View quotas" }).click();
    await page.getByRole("button", { name: "All 5 sources" }).click();
    await expect
      .element(page.getByRole("group", { name: "Claude · 1 quota" }))
      .toMatchTextContent(/unavailable/i);
    await expect
      .element(page.getByRole("group", { name: "Claude · 1 quota" }))
      .not.toMatchTextContent(/0%/);
  });

  it("shows the required agy version in the quota list", async () => {
    await page.viewport(1440, 900);
    const fresh = accounts.map((account) =>
      account.driver !== "antigravity"
        ? account
        : {
            ...account,
            limits: {
              checkedAt: new Date(now).toISOString(),
              windows: [],
              unavailable: {
                reason: "unsupported" as const,
                message: "Update Antigravity to 1.5.22 or newer to see limits.",
              },
            },
          },
    );
    await using screen = await render(<Harness fresh={fresh} />);
    await screen.getByRole("button", { name: "View quotas" }).click();
    await page.getByRole("button", { name: "All 5 sources" }).click();
    await expect
      .element(page.getByRole("group", { name: "Gemini · 1 quota" }))
      .toMatchTextContent(/1\.5\.22/);
  });

  it("chooses windows, orders pins, enforces four items, and retains a usable empty entry", async () => {
    await page.viewport(1440, 900);
    await using screen = await render(<Harness />);
    await screen.getByRole("button", { name: "View quotas" }).click();
    await page.getByRole("button", { name: "Customize", exact: true }).click();
    const shortWindow = page
      .getByRole("group", { name: "Quota window Codex · 1" })
      .getByRole("button", { name: "5h · 72%", exact: true });
    await shortWindow.click();
    await expect.element(shortWindow).toHaveAttribute("aria-pressed", "true");
    expect(screen.container.querySelector('[data-quota-id="0"]')?.textContent).toContain("72%");
    await page.getByRole("button", { name: "Move up Claude · 1" }).click();
    expect(
      [...screen.container.querySelectorAll("[data-quota-id]")].map((e) =>
        e.getAttribute("data-quota-id"),
      ),
    ).toEqual(["1", "0", "2"]);
    await expect
      .element(page.getByRole("switch", { name: "Sort by remaining quota" }))
      .not.toBeChecked();
    await page.getByRole("checkbox", { name: /Pin Cursor.*Account 1/ }).click();
    await page.getByRole("checkbox", { name: /Pin Grok.*Account 1/ }).click();
    await expect
      .element(page.getByRole("status"))
      .toHaveTextContent("Unpin an item before adding a fifth.");
    await page.getByRole("switch", { name: "Show provider names" }).click();
    expect(screen.container.querySelectorAll("[data-quota-name]").length).toBe(0);
    for (const label of ["Codex", "Claude", "Gemini", "Cursor"])
      await page.getByRole("checkbox", { name: new RegExp(`Pin ${label}.*Account 1`) }).click();
    await page.getByRole("button", { name: "Finish setup", exact: true }).click();
    expect(screen.container.querySelectorAll("[data-quota-id]").length).toBe(0);
    await expect.element(screen.getByRole("button", { name: "View quotas" })).toBeVisible();
  });
  it("persists explicit hidden pins and selected windows through remount", async () => {
    localStorage.removeItem(QUOTA_PREFERENCES_KEY);
    try {
      await using screen = await render(<Persisted />);
      await screen.getByRole("button", { name: "View quotas" }).click();
      await page.getByRole("button", { name: "Customize", exact: true }).click();
      const shortWindow = page
        .getByRole("group", { name: "Quota window Codex · 1" })
        .getByRole("button", { name: "5h · 72%", exact: true });
      await shortWindow.click();
      await expect.element(shortWindow).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("checkbox", { name: /Pin Claude.*Account 1/ }).click();
      await screen.rerender(<div />);
      await screen.rerender(<Persisted />);
      expect(screen.container.querySelector('[data-quota-id="0"]')?.textContent).toContain("72%");
      expect(screen.container.querySelector('[data-quota-id="1"]')).toBeNull();
    } finally {
      localStorage.removeItem(QUOTA_PREFERENCES_KEY);
    }
  });
  it("handles fresh snapshot objects during twelve route-like rerenders without discarding an open panel", async () => {
    await using screen = await render(<Harness />);
    await screen.getByRole("button", { name: "View quotas" }).click();
    for (let i = 0; i < 12; i++)
      await screen.rerender(
        <Harness
          fresh={accounts.map((a) => ({
            ...a,
            limits: { ...a.limits!, windows: [...a.limits!.windows] },
          }))}
        />,
      );
    await expect.element(page.getByText("Remaining · resets")).toBeVisible();
    await page.getByRole("button", { name: "All 5 sources" }).click();
    await expect.element(page.getByRole("group", { name: "Grok · 1 quota" })).toBeVisible();
  });
  it.each([390, 1440])(
    "fits viewport %i and exposes full usage without a generated task",
    async (width) => {
      await page.viewport(width, 900);
      const refresh = vi.fn(),
        usage = vi.fn();
      await using screen = await render(<Harness refresh={refresh} usage={usage} />);
      expect(refresh).not.toHaveBeenCalled();
      expect(screen.container.scrollWidth).toBeLessThanOrEqual(screen.container.clientWidth);
      await screen.getByRole("button", { name: "View quotas" }).click();
      // The automatic probe waits for the open animation to settle.
      await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith(true));
      const rect = document.querySelector('[data-slot="popover-popup"]')!.getBoundingClientRect();
      expect(rect.right).toBeLessThanOrEqual(width);
      expect(rect.left).toBeGreaterThanOrEqual(0);
      await page.getByRole("button", { name: "Full usage and costs" }).click();
      expect(usage).toHaveBeenCalledOnce();
    },
  );
});

it("turns a ring amber at 20% left or less and shows the recovery time once used up", async () => {
  await page.viewport(1440, 900);
  const fresh = accounts.slice(0, 4).map((account, index) => ({
    ...account,
    limits:
      index === 3
        ? undefined
        : {
            ...account.limits!,
            windows: account.limits!.windows.map((window) => ({
              ...window,
              usedPercent: [100, 80, 79][index]!,
            })),
          },
  }));
  await using screen = await render(
    <QuotaTopbarView
      accounts={fresh}
      now={now}
      preferences={{
        ...DEFAULT_QUOTA_PREFERENCES,
        pinsEdited: true,
        pins: ["0", "1", "2", "3"],
        sortByRemaining: false,
      }}
      onPreferences={noop}
      onRefresh={noop}
      onUsage={noop}
    />,
  );
  const chips = [...screen.container.querySelectorAll<HTMLElement>("[data-quota-id]")];
  // The capsule holds three; a fourth pin stays in the panel.
  expect(chips.map((chip) => chip.dataset.quotaId)).toEqual(["0", "1", "2"]);
  const rings = chips.map((chip) => chip.querySelector<HTMLElement>("[data-quota-ring]")!);
  expect(rings.map((ring) => ring.style.getPropertyValue("--quota-progress"))).toEqual([
    "0%",
    "20%",
    "21%",
  ]);
  expect(rings.map((ring) => ring.hasAttribute("data-low"))).toEqual([true, true, false]);
  expect(rings.map((ring) => ring.hasAttribute("data-empty"))).toEqual([true, false, false]);
  expect(chips.map((chip) => chip.querySelector("[data-quota-recovery]") !== null)).toEqual([
    true,
    false,
    false,
  ]);
});

it("tells two logins of one driver apart, follows the open thread's login and falls back to the pins", async () => {
  await page.viewport(1440, 900);
  await using screen = await render(<Following current={null} />);
  const chips = () => [...screen.container.querySelectorAll("[data-quota-id]")];
  expect(chips().map((chip) => chip.getAttribute("data-quota-id"))).toEqual(["pro2"]);
  expect(chips()[0]!.getAttribute("aria-label")).toContain("Claude 示例甲 的一个特别长");
  expect(chips()[0]!.getAttribute("aria-label")).toContain("Claude");
  expect(screen.container.querySelectorAll("[data-quota-badge]")).toHaveLength(0);
  await screen.rerender(<Following current={{ environmentId: "env", instanceId: "pro3" }} />);
  expect(chips().map((chip) => chip.getAttribute("data-quota-id"))).toEqual(["pro3", "pro2"]);
  expect(chips()[0]!.hasAttribute("data-current")).toBe(true);
  expect(chips()[0]!.textContent).toContain("40%");
  expect(chips()[1]!.hasAttribute("data-current")).toBe(false);
  expect(screen.container.querySelectorAll("[data-quota-badge]")).toHaveLength(2);
  await screen.rerender(<Following current={{ environmentId: "env", instanceId: "pro2" }} />);
  expect(chips().map((chip) => chip.getAttribute("data-quota-id"))).toEqual(["pro2"]);
  expect(chips()[0]!.hasAttribute("data-current")).toBe(true);
  await screen.rerender(<Following current={{ environmentId: "env", instanceId: "gone" }} />);
  expect(chips().map((chip) => chip.getAttribute("data-quota-id"))).toEqual(["pro2"]);
  expect(chips()[0]!.hasAttribute("data-current")).toBe(false);
  await screen.rerender(<Following current={{ environmentId: "env", instanceId: "pro3" }} />);
  await screen.getByRole("button", { name: "View quotas" }).click();
  await page.getByRole("button", { name: "Customize", exact: true }).click();
  await page.getByRole("switch", { name: "Follow the open thread's account" }).click();
  expect(chips().map((chip) => chip.getAttribute("data-quota-id"))).toEqual(["pro2"]);
});

it("implements V9 Plan A Apple quiet mode, focused-row switch, and active-chip toggle close", async () => {
  await page.viewport(1280, 720);
  const v9Accounts: readonly QuotaAccount[] = [
    {
      ...accounts[0]!,
      id: "codex",
      title: "Codex",
      alias: "ChatGPT Pro",
      limits: {
        checkedAt: new Date(now).toISOString(),
        windows: [
          {
            id: "week",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 95,
            resetsAt: new Date(now + 86_400_000).toISOString(),
          },
        ],
      },
    },
    {
      ...accounts[1]!,
      id: "claude",
      title: "Claude 示例乙",
      alias: "Claude Pro",
      limits: {
        checkedAt: new Date(now).toISOString(),
        windows: [
          {
            id: "week",
            kind: "weekly",
            label: "Weekly",
            usedPercent: 55,
            resetsAt: new Date(now + 86_400_000).toISOString(),
          },
        ],
      },
    },
  ];
  const root = document.documentElement;
  const before = root.getAttribute("data-theme-id");
  const beforeStyle = root.getAttribute("style");
  try {
    applyThemePalette("apple", "light");
    await using screen = await render(
      <div style={{ display: "flex", justifyContent: "flex-end", width: "100%" }}>
        <Harness fresh={v9Accounts} />
      </div>,
    );
    const codexChip = screen.container.querySelector<HTMLButtonElement>('[data-quota-id="codex"]')!;
    const claudeChip = screen.container.querySelector<HTMLButtonElement>(
      '[data-quota-id="claude"]',
    )!;
    expect(codexChip.querySelector("[data-quota-remaining]")?.textContent).toContain("5%");
    expect(claudeChip.querySelector("[data-quota-remaining]")?.textContent).toContain("45%");

    codexChip.click();
    const popup = await vi.waitFor(() => {
      const node = document.querySelector<HTMLElement>("[data-liquid-quota-popup]");
      expect(node?.hasAttribute("data-open")).toBe(true);
      expect(node?.style.transformOrigin).toMatch(/^\d+px -16px$/);
      return node!;
    });
    const codexOrigin = parseInt(popup.style.transformOrigin, 10);
    expect(popup.querySelector("[data-focused]")?.getAttribute("aria-label")).toContain("Codex");

    // Clicking another chip while open switches focus & origin without closing.
    claudeChip.click();
    await vi.waitFor(() => {
      expect(popup.hasAttribute("data-open")).toBe(true);
      expect(popup.querySelector("[data-focused]")?.getAttribute("aria-label")).toContain(
        "Claude 示例乙",
      );
      // Chips sort by remaining quota, so compare against where the chips actually sit.
      const claudeRight =
        claudeChip.getBoundingClientRect().left > codexChip.getBoundingClientRect().left;
      const claudeOriginNow = parseInt(popup.style.transformOrigin, 10);
      if (claudeRight) expect(claudeOriginNow).toBeGreaterThan(codexOrigin);
      else expect(claudeOriginNow).toBeLessThan(codexOrigin);
    });

    // Clicking the active chip closes cleanly while preserving transform-origin.
    const claudeOrigin = popup.style.transformOrigin;
    claudeChip.click();
    await vi.waitFor(() => {
      expect(popup.hasAttribute("data-open")).toBe(false);
    });
    expect(popup.style.transformOrigin).toBe(claudeOrigin);
  } finally {
    if (beforeStyle === null) root.removeAttribute("style");
    else root.setAttribute("style", beforeStyle);
    if (before === null) root.removeAttribute("data-theme-id");
    else root.setAttribute("data-theme-id", before);
  }
});

describe("the workbench capsule", () => {
  it("puts the thread's login first, shows its speed, and keeps every source reachable", async () => {
    applyThemePalette("stardust", "light");
    // A long name must shrink before the percentage, even with the Fast warning.
    const many: readonly QuotaAccount[] = accounts.map((account, index) => ({
      ...account,
      title: index === 1 ? "Claude 82 号 · 一个很长很长的实例名称" : account.title,
      instances: [
        {
          environmentId: EnvironmentId.make("local"),
          instanceId: ProviderInstanceId.make("instance-" + index),
        },
      ],
    }));
    const prefs: QuotaPreferences = {
      ...DEFAULT_QUOTA_PREFERENCES,
      pinsEdited: true,
      pins: ["0", "1", "2", "3"],
    };
    await using _screen = await render(
      <div data-capsule-slot="" style={{ display: "flex", width: "192px" }}>
        <div style={{ flex: "1 1 auto", minWidth: 0 }}>
          <QuotaTopbarView
            accounts={many}
            current={{ environmentId: "local", instanceId: "instance-1" }}
            modelLabel="Selected model"
            fast
            now={now}
            preferences={prefs}
            onPreferences={noop}
            onRefresh={noop}
            onUsage={noop}
            variant="workdesk"
          />
        </div>
      </div>,
    );
    const capsule = document.querySelector<HTMLElement>(
      '[data-quota-topbar][data-variant="workdesk"]',
    )!;
    expect(capsule).not.toBeNull();
    const slot = document.querySelector("[data-capsule-slot]")!.getBoundingClientRect();
    const box = capsule.getBoundingClientRect();
    expect(box.right).toBeLessThanOrEqual(slot.right + 0.5);
    expect(capsule.scrollWidth).toBeLessThanOrEqual(capsule.clientWidth);
    const chips = [...capsule.querySelectorAll<HTMLElement>("[data-quota-id]")];
    expect(chips).toHaveLength(3);
    expect(chips[0]?.dataset.quotaId).toBe("1");
    expect(chips[0]?.querySelector("[data-quota-fast]")).not.toBeNull();
    expect(capsule.querySelectorAll("[data-quota-fast]")).toHaveLength(1);
    for (const chip of chips) {
      const rect = chip.getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(box.left - 0.5);
      expect(rect.right).toBeLessThanOrEqual(box.right + 0.5);
      // Ring, brand and weekly balance all stay within the chip's share.
      const ring = chip.querySelector<HTMLElement>("[data-quota-ring]")!;
      expect(ring.querySelector("svg, img")).not.toBeNull();
      const value = chip.querySelector<HTMLElement>("[data-quota-remaining]")!;
      expect(value.textContent).toContain("62%");
      expect(ring.getBoundingClientRect().left).toBeGreaterThanOrEqual(rect.left - 0.5);
      expect(value.getBoundingClientRect().right).toBeLessThanOrEqual(rect.right + 0.5);
    }
    await userEvent.click(chips[0]!);
    await vi.waitFor(() => {
      const detail = document.querySelector('[data-workdesk-quota-detail="1"]');
      expect(detail?.textContent).toContain("Selected model");
      expect(detail?.querySelector('[data-quota-window="session"]')?.textContent).toContain("72%");
      expect(detail?.querySelector('[data-quota-window="weekly"]')?.textContent).toContain("62%");
      expect(detail?.querySelectorAll("[data-quota-reset-line]")).toHaveLength(2);
      expect(detail?.querySelector("[data-workdesk-full-usage]")).not.toBeNull();
    });
  });
});

const openUsage = vi.hoisted(() => vi.fn());
vi.mock("../../localApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../localApi")>()),
  ensureLocalApi: () => ({ shell: { openExternal: openUsage } }),
}));

it("offers ChatGPT usage for unsupported Codex limits", async () => {
  const fresh = [
    {
      ...accounts[0]!,
      limits: {
        checkedAt: new Date(now).toISOString(),
        windows: [],
        unavailable: { reason: "unsupported" as const },
        externalUsage: { label: "ChatGPT usage", url: "https://chatgpt.com/#settings/Usage" },
      },
    },
  ];
  await using screen = await render(<Harness fresh={fresh} />);
  expect(screen.container.querySelector("[data-quota-id]")?.textContent).toContain("View usage");
  screen.container.querySelector<HTMLButtonElement>("[data-quota-id]")!.click();
  expect(openUsage).toHaveBeenCalledWith("https://chatgpt.com/#settings/Usage");
});

it("keeps the failure label when a Codex usage probe fails", async () => {
  const fresh = [
    {
      ...accounts[0]!,
      failed: true,
      limits: {
        checkedAt: new Date(now).toISOString(),
        windows: [],
        unavailable: { reason: "probeFailed" as const },
        externalUsage: { label: "ChatGPT usage", url: "https://chatgpt.com/#settings/Usage" },
      },
    },
  ];
  await using screen = await render(<Harness fresh={fresh} />);
  expect(screen.container.querySelector("[data-quota-id]")?.textContent).toContain(
    "Quota unavailable",
  );
});
