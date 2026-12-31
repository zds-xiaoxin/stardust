/**
 * Which one line of the workbench sidebar carries the selected fill. The assistants, every list,
 * the subtask lines and 全部任务 all compare themselves with this one answer, so two can never
 * light up together.
 */

/** What the user has open, or has just clicked. */
export type SidebarOpen =
  | {
      readonly kind: "thread";
      readonly key: string;
      /** The assistant this conversation was handed to, if any. */
      readonly assignedBotId: string | null;
    }
  | { readonly kind: "assistant"; readonly botId: string }
  | {
      readonly kind: "desk";
      readonly botId: string | null;
      readonly itemId: string | null;
      readonly all: boolean;
    };

/** One line that is on screen now, other than an assistant or 全部任务. */
export interface SidebarSlot {
  readonly id: string;
  /** The conversation of this row; null for a line that only stands for a task. */
  readonly rowKey: string | null;
  readonly childKeys: readonly string[];
  readonly expanded: boolean;
  readonly itemId: string | null;
}

export const ALL_TASKS_SLOT = "all-tasks";
export const assistantSlot = (botId: string) => `assistant:${botId}`;
export const childSlot = (slotId: string, childKey: string) => `${slotId}>${childKey}`;

export function pickSidebarSelection(
  open: SidebarOpen | null,
  sidebar: {
    readonly assistants: ReadonlySet<string>;
    /** Conversation key to the assistant whose own conversation it is. */
    readonly owners: ReadonlyMap<string, string>;
    /** Every row, on screen or not: tells whether a conversation is a branch of another. */
    readonly rows: readonly { readonly key: string; readonly childKeys: readonly string[] }[];
    /** The lines on screen, top to bottom. */
    readonly slots: readonly SidebarSlot[];
  },
): string | null {
  if (open === null) return null;
  const { assistants, owners, rows, slots } = sidebar;
  const assistant = (botId: string | null | undefined) =>
    botId && assistants.has(botId) ? assistantSlot(botId) : null;
  if (open.kind === "assistant") return assistant(open.botId);
  if (open.kind === "desk") {
    const task = open.itemId ? slots.find((slot) => slot.itemId === open.itemId) : undefined;
    return task?.id ?? assistant(open.botId) ?? (open.all ? ALL_TASKS_SLOT : null);
  }

  const parent = rows.find((row) => row.childKeys.includes(open.key));
  // An assistant's own conversation lights its assistant line and nothing else. A branch is never
  // one, even when it was once remembered as such.
  const own = parent ? null : assistant(owners.get(open.key));
  if (own) return own;
  const row = slots.find((slot) => slot.rowKey === open.key);
  if (row) return row.id;
  const branch = slots.find((slot) => slot.expanded && slot.childKeys.includes(open.key));
  if (branch) return childSlot(branch.id, open.key);
  const folded = slots.find((slot) => slot.childKeys.includes(open.key));
  if (folded) return folded.id;
  // Nowhere in the lists: the assistant it was handed to, or whose conversation it branched from.
  return assistant(open.assignedBotId) ?? (parent ? assistant(owners.get(parent.key)) : null);
}
