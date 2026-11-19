import { expect, test } from "@playwright/test";

test("root redirects to the Laboratory", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/laboratory$/);
  await expect(page.getByRole("heading", { level: 1, name: "The Privacy Laboratory" })).toBeVisible();
});

test("security headers are set", async ({ request }) => {
  const res = await request.get("/laboratory");
  expect(res.headers()["x-frame-options"]).toBe("DENY");
  expect(res.headers()["x-content-type-options"]).toBe("nosniff");
  expect(res.headers()["x-powered-by"]).toBeUndefined();
});
