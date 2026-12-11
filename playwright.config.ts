import { defineConfig, devices } from "@playwright/test";

const CI = !!process.env.CI;

// Locally the servers start in dev mode, or the ones you already have running are reused.
// In CI they run from production builds (`pnpm build` first).
const server = (app: string, port: number) => ({
    command: `pnpm --filter ${app} ${CI ? "start" : "dev"}`,
    port,
    reuseExistingServer: !CI,
    timeout: 180_000,
    stdout: "ignore" as const,
    stderr: "pipe" as const,
});

export default defineConfig({
    testDir: "./tests",
    fullyParallel: false,
    workers: 1,
    forbidOnly: CI,
    retries: CI ? 1 : 0,
    reporter: CI ? [["list"], ["github"], ["html", { open: "never" }]] : "list",
    use: {
        baseURL: "http://localhost:3001",
        trace: "retain-on-failure",
    },
    projects: [
        { name: "api", testMatch: /api\.spec\.ts/ },
        {
            name: "browser",
            testMatch: /board\.spec\.ts/,
            // PW_CHANNEL=msedge (or chrome) uses an installed browser instead of Playwright's Chromium.
            use: { ...devices["Desktop Chrome"], channel: process.env.PW_CHANNEL || undefined },
        },
    ],
    webServer: [
        server("http-backend", 3002),
        server("ws-backend", 8081),
        server("excelidraw-frontend", 3001),
    ],
});
