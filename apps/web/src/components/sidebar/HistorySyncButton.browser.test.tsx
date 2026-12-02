import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  scan: vi.fn(),
  importThreads: vi.fn(),
  createProject: vi.fn(),
  projects: [] as Array<{ id: unknown; environmentId: unknown; workspaceRoot: string }>,
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: (() => "primary") as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  readProjects: (() => state.projects) as never,
}));
vi.mock(import("../../state/projects"), async (original) => ({
  ...(await original()),
  projectEnvironment: { create: "createProject" } as never,
}));
vi.mock(import("../../state/agentSessions"), async (original) => ({
  ...(await original()),
  agentSessionImport: "importThreads" as never,
  agentSessionRescan: "scan" as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: "scan" | "importThreads" | "createProject") =>
    state[command]) as never,
}));

import { toastManager } from "../ui/toast";
import { HistorySyncButton } from "./HistorySyncButton";

function setup(result: Record<string, number>) {
  state.projects = [
    {
      id: ProjectId.make("project"),
      environmentId: EnvironmentId.make("primary"),
      workspaceRoot: "/workspace/project",
    },
  ];
  state.scan.mockReset().mockResolvedValue(
    AsyncResult.success({
      candidates: [
        {
          path: "/workspace/project",
          title: "Project",
          projectId: ProjectId.make("project"),
          threadCount: 1,
        },
      ],
      truncated: false,
    }),
  );
  state.importThreads.mockReset().mockResolvedValue(AsyncResult.success(result));
  state.createProject.mockReset();
  return vi.spyOn(toastManager, "add").mockImplementation(() => "toast" as never);
}

it("reports conflicts as a warning", async () => {
  const toastAdd = setup({
    importedCount: 0,
    skippedCount: 0,
    conflictCount: 2,
  });
  await using screen = await render(<HistorySyncButton />);

  await screen.getByRole("button", { name: "Sync history" }).click();

  await vi.waitFor(() => expect(toastAdd).toHaveBeenCalledOnce());
  const toast = toastAdd.mock.calls[0]?.[0] as {
    type: string;
    title: string;
    description: string;
  };
  expect(toast.type).toBe("warning");
  expect(toast.title).toBe("History sync found conflicts");
  expect(toast.description).toContain("2 conflicted; local history kept.");
});

it("reports updates separately from imports", async () => {
  const toastAdd = setup({
    importedCount: 0,
    skippedCount: 0,
    updatedCount: 1,
  });
  await using screen = await render(<HistorySyncButton />);

  await screen.getByRole("button", { name: "Sync history" }).click();

  await vi.waitFor(() => expect(toastAdd).toHaveBeenCalledOnce());
  const toast = toastAdd.mock.calls[0]?.[0] as {
    title: string;
    description: string;
  };
  expect(toast.title).toBe("History synced");
  expect(toast.description).toContain("Updated 1.");
  expect(toast.description).not.toContain("conflicted");
});
