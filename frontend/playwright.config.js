import { defineConfig } from "@playwright/test";
import process from "node:process";

const frontendPort = process.env.E2E_FRONTEND_PORT || "5179";

export default defineConfig({
  testDir: "./e2e",
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${frontendPort}`,
    channel: "chrome",
    headless: true,
    viewport: { width: 1280, height: 800 },
    trace: "off",
  },
});
