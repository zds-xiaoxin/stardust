import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import { AgentSessionImportResult } from "./agentSessions.ts";

const decodeImportResult = Schema.decodeUnknownSync(AgentSessionImportResult);

describe("AgentSessionImportResult", () => {
  it("decodes legacy and extended import results", () => {
    expect(decodeImportResult({ importedCount: 1, skippedCount: 0 })).toEqual({
      importedCount: 1,
      skippedCount: 0,
    });
    expect(
      decodeImportResult({
        importedCount: 0,
        skippedCount: 1,
        updatedCount: 2,
        conflictCount: 3,
      }),
    ).toEqual({ importedCount: 0, skippedCount: 1, updatedCount: 2, conflictCount: 3 });
  });
});
