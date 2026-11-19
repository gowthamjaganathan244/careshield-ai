import { expect, test } from "@playwright/test";

test.describe("Laboratory Overview", () => {
  test("shows environment facts without claiming protection", async ({ page }) => {
    await page.goto("/laboratory");
    const env = page.getByRole("region", { name: "Environment" });
    await expect(env).toContainText("Riverside Health Laboratory");
    await expect(env).toContainText("ap-southeast-2");
    await expect(env).toContainText("Not evaluated");
    await expect(page.getByText(/system protected/i)).toHaveCount(0);
  });

  test("specimen theatre opens the referral investigation", async ({ page }) => {
    await page.goto("/laboratory");
    await page.getByRole("link", { name: /Referral_Letter\.pdf: Classified/ }).click();
    await expect(page).toHaveURL(/\/investigations\/CS-2026-0142$/);
  });

  test("risk map exposes recorded relationships for a selected entity", async ({ page }) => {
    await page.goto("/laboratory");
    const map = page.getByRole("region", { name: "Privacy Risk Map" });
    await map.getByLabel("Inspect entity").selectOption("fnd-macie-0142");
    await expect(map).toContainText("classified as sensitive");
    await expect(map).toContainText("opened investigation");
  });

  test("active investigations and recent events render from the API", async ({ page }) => {
    await page.goto("/laboratory");
    await expect(page.getByRole("region", { name: "Active investigations" }).getByRole("link", { name: "CS-2026-0142" })).toBeVisible();
    // Other tests add events to the shared local API, so assert behaviour rather than a specific fixture row.
    await expect(page.getByRole("region", { name: "Recent security events" }).getByTitle("Correlation ID").first()).toHaveText(/^(corr|web|req|lab)-/);
  });

  test("referral shortcut navigates to the flagship case", async ({ page }) => {
    await page.goto("/laboratory");
    await page.getByRole("region", { name: /Consent & Secure Referral/ }).getByRole("link", { name: "Open investigation" }).click();
    await expect(page).toHaveURL(/CS-2026-0142$/);
  });
});
