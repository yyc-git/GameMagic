import { defineConfig, devices } from "@playwright/test";
import * as path from "node:path";

const port = Number(process.env.GM_E2E_PORT || 43110);
const projectsDir = path.join(process.cwd(), ".tmp", "pw-projects");

export default defineConfig({
  testDir: path.join(__dirname, "e2e"),
  timeout: 180000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "off",
    headless: true
  },
  webServer: {
    command: "node --import tsx packages/gm-daemon/src/index.ts",
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      GM_PORT: String(port),
      GM_PROJECTS_DIR: projectsDir,
      GM_REPO_ROOT: process.cwd()
    }
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }]
});
