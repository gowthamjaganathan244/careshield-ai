import { expect, test } from "@playwright/test";

test.describe("Threat Intelligence", () => {
  test("queue search, filter and finding details", async ({ page }) => {
    await page.goto("/threats");
    const queue = page.getByRole("region", { name: "Investigation queue" });
    const list = queue.getByRole("listbox", { name: "Threat findings" });
    await expect(list.getByRole("option")).toHaveCount(2);
    await queue.getByLabel("Search findings").fill("S3.5");
    await expect(list.getByRole("option")).toHaveCount(1);
    await list.getByRole("option").first().getByRole("button").click();
    const details = page.getByRole("region", { name: "Finding details" });
    await expect(details).toContainText("synthetic-sh-arn-control-s3.5");
    await expect(details).toContainText("Security Hub");
  });

  test("attack path explains recorded vs inferred edges", async ({ page }) => {
    await page.goto("/threats");
    const graph = page.getByRole("region", { name: "Attack Path Explorer" });
    await expect(graph.getByRole("group", { name: "Attack path evidence graph" })).toBeVisible();
    await expect(graph).toContainText("No CareShield specimens are stored in the affected bucket.");
  });

  test("posture checks never show passed without evidence", async ({ page }) => {
    await page.goto("/threats");
    const posture = page.getByRole("region", { name: "Verified security checks" });
    await expect(posture).toContainText("Not evaluated");
    await expect(posture.getByText("Passed", { exact: true })).toHaveCount(0);
  });

  test("sample generation is admin-only and requires AWS", async ({ page }) => {
    await page.goto("/threats");
    const samples = page.getByRole("region", { name: "AWS sample findings" });
    await expect(samples.getByRole("button", { name: "Generate GuardDuty samples" })).toBeDisabled();
    await page.evaluate(() => localStorage.setItem("careshield.demoUser", "u-secadmin"));
    await page.reload();
    await samples.getByRole("button", { name: "Generate GuardDuty samples" }).click();
    await expect(samples.getByRole("status")).toContainText("Setup required");
  });
});
