import path from "node:path";
import { expect, test } from "@playwright/test";

test.describe("Privacy Discovery", () => {
  test.describe.configure({ mode: "serial" });

  test("GP uploads a synthetic PDF through the Specimen Dock", async ({ page }) => {
    await page.goto("/discovery");
    await page.evaluate(() => localStorage.setItem("careshield.demoUser", "u-gp"));
    await page.reload();
    const dock = page.getByRole("region", { name: "Specimen Dock" });
    await expect(dock).toContainText("Local intake (not S3)");
    await dock.locator('input[type="file"]').setInputFiles(path.join(__dirname, "fixtures", "Synthetic_Referral.pdf"));
    await expect(dock).toContainText("stored and verified", { timeout: 10_000 });
  });

  test("images are rejected before upload", async ({ page }) => {
    await page.goto("/discovery");
    await page.evaluate(() => localStorage.setItem("careshield.demoUser", "u-gp"));
    await page.reload();
    const dock = page.getByRole("region", { name: "Specimen Dock" });
    await dock.locator('input[type="file"]').setInputFiles({ name: "scan.png", mimeType: "image/png", buffer: Buffer.from("PNG") });
    await expect(dock.getByRole("alert")).toContainText("does not perform OCR");
  });

  test("analyst sees setup-required instead of fabricated Macie results", async ({ page }) => {
    await page.goto("/discovery");
    const jobs = page.getByRole("region", { name: "Macie classification jobs" });
    await jobs.getByRole("checkbox", { name: /Consent_Form\.pdf/ }).check();
    await jobs.getByRole("button", { name: "Run targeted scan" }).click();
    await expect(jobs.getByRole("status")).toContainText("Setup required");
    await expect(jobs).toContainText("Not scannable: Scanned_Referral.png");
  });

  test("findings filter by severity and link to cases", async ({ page }) => {
    await page.goto("/discovery");
    const table = page.getByRole("region", { name: "Sensitive-data findings" });
    await table.getByLabel("Severity").selectOption("high");
    await expect(table.getByRole("row")).toHaveCount(2);
    await expect(table.getByRole("link", { name: "CS-2026-0142" })).toBeVisible();
  });

  test("custom identifier local preview distinguishes false positives", async ({ page }) => {
    await page.goto("/discovery");
    const panel = page.getByRole("region", { name: "Custom identifier" });
    await panel.getByRole("button", { name: "Run test" }).click();
    await expect(panel).toContainText("1 match · Local regex preview");
    await panel.getByRole("button", { name: "Boundary" }).click();
    await panel.getByRole("button", { name: "Run test" }).click();
    await expect(panel).toContainText("0 matches");
  });

  test("specimen deep link pre-filters findings", async ({ page }) => {
    await page.goto("/discovery?specimen=spc-lab-result");
    await expect(page.getByRole("region", { name: "Sensitive-data findings" }).getByLabel("Specimen")).toHaveValue("spc-lab-result");
  });
});
