import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { newRoom, newUser, oldSecretToken, savedShapes } from "./helpers";

/** Closes the welcome dialog and quick tips, then waits for the live connection. */
async function openBoard(page: Page) {
    await page.getByRole("button", { name: "Get Started" }).click();
    const tips = page.getByRole("button", { name: "Close quick tips" });
    if (await tips.isVisible()) await tips.click();
    await expect(page.getByText("Connected", { exact: true })).toBeVisible();
}

/**
 * Counts strongly coloured pixels (shape strokes, not the grey grid or white background)
 * inside a rectangle given in page coordinates.
 */
function inkIn(page: Page, area: { x1: number; y1: number; x2: number; y2: number }) {
    return page.evaluate(({ x1, y1, x2, y2 }) => {
        const canvas = document.querySelector("canvas")!;
        const box = canvas.getBoundingClientRect();
        const sx = canvas.width / box.width;
        const sy = canvas.height / box.height;
        const left = Math.round((x1 - box.left) * sx);
        const top = Math.round((y1 - box.top) * sy);
        const w = Math.max(1, Math.round((x2 - x1) * sx));
        const h = Math.max(1, Math.round((y2 - y1) * sy));
        const data = canvas.getContext("2d")!.getImageData(left, top, w, h).data;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
            const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
            if (Math.max(r, g, b) - Math.min(r, g, b) > 80) count++;
        }
        return count;
    }, area);
}

test("a shape syncs live to a second tab and stays in place after a reload", async ({ page, context }) => {
    const user = await newUser();

    // Sign in and create a room through the UI.
    await page.goto("/signin");
    await page.getByPlaceholder("you@example.com").fill(user.email);
    await page.getByPlaceholder("••••••••").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/room");
    await page.getByPlaceholder("Enter Room Name").fill(`e2e-${randomBytes(4).toString("hex")}`);
    await page.getByRole("button", { name: "Create New Room" }).click();
    await page.waitForURL(/\/canvas\/\d+$/);
    const roomId = page.url().split("/").pop()!;
    await openBoard(page);

    // A second tab on the same board.
    const second = await context.newPage();
    await second.goto(page.url());
    await openBoard(second);

    // Where the rectangle goes, and a thin band along its left edge to look for it.
    const box = (await page.locator("canvas").boundingBox())!;
    const start = { x: box.x + box.width * 0.35, y: box.y + box.height * 0.3 };
    const end = { x: box.x + box.width * 0.55, y: box.y + box.height * 0.55 };
    const leftEdge = { x1: start.x - 4, y1: start.y + 10, x2: start.x + 4, y2: end.y - 10 };
    const inside = { x1: start.x + 20, y1: start.y + 20, x2: end.x - 20, y2: end.y - 20 };
    expect(await inkIn(second, leftEdge)).toBe(0);

    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 10 });
    await page.mouse.up();

    // Appears live in the second tab, and is saved.
    await expect.poll(() => inkIn(second, leftEdge)).toBeGreaterThan(0);
    await expect.poll(async () => (await savedShapes(roomId)).filter((s) => s.type === "rect").length).toBe(1);

    // After a reload it is drawn again in the same place.
    await page.reload();
    await openBoard(page);
    await expect.poll(() => inkIn(page, leftEdge)).toBeGreaterThan(0);
    expect(await inkIn(page, inside)).toBe(0);
});

test("a rejected login is noticed even if the connection never closes", async ({ page }) => {
    // Imitates the live site, where the server's message arrives but its close can get lost.
    await page.routeWebSocket(/token=/, (ws) => {
        ws.send(JSON.stringify({ type: "unauthorized", message: "Please sign in again" }));
    });
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("authToken", "rejected"));
    await page.goto("/canvas/1");
    await page.waitForURL((url) => url.pathname === "/signin" && url.searchParams.get("expired") === "1");
});

test("a rejected login is sent to sign in and comes back to the board", async ({ page }) => {
    const user = await newUser();
    const roomId = await newRoom(user.token);

    // A login the server no longer accepts, like one signed with the old secret.
    await page.goto("/");
    await page.evaluate((token) => localStorage.setItem("authToken", token), oldSecretToken(user.userId));
    await page.goto(`/canvas/${roomId}`);

    await page.waitForURL((url) => url.pathname === "/signin");
    const url = new URL(page.url());
    expect(url.searchParams.get("next")).toBe(`/canvas/${roomId}`);
    expect(url.searchParams.get("expired")).toBe("1");
    await expect(page.getByRole("status")).toHaveText("Your session has ended. Please sign in again.");
    expect(await page.evaluate(() => localStorage.getItem("authToken"))).toBeNull();

    await page.getByPlaceholder("you@example.com").fill(user.email);
    await page.getByPlaceholder("••••••••").fill(user.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(`**/canvas/${roomId}`);
    await openBoard(page);
});
