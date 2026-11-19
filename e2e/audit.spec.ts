import { expect, test } from "@playwright/test";

test.describe("Audit & Compliance", () => {
  test("secure referral: grant → allowed → withdraw → denied, shown in the timeline", async ({ page }) => {
    await page.goto("/audit#referral");
    const wf = page.getByRole("region", { name: /Consent & Secure Referral/ });
    await wf.getByRole("button", { name: /Create new referral/ }).click(); // isolated referral per test run
    await expect(wf.getByRole("combobox", { name: "Referral", exact: true })).not.toHaveValue("ref-142");
    await wf.getByRole("button", { name: /Grant access/ }).click();
    await expect(wf).toContainText("Access granted to the specialist");
    await wf.getByRole("list", { name: "Workflow steps" }).getByRole("listitem").nth(1).getByRole("button").click();
    await expect(wf).toContainText("Specialist request ALLOWED by current grant");
    await wf.getByRole("button", { name: /Withdraw access/ }).click();
    await expect(wf).toContainText("Access withdrawn");
    await wf.getByRole("list", { name: "Workflow steps" }).getByRole("listitem").nth(3).getByRole("button").click();
    await expect(wf).toContainText("Specialist request DENIED");
    const tl = wf.getByRole("list", { name: "Consent and referral timeline" });
    await expect(tl).toContainText("access.granted");
    await expect(tl).toContainText("access.withdrawn");
    await expect(tl).toContainText("access.denied");
    await expect(wf.getByText("Schema valid").first()).toBeVisible();
  });

  test("audit trail filters denials", async ({ page }) => {
    await page.goto("/audit");
    const trail = page.getByRole("region", { name: "Audit trail" });
    await trail.getByLabel("Result").selectOption("denied");
    await expect(trail).toContainText("Not an immutable ledger");
  });

  test("APP mapping never claims compliance", async ({ page }) => {
    await page.goto("/audit");
    const map = page.getByRole("region", { name: /Australian Privacy Principles/ });
    await expect(map).toContainText("not a statement of APP compliance");
    await expect(map).toContainText("APP 11");
  });

  test("generates a redacted evidence report", async ({ page }) => {
    await page.goto("/audit");
    const rep = page.getByRole("region", { name: "Evidence reports" });
    await rep.getByRole("button", { name: "Generate redacted report" }).click();
    await expect(rep.getByLabel("Report preview")).toContainText("Synthetic demonstration data");
    await expect(rep.getByRole("button", { name: "Download Markdown" })).toBeVisible();
  });
});
