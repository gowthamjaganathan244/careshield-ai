import { describe, expect, it } from "vitest";
import { cn } from "./cn";

describe("cn", () => {
  it("joins conditional classes", () => {
    expect(cn("a", false && "b", "c")).toBe("a c");
  });

  it("resolves conflicting Tailwind utilities with the last value", () => {
    expect(cn("px-2 text-ink", "px-4")).toBe("text-ink px-4");
  });
});
