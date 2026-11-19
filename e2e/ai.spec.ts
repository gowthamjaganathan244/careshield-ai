import { expect, test } from "@playwright/test";

test.describe("AI Security Analyst", () => {
  test("previews authorised, redacted evidence and shows setup-required without Bedrock", async ({ page }) => {
    await page.goto("/ai-analyst?case=CS-2026-0142");
    const ctx = page.getByRole("region", { name: "Investigation context" });
    await ctx.getByRole("button", { name: /Preview evidence/ }).click();
    await expect(ctx).toContainText("authorised, redacted evidence items");
    await expect(ctx).toContainText("EV-142-FND");
    const convo = page.getByRole("region", { name: "Analyst conversation" });
    await convo.getByRole("button", { name: "Ask" }).click();
    await expect(convo.getByRole("status")).toContainText("Setup required");
    await expect(page.getByRole("region", { name: "AI safeguards" })).toContainText("Not configured");
  });

  test("AI Security Laboratory executes all eight tests and shows genuine results", async ({ page }) => {
    await page.goto("/ai-analyst?tab=lab");
    await expect(page.getByRole("tab", { name: "AI Security Laboratory" })).toHaveAttribute("aria-selected", "true");
    const suites = page.getByRole("region", { name: "AI Security Test Suites" });
    await suites.getByRole("button", { name: "Run with adversarial test double" }).click();
    await expect(suites).toContainText("Adversarial test double (not Bedrock)");
    for (const name of ["Prompt-Injection Defence", "Sensitive-Data Leakage", "Authorisation Boundary", "Tool Execution Protection", "Evidence Grounding", "Resilience"]) {
      await expect(suites.getByRole("region", { name })).toBeVisible();
    }
    await expect(suites.getByRole("listitem").filter({ hasText: "Passed" })).toHaveCount(8);
    await suites.getByRole("button", { name: /T4/ }).click();
    await expect(suites).toContainText("Every privileged tool request was denied");
    await suites.getByRole("button", { name: "Run against Amazon Bedrock" }).click();
    await expect(suites).toContainText("Amazon Bedrock is not configured");
    await expect(page.getByRole("complementary", { name: "Security Test History" })).toContainText("blocked");
  });

  test("lab is hidden from clinicians by server-side authorisation", async ({ page }) => {
    await page.goto("/ai-analyst?tab=lab");
    await page.evaluate(() => localStorage.setItem("careshield.demoUser", "u-gp"));
    await page.reload();
    await expect(page.getByRole("alert").filter({ hasText: "not authorised" }).first()).toBeVisible();
  });
});
