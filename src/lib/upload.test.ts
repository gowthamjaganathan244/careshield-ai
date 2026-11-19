import { describe, expect, it } from "vitest";
import { contentTypeFor, precheckFile } from "./upload";

const MB = 1024 * 1024;

describe("precheckFile", () => {
  it("accepts Macie-supported formats", () => {
    expect(precheckFile({ name: "Referral.pdf", type: "application/pdf", size: 1000 }, 10 * MB)).toBeNull();
    expect(precheckFile({ name: "data.csv", type: "text/csv", size: 10 }, 10 * MB)).toBeNull();
  });
  it("rejects images with an OCR explanation", () => {
    expect(precheckFile({ name: "scan.png", type: "image/png", size: 10 }, 10 * MB)).toMatch(/does not perform OCR/);
  });
  it("rejects unsupported, empty and oversized files", () => {
    expect(precheckFile({ name: "run.exe", type: "application/x-msdownload", size: 10 }, MB)).toMatch(/Unsupported/);
    expect(precheckFile({ name: "a.txt", type: "text/plain", size: 0 }, MB)).toMatch(/empty/);
    expect(precheckFile({ name: "a.pdf", type: "application/pdf", size: 2 * MB }, MB)).toMatch(/exceeds/);
  });
});

describe("contentTypeFor", () => {
  it("normalises missing browser content types from the extension", () => {
    expect(contentTypeFor({ name: "notes.json", type: "" })).toBe("application/json");
    expect(contentTypeFor({ name: "a.csv", type: "application/vnd.ms-excel" })).toBe("application/vnd.ms-excel");
  });
});
