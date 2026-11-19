import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 4317);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      // Backend in explicitly synthetic mode with demo identities (never used against AWS).
      // E2E_BACKEND=ts runs the TypeScript Lambda backend through its local API Gateway adapter.
      command:
        process.env.E2E_BACKEND === "ts"
          ? "cd ../backend-ts && PORT=8787 npm run start:local"
          : "DATA_MODE=synthetic AUTH_MODE=demo ../backend/.venv/bin/uvicorn careshield.api.main:app --app-dir ../backend --port 8787",
      url: "http://127.0.0.1:8787/api/health",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `npm run start -- -p ${PORT}`,
      url: `http://127.0.0.1:${PORT}/laboratory`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
