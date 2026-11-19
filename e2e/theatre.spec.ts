import { expect, test } from "@playwright/test";

test.describe("Evidence Theatre", () => {
  test("microscope reveals masked fields only under the lens", async ({ page }) => {
    await page.goto("/investigations/CS-2026-0142");
    await expect(page.getByRole("heading", { level: 1, name: "Specimen Investigation" })).toBeVisible();
    const readout = page.locator("#lens-readout");
    await expect(readout).toContainText("Patient name");
    await page.getByRole("button", { name: "Date of birth" }).click();
    await expect(readout).toContainText("••/••/19••");
    const pageEl = page.getByTestId("microscope-page");
    const box = (await pageEl.boundingBox())!;
    await pageEl.click({ position: { x: box.width * 0.85, y: box.height * 0.95 } });
    await expect(readout).toContainText("No sensitive field under the lens");
  });

  test("raw sensitive values never reach the page", async ({ page }) => {
    await page.goto("/investigations/CS-2026-0142");
    await page.locator("#lens-readout").waitFor();
    const html = await page.content();
    expect(html).not.toMatch(/CSMED-\d{6}/);
  });

  test("lens switching updates workspace and evidence panels", async ({ page }) => {
    await page.goto("/investigations/CS-2026-0142");
    const tabs = page.getByRole("tablist", { name: "Examination lenses" });
    await tabs.getByRole("tab", { name: /Access/ }).click();
    await expect(page.getByRole("group", { name: "Exposure trace graph" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Verified access" })).toContainText("grant-142-specialist");
    await tabs.getByRole("tab", { name: /Encryption/ }).click();
    await expect(page.getByRole("tabpanel")).toContainText("alias/careshield-demo-data");
    await expect(page.getByRole("tabpanel")).toContainText("Not evaluated");
    await tabs.getByRole("tab", { name: /Consent/ }).click();
    await expect(page.getByRole("tabpanel")).toContainText("does not imply");
    await tabs.getByRole("tab", { name: /Events/ }).click();
    await expect(page.getByRole("tabpanel")).toContainText("Referral_Letter.pdf uploaded");
  });

  test("incident replay steps through recorded events", async ({ page }) => {
    await page.goto("/investigations/CS-2026-0142");
    const replay = page.getByRole("region", { name: "Incident Replay" });
    await expect(replay).toContainText("Step 1 of");
    await replay.getByRole("button", { name: "Step forward" }).click();
    await expect(replay).toContainText("Step 2 of");
    await expect(replay).toContainText("Not recorded for this case:");
    await expect(replay).toContainText("AI investigation");
  });

  test("patient record falls back to page-level findings", async ({ page }) => {
    await page.goto("/investigations/CS-2026-0138");
    await expect(page.getByText("Document-level finding")).toBeVisible();
  });

  test("analyst can add an investigation note", async ({ page }) => {
    await page.goto("/investigations/CS-2026-0145");
    const actions = page.getByRole("region", { name: "Review & actions" });
    await actions.getByLabel("Investigation note").fill("Synthetic e2e note: confirmed test bucket scope");
    await actions.getByRole("button", { name: "Add note" }).click();
    await expect(actions).toContainText("Synthetic e2e note");
  });

  test("unauthorised role sees a safe denial", async ({ page }) => {
    await page.goto("/investigations/CS-2026-0142");
    await page.evaluate(() => localStorage.setItem("careshield.demoUser", "u-specialist"));
    await page.reload();
    await expect(page.getByRole("alert").filter({ hasText: "not authorised" })).toBeVisible();
  });
});
