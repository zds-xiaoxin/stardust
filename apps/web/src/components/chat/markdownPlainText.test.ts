import { describe, expect, it } from "vite-plus/test";

import { markdownPlainText } from "./markdownPlainText";

describe("markdownPlainText", () => {
  it("reads a thread autolink as prose, not its URL", () => {
    expect(
      markdownPlainText(
        "Started <t3-thread://v2/env-1/thread-1> and [Fix CI](t3-thread://v2/env-1/t2).",
      ),
    ).toBe("Started a thread and Fix CI.");
  });
});
