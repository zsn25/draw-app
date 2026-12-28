import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { nextPath } from "../apps/excelidraw-frontend/lib/nextPath";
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

/** Opens a room's board (a new room by default), signed in as a new user. */
async function openNewBoard(page: Page, existingRoom?: string) {
    const user = await newUser();
    const roomId = existingRoom ?? (await newRoom(user.token));
    await page.goto("/");
    await page.evaluate((token) => localStorage.setItem("authToken", token), user.token);
    await page.goto(`/canvas/${roomId}`);
    await openBoard(page);
    return { user, roomId };
}

test("shapes land under the pointer, also near the bottom and after resizing", async ({ page }) => {
    await openNewBoard(page);
    const canvas = page.locator("canvas");
    // Draws a rectangle and checks that ink appears along its bottom edge, where the pointer was.
    const drawAndCheck = async (left: number) => {
        await page.getByRole("button", { name: "Rectangle", exact: true }).click();
        const size = (await canvas.boundingBox())!;
        await canvas.hover({ position: { x: left, y: size.height * 0.5 } });
        const box = (await canvas.boundingBox())!;
        const end = { x: box.x + left + 80, y: box.y + Math.round(box.height * 0.8) };
        await page.mouse.down();
        await page.mouse.move(end.x, end.y, { steps: 5 });
        await page.mouse.up();
        const edge = { x1: end.x - 70, y1: end.y - 3, x2: end.x - 10, y2: end.y + 3 };
        await expect.poll(() => inkIn(page, edge)).toBeGreaterThan(50);
    };
    await drawAndCheck(200);
    await page.setViewportSize({ width: 1000, height: 600 });
    await drawAndCheck(200);
});

test("the people counter is right when others join and leave", async ({ page, browser }) => {
    const people = (p: Page) => p.getByTitle("People on this board");
    // The first count can arrive before the board is listening. Here it always does.
    await page.routeWebSocket(/token=/, (ws) => {
        const server = ws.connectToServer();
        let asked = false;
        ws.onMessage((message) => {
            if (String(message).includes("get_participant_count")) asked = true;
            server.send(message);
        });
        server.onMessage((message) => {
            if (asked || !String(message).includes("participant_count_update")) ws.send(message);
        });
    });
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    const { roomId } = await openNewBoard(other);
    await openNewBoard(page, roomId);
    await expect(people(page)).toHaveText("2");
    await expect(people(other)).toHaveText("2");

    // Closing the page counts right away.
    await other.goto("/room");
    await expect(people(page)).toHaveText("1");

    // So does going back to the rooms page from within the site.
    await other.getByPlaceholder("Enter Room ID").fill(roomId);
    await other.getByRole("button", { name: "Join Room" }).click();
    await openBoard(other);
    await expect(people(page)).toHaveText("2");
    await other.goBack();
    await other.waitForURL("**/room");
    await expect(people(page)).toHaveText("1");
    await otherContext.close();
});

test("the board opens in place, without sliding or scrolling", async ({ page }) => {
    await openNewBoard(page);
    await expect(page.locator("body")).toHaveCSS("transition-duration", "0s");
    const scrolled = await page.locator("canvas").evaluate((canvas) => {
        const area = canvas.parentElement!;
        area.appendChild(Object.assign(document.createElement("div"), { style: "position:absolute;top:100%;height:50px;width:1px" }));
        area.scrollTop = 3;
        return area.scrollTop;
    });
    expect(scrolled).toBe(0);
});

test("the background grid covers the whole board and moves with the drawing", async ({ page }) => {
    await openNewBoard(page);
    const canvas = page.locator("canvas");
    // Where the grid lines are, in pixels from the left and from the top.
    const grid = () => canvas.evaluate((element) => {
        const { width, height } = element as HTMLCanvasElement;
        const { data } = (element as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, width, height);
        const lines = (length: number, across: number, at: (i: number, j: number) => number) => {
            const found: number[] = [];
            for (let i = 0; i < length; i++) {
                let line = true;
                for (let j = 0; j < across && line; j++) line = data[at(i, j) * 4]! < 255;
                // A line can be two pixels wide.
                if (line && i - (found.at(-1) ?? -9) > 2) found.push(i);
            }
            return found;
        };
        return { width, height, x: lines(width, height, (x, y) => y * width + x), y: lines(height, width, (y, x) => y * width + x) };
    });
    // Lines all the way across, one of them through the given point.
    const expectGrid = async (spacing: number, through: (width: number, height: number) => { x: number; y: number }) => {
        await expect(async () => {
            const { width, height, x, y } = await grid();
            const point = through(width, height);
            for (const [lines, size, middle] of [[x, width, point.x], [y, height, point.y]] as const) {
                expect(lines[0]).toBeLessThanOrEqual(spacing + 1);
                expect(lines.at(-1)).toBeGreaterThanOrEqual(size - spacing - 2);
                expect(Math.abs(lines.length - size / spacing)).toBeLessThan(2);
                expect(Math.min(...lines.map((line) => Math.abs(line - middle)))).toBeLessThan(2);
            }
        }).toPass({ timeout: 5_000 });
    };
    await expectGrid(50, (width, height) => ({ x: width / 2, y: height / 2 }));

    // Zooming in around a point near the corner moves the middle of the drawing, and the grid.
    await canvas.hover({ position: { x: 2, y: 20 } });
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
    const zoom = 1.1 ** 3;
    await expectGrid(50 * zoom, (width, height) => ({ x: 2 + (width / 2 - 2) * zoom, y: 20 + (height / 2 - 20) * zoom }));
});

test("other people's cursors show where they point, at any zoom", async ({ page, browser }) => {
    test.setTimeout(60_000); // includes waiting for an idle cursor to go away
    const { user, roomId } = await openNewBoard(page);
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    await openNewBoard(other, roomId);

    // Positions are measured from each page's own canvas, and hover() waits for it to stop
    // moving: the page slides into place as it opens.
    const canvas = page.locator("canvas");
    const size = (await canvas.boundingBox())!;
    const target = { x: Math.round(size.width * 0.4), y: Math.round(size.height * 0.6) };
    await canvas.hover({ position: { x: target.x - 100, y: target.y - 100 } });
    await canvas.hover({ position: target });

    // The arrow's tip is the top left corner of the cursor.
    const cursor = other.getByTestId("cursor");
    const view = other.locator("canvas");
    const distanceTo = async (x: number, y: number) => {
        const [at, board] = await Promise.all([cursor.boundingBox(), view.boundingBox()]);
        return at && board ? Math.hypot(at.x - board.x - x, at.y - board.y - y) : Infinity;
    };
    await expect(cursor).toHaveText(user.name);
    // The site-wide transition would make it trail behind the pointer.
    await expect(cursor).toHaveCSS("transition-duration", "0s");
    await expect.poll(() => distanceTo(target.x, target.y)).toBeLessThan(4);
    await expect(page.getByTestId("cursor")).toHaveCount(0);

    // Zooming in around a point near the corner moves the target, and the cursor with it.
    const around = { x: 2, y: 20 };
    await view.hover({ position: around });
    for (let i = 0; i < 3; i++) await other.mouse.wheel(0, -100);
    const zoomed = (from: number, to: number) => from + (to - from) * 1.1 ** 3;
    await expect.poll(() => distanceTo(zoomed(around.x, target.x), zoomed(around.y, target.y))).toBeLessThan(5);

    // It goes away when the pointer leaves the board.
    await page.getByRole("button", { name: "Share" }).hover();
    await expect(cursor).toHaveCount(0);

    // And when someone stops moving for a while.
    await canvas.hover({ position: target });
    await expect(cursor).toHaveCount(1);
    await expect(cursor).toHaveCount(0, { timeout: 13_000 });

    // And right away when they leave the page.
    await canvas.hover({ position: { x: target.x - 10, y: target.y } });
    await expect(cursor).toHaveCount(1);
    await page.goto("/");
    await expect(cursor).toHaveCount(0);
    await otherContext.close();
});

test("the Share button copies the board's link", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openNewBoard(page);

    await page.getByRole("button", { name: "Share" }).click();
    await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("Board link copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
    await expect(page.getByRole("button", { name: "Share" })).toBeVisible();
});

test("if copying is blocked, the link is shown to copy by hand", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.addInitScript(() => {
        navigator.clipboard.writeText = () => Promise.reject(new Error("blocked"));
    });
    await openNewBoard(page);

    await page.getByRole("button", { name: "Share" }).click();
    const link = page.getByRole("textbox", { name: "Board link" });
    await expect(link).toHaveValue(page.url());
    await expect(page.getByRole("button", { name: "Link copied" })).toBeHidden();

    // It is selected, and the board's own Ctrl+C (copy shapes) doesn't get in the way.
    await page.keyboard.press("ControlOrMeta+c");
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());

    await page.keyboard.press("Escape");
    await expect(link).toBeHidden();
});

test("someone new who opens a board link gets to the board after signing up", async ({ page }) => {
    const owner = await newUser();
    const board = `/canvas/${await newRoom(owner.token)}`;
    const id = randomBytes(4).toString("hex");
    const email = `drawsync.tester.${id}@example.com`;
    const password = `Pw!${randomBytes(6).toString("hex")}`;

    await page.goto(board);
    await page.waitForURL((url) => url.pathname === "/signin");
    await page.getByRole("link", { name: "create a new account" }).click();
    await page.waitForURL((url) => url.pathname === "/signup");
    await page.getByPlaceholder("Enter your name").fill(`Tester ${id}`);
    await page.getByPlaceholder("you@example.com").fill(email);
    await page.getByPlaceholder("••••••••").fill(password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account" }).click();

    await page.waitForURL((url) => url.pathname === "/signin");
    await page.getByPlaceholder("you@example.com").fill(email);
    await page.getByPlaceholder("••••••••").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(`**${board}`);
    await openBoard(page);
});

test("signing in only continues to pages on this site", () => {
    const next = (value: string) => nextPath(`?next=${encodeURIComponent(value)}`);
    expect(next("/canvas/12")).toBe("/canvas/12");
    expect(nextPath("")).toBeNull();
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/.//evil.example", "javascript:alert(1)"]) {
        expect(next(bad), bad).toBeNull();
    }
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
