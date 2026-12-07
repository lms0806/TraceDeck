import { describe, expect, it } from "vitest";
import { errorMessage } from "./errors";

describe("errorMessage", () => {
  it("reads structured command errors and native errors", () => {
    expect(errorMessage({ code: "validation", message: "invalid path" })).toBe(
      "invalid path",
    );
    expect(errorMessage(new Error("failed"))).toBe("failed");
  });
  it("preserves legacy errors and handles unknown values", () => {
    expect(errorMessage("legacy")).toBe("legacy");
    expect(errorMessage(null)).toBe("null");
    expect(errorMessage({ message: 42 })).toBe("[object Object]");
  });
});
