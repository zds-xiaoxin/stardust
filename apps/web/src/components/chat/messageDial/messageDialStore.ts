import { create } from "zustand";

/** Lets the keyboard shortcut reach the dial of the thread it was pressed in. */
export const useMessageDialStore = create<{
  readonly available: ReadonlySet<string>;
  readonly request: { readonly threadKey: string; readonly id: number } | null;
}>(() => ({ available: new Set(), request: null }));

export function registerMessageDial(threadKey: string): () => void {
  useMessageDialStore.setState((state) => ({
    available: new Set([...state.available, threadKey]),
  }));
  return () =>
    useMessageDialStore.setState((state) => ({
      available: new Set([...state.available].filter((key) => key !== threadKey)),
    }));
}

/** Opens or closes the thread's message filter; false when its dial is not showing. */
export function toggleMessageDialFilter(threadKey: string): boolean {
  const state = useMessageDialStore.getState();
  if (!state.available.has(threadKey)) return false;
  useMessageDialStore.setState({ request: { threadKey, id: (state.request?.id ?? 0) + 1 } });
  return true;
}
