import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const PAGES = [
  { label: "Laboratory Overview", path: "/laboratory", heading: "The Privacy Laboratory" },
  { label: "Privacy Discovery", path: "/discovery", heading: "Privacy Discovery" },
  { label: "Specimen Investigation", path: "/investigations", heading: "Specimen Investigation" },
  { label: "Threat Intelligence", path: "/threats", heading: "Threat Intelligence" },
  { label: "AI Security Analyst", path: "/ai-analyst", heading: "AI Security Analyst" },
  { label: "Audit & Compliance", path: "/audit", heading: "Audit & Compliance" },
];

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

test("floating navigation reaches every page", async ({ page, isMobile }) => {
  await page.goto("/laboratory");
  const nav = page.getByRole("navigation", { name: isMobile ? "Primary mobile" : "Primary", exact: true });
  for (const p of PAGES) {
    await nav.getByRole("link", { name: p.label }).click();
    await expect(page).toHaveURL(new RegExp(`${p.path}$`));
    await expect(page.getByRole("heading", { level: 1, name: p.heading })).toBeVisible();
    await expect(nav.getByRole("link", { name: p.label })).toHaveAttribute("aria-current", "page");
  }
});

test("shell has no serious accessibility violations", async ({ page }) => {
  await page.goto("/laboratory");
  await page.getByRole("heading", { level: 1 }).waitFor();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const report = serious.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${n.target.join(" ")} — ${n.failureSummary?.split("\n").slice(-1)[0] ?? ""}`),
  );
  expect(report).toEqual([]);
});

test("no horizontal page overflow", async ({ page }) => {
  await page.goto("/laboratory");
  await page.getByText(/Synthetic demo/).first().waitFor({ state: "attached" });
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  expect(scroll).toBeLessThanOrEqual(inner);
});

test("settings shows identity and honest integration status", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("region", { name: "Identity" })).toContainText("Security Analyst");
  await expect(page.getByRole("region", { name: "AWS integrations" })).toContainText("Amazon Bedrock");
  await expect(page.getByRole("region", { name: "AWS integrations" })).toContainText("not evaluated");
});
