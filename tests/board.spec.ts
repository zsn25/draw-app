import { expect, test, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { nextPath } from "../apps/excelidraw-frontend/lib/nextPath";
import { CreateUserSchema } from "../packages/common/src/types";
import { connect, newRoom, newUser, oldSecretToken, post, savedShapes } from "./helpers";

/** Waits for the live connection, and closes the welcome dialog of a first visit. */
async function openBoard(page: Page) {
    await expect(page.getByText("Connected", { exact: true })).toBeVisible();
    const start = page.getByRole("button", { name: "Get Started" });
    if (await start.isVisible()) await start.click();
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
    await page.getByPlaceholder("Enter Room Name", { exact: true }).fill(`e2e-${randomBytes(4).toString("hex")}`);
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
    await other.locator("form input").fill(roomId);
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

/** A new room with a red rectangle and a green circle in it, at the given places. */
async function roomWithShapes(rect: { x: number; y: number }, circle: { x: number; y: number }) {
    const user = await newUser();
    const roomId = await newRoom(user.token);
    const style = (color: string) => ({ fillColor: color, strokeColor: color, strokeWidth: 2, strokeStyle: { type: "solid", width: 2 }, opacity: 1 });
    const client = connect(user.token);
    await client.opened;
    client.send({ type: "join_room", roomId });
    await expect.poll(() => client.messages.some((m) => m.type === "participant_count_update")).toBe(true);
    client.send({ type: "draw", roomId, shape: { id: randomBytes(8).toString("hex"), type: "rect", ...rect, width: 100, height: 60, style: style("#ff0000") } });
    client.send({ type: "draw", roomId, shape: { id: randomBytes(8).toString("hex"), type: "circle", centerX: circle.x, centerY: circle.y, radius: 40, style: style("#00aa00") } });
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(2);
    client.ws.close();
    return roomId;
}

/** Exports the board as PNG and measures the picture: its size, and the box around each colour in it. */
async function downloadPicture(page: Page) {
    await chooseInMenu(page, "Export image");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "PNG", exact: true }).click()]);
    const base64 = (await readFile(await download.path())).toString("base64");
    const picture = await page.evaluate(async (data) => {
        const blob = await (await fetch("data:image/png;base64," + data)).blob();
        const image = await createImageBitmap(blob);
        const canvas = new OffscreenCanvas(image.width, image.height);
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
        const boxes: Record<string, { left: number; top: number; right: number; bottom: number }> = {};
        // Pixels that aren't white near the top right corner, where the tests draw nothing.
        let stray = 0;
        for (let i = 0; i < pixels.length; i += 4) {
            const [r, g, b, a] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!];
            const kind = a < 255 ? "see-through"
                : r === 255 && g === 255 && b === 255 ? "white"
                : r === 255 && g === 0 && b === 0 ? "red"
                : r === 0 && g === 170 && b === 0 ? "green"
                : r > 240 && g > 200 && b < 120 ? "yellow"
                : b > r + 60 ? "blue"
                : "other";
            const x = (i / 4) % image.width, y = Math.floor(i / 4 / image.width);
            if (kind !== "white" && x > image.width / 4 && y < image.height / 4) stray++;
            const box = (boxes[kind] ??= { left: x, top: y, right: x, bottom: y });
            box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
            box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
        }
        return { width: image.width, height: image.height, boxes, stray };
    }, base64);
    return { name: download.suggestedFilename(), ...picture };
}

test("Export image saves the whole drawing, without the grid or outlines", async ({ page }) => {
    // Both shapes are outside what the board shows when it opens.
    const roomId = await roomWithShapes({ x: -900, y: -700 }, { x: 700, y: 500 });
    await openNewBoard(page, roomId);
    // Text being typed is selected, so it has an outline on the board.
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.locator("canvas").click({ position: { x: 500, y: 300 } });
    await expect(page.getByLabel("Text on the board")).toBeFocused();
    await page.keyboard.type("Hello");
    await expect.poll(async () => (await savedShapes(roomId)).some((s) => s.type === "text" && s.text === "Hello")).toBe(true);

    const picture = await downloadPicture(page);
    expect(picture.name).toBe(`drawsync-board-${roomId}.png`);
    const { red, green, blue, yellow } = picture.boxes;
    expect(blue, "the text").toBeTruthy();
    expect(yellow, "the selection").toBeUndefined();
    expect(picture.stray, "the grid").toBe(0);
    expect(picture.boxes["see-through"]).toBeUndefined();
    // Twice the size on the board: 1640 by 1240 from the rectangle's corner to the circle's edge.
    expect(Math.abs(green!.right - red!.left - 1640 * 2)).toBeLessThan(8);
    expect(Math.abs(green!.bottom - red!.top - 1240 * 2)).toBeLessThan(8);
    // The same small margin on every side.
    const margins = [red!.left, red!.top, picture.width - 1 - green!.right, picture.height - 1 - green!.bottom];
    expect(Math.min(...margins)).toBeGreaterThan(20);
    expect(Math.max(...margins)).toBeLessThan(60);

    // Zooming in changes nothing.
    await page.locator("canvas").hover({ position: { x: 200, y: 200 } });
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
    expect(await downloadPicture(page)).toEqual(picture);
});

test("Export image scales a very large drawing down to fit", async ({ page }) => {
    const roomId = await roomWithShapes({ x: -20_000, y: -3_000 }, { x: 20_000, y: 3_000 });
    await openNewBoard(page, roomId);
    const { width, height, boxes } = await downloadPicture(page);
    expect(Math.max(width, height)).toBeLessThanOrEqual(8192);
    expect(width * height).toBeLessThanOrEqual(4096 * 4096);
    expect(boxes.red!.left).toBeLessThan(width * 0.01);
    expect(boxes.green!.right).toBeGreaterThan(width * 0.99);
});

test("Export image on an empty board says that it is empty", async ({ page }) => {
    await openNewBoard(page);
    // Clicking with the Text tool without typing starts an empty text, which doesn't count.
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.locator("canvas").click({ position: { x: 500, y: 300 } });
    let downloads = 0;
    page.on("download", () => downloads++);
    await chooseInMenu(page, "Export image");
    await expect(page.getByText("The board is empty")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("The board is empty")).toHaveCount(0, { timeout: 6_000 });
    expect(downloads).toBe(0);
});

test("nothing covers the drawing tools, on phones or larger screens", async ({ page }) => {
    await openNewBoard(page);
    const tools = ["Select", "Hand", "Pencil", "Rectangle", "Diamond", "Circle", "Arrow", "Line", "Text", "Eraser", "Color Picker", "Undo", "Zoom in", "Menu"];
    for (const [width, height] of [[320, 568], [360, 640], [390, 780], [640, 360], [768, 1024], [1280, 720]] as const) {
        await page.setViewportSize({ width, height });
        const covered = await page.evaluate((names) => names.filter((name) => {
            const button = document.querySelector(`button[aria-label="${name}"], button[title="${name}"]`)!;
            const box = button.getBoundingClientRect();
            // Its middle and near its corners, where that part of it is on the screen
            return [[0.5, 0.5], [0.15, 0.15], [0.85, 0.15], [0.15, 0.85], [0.85, 0.85]].some(([x, y]) => {
                const at = { x: box.left + box.width * x!, y: box.top + box.height * y! };
                if (at.x < 0 || at.x >= innerWidth) return false;
                return !button.contains(document.elementFromPoint(at.x, at.y));
            });
        }), tools);
        expect(covered, `covered at ${width} x ${height}`).toEqual([]);
        if (width >= 360) {
            for (const name of tools) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
        }
    }
    // The labels only tell something, so drawing starts under them as well.
    await page.setViewportSize({ width: 390, height: 780 });
    const label = (await page.getByText("Connected", { exact: true }).boundingBox())!;
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, { x: label.x + 10, y: label.y + 10 })).toBe("CANVAS");
});

/** Presses the mouse at one point of the board and lets go at another. */
async function dragOnBoard(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
    await page.locator("canvas").hover({ position: from });
    const box = (await page.locator("canvas").boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(box.x + to.x, box.y + to.y, { steps: 5 });
    await page.mouse.up();
}

test("joining a room by its name or number opens its board", async ({ page }) => {
    const user = await newUser();
    // Names can have spaces and symbols, which need care in an address.
    const name = `Plan? ${Math.random().toString(36).slice(2, 10)} 50%/a`;
    const room = await post("/room", { name }, { Authorization: `Bearer ${user.token}` });
    const roomId = String(room.json.roomId);
    await page.goto("/");
    await page.evaluate((token) => localStorage.setItem("authToken", token), user.token);

    for (const typed of [name, ` ${name} `, roomId]) {
        await page.goto("/room");
        await page.locator("form input").fill(typed);
        await page.getByRole("button", { name: "Join Room" }).click();
        await page.waitForURL(`**/canvas/${roomId}`);
        await expect(page.getByText(`Room: ${roomId}`, { exact: true })).toBeVisible();
    }

    await page.goto("/room");
    await page.locator("form input").fill("no such room here");
    await page.getByRole("button", { name: "Join Room" }).click();
    await expect(page.getByText("There is no room called \"no such room here\"")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/room");
});

test("signing out works from a board and the rooms page, and closes boards in other tabs", async ({ page, context }) => {
    const signOut = page.getByRole("button", { name: "Sign out" });
    const { user, roomId } = await openNewBoard(page);
    // The board's top bar and menu still fit on a small phone.
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(page.getByRole("button", { name: "Share" })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await signOut.scrollIntoViewIfNeeded();
    await expect(signOut).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);

    const secondTab = await context.newPage();
    await secondTab.goto(`/canvas/${roomId}`);
    await openBoard(secondTab);
    await signOut.click();
    await page.waitForURL("**/signin");
    expect(await page.evaluate(() => localStorage.getItem("authToken"))).toBeNull();
    await secondTab.waitForURL("**/signin?next=*");
    // Going back doesn't bring the board back.
    await page.goBack();
    await page.waitForURL("**/signin?next=*");

    // Not offered to someone who isn't signed in.
    await page.goto("/room");
    await expect(page.getByRole("button", { name: "Join Room" })).toBeVisible();
    await expect(signOut).toHaveCount(0);
    await page.evaluate((token) => localStorage.setItem("authToken", token), user.token);
    await page.reload();
    await signOut.click();
    await page.waitForURL("**/signin");
    expect(await page.evaluate(() => localStorage.getItem("authToken"))).toBeNull();
});

test("the sign-in and sign-up pages offer nothing that doesn't work", async ({ page }) => {
    for (const [path, button] of [["/signin", "Sign in"], ["/signup", "Create account"]] as const) {
        await page.goto(path);
        await expect(page.getByRole("button", { name: button })).toBeVisible();
        await expect(page.locator('a[href="#"]')).toHaveCount(0);
        // No "Remember me", as every login is remembered until signing out, and no terms to agree to.
        await expect(page.getByRole("checkbox")).toHaveCount(0);
    }
});

test("the sign-up page tells every password rule before you press the button", async ({ page }) => {
    await page.goto("/signup");
    const password = page.getByLabel("Password");
    await expect(password).toHaveAccessibleDescription(
        "At least 8 characters, with a capital letter, a small letter and a symbol such as ! ? @ or #",
    );
    // The API's own rules: following the hint is enough, with any symbol it names, and all of it is needed.
    const accepted = (password: string) => CreateUserSchema.safeParse({ name: "Tester", email: "tester@example.com", password }).success;
    for (const good of ["Abcdefg!", "Abcdefg?", "Abcdefg@", "Abcdefg#"]) expect(accepted(good), good).toBe(true);
    for (const bad of ["Abcdef!", "abcdefg!", "ABCDEFG!", "Abcdefgh"]) expect(accepted(bad), bad).toBe(false);
});

test("a board that doesn't exist says so instead of opening empty", async ({ page }) => {
    const user = await newUser();
    await page.goto("/");
    await page.evaluate((token) => localStorage.setItem("authToken", token), user.token);
    const message = page.getByRole("heading", { name: "This board doesn't exist" });

    // By typing its number
    await page.goto("/room");
    await page.locator("form input").fill("2147483000");
    await page.getByRole("button", { name: "Join Room" }).click();
    await expect(message).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);
    await page.getByRole("link", { name: "Go to rooms" }).click();
    await page.waitForURL("**/room");

    // By a link that is wrong
    for (const wrong of ["not-a-number", "99999999999999"]) {
        await page.goto(`/canvas/${wrong}`);
        await expect(message).toBeVisible();
    }

    // A board that does exist opens as usual afterwards.
    await page.goto(`/canvas/${await newRoom(user.token)}`);
    await openBoard(page);
    await expect(message).toHaveCount(0);
});

test("on a phone, two fingers zoom and move the board with any tool, and draw nothing", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    const { roomId } = await openNewBoard(page);
    const box = (await page.locator("canvas").boundingBox())!;
    const cdp = await context.newCDPSession(page);
    type Point = [number, number];
    const send = (type: "touchStart" | "touchMove" | "touchEnd", points: Point[]) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x: box.x + x, y: box.y + y, id })) });
    /** Fingers go down one after the other, move together in small steps, and are lifted one by one. */
    const fingers = async (from: Point[], to: Point[]) => {
        for (let n = 1; n <= from.length; n++) await send("touchStart", from.slice(0, n));
        for (let i = 1; i <= 5; i++) {
            await send("touchMove", from.map(([x, y], f) => [x + ((to[f]![0] - x) * i) / 5, y + ((to[f]![1] - y) * i) / 5]));
        }
        for (let n = to.length - 1; n >= 0; n--) await send("touchEnd", to.slice(0, n));
    };
    const pick = (name: string) => page.getByRole("button", { name, exact: true }).tap();
    const inkAt = (x: number, y1: number, y2: number) => inkIn(page, { x1: box.x + x - 4, y1: box.y + y1, x2: box.x + x + 4, y2: box.y + y2 });
    const paths = async () => (await savedShapes(roomId)).filter((s) => s.type === "path");

    // One finger draws, in the chosen color.
    await pick("Pencil");
    await pick("Colors and lines");
    await pick("Red stroke");
    await pick("Colors and lines");
    await fingers([[150, 300]], [[150, 380]]);
    await expect.poll(async () => (await paths()).length).toBe(1);
    const [drawn] = await paths();
    expect((drawn as any).style?.strokeColor).toBe("#E03131");

    // Spreading two fingers to twice the distance makes everything twice as large, around their middle.
    await fingers([[100, 410], [200, 410]], [[50, 410], [250, 410]]);
    await expect.poll(() => inkAt(150, 200, 290)).toBeGreaterThan(50);
    expect(await inkAt(150, 356, 400)).toBe(0);

    // Moving both moves the board, also when they start on a drawing. Every tool leaves it as it was.
    let x = 150;
    for (const tool of ["Line", "Eraser", "Text", "Color Picker", "Hand"]) {
        await pick(tool);
        const to = x === 150 ? 210 : 150;
        await fingers([[x, 270], [x + 80, 270]], [[to, 270], [to + 80, 270]]);
        await expect.poll(() => inkAt(to, 200, 340), tool).toBeGreaterThan(50);
        expect(await inkAt(x, 200, 340), tool).toBe(0);
        x = to;
    }

    // With the hand, one finger moves the board too.
    await fingers([[x, 270]], [[150, 270]]);
    await expect.poll(() => inkAt(150, 200, 340)).toBeGreaterThan(50);

    // The color picker takes over the color of the drawing you tap.
    await pick("Pencil");
    await pick("Colors and lines");
    await pick("Green stroke");
    await pick("Colors and lines");
    await pick("Color Picker");
    await fingers([[150, 270]], [[150, 270]]);
    await pick("Rectangle");
    await fingers([[200, 400]], [[260, 450]]);
    await expect.poll(async () => (await savedShapes(roomId)).filter((s) => s.type === "rect").map((s: any) => s.style.strokeColor)).toEqual(["#E03131"]);

    // And the eraser still erases with a tap.
    expect(await paths()).toEqual([drawn]);
    expect(await savedShapes(roomId)).toHaveLength(2);
    await pick("Eraser");
    await fingers([[150, 270]], [[150, 270]]);
    await expect.poll(async () => (await paths()).length).toBe(0);
    await context.close();
});

test("the toolbar stays above the phone's own buttons", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    await openNewBoard(page);
    const toolBottom = async () => {
        const tool = (await page.getByRole("button", { name: "Pencil", exact: true }).boundingBox())!;
        return tool.y + tool.height;
    };
    expect(await toolBottom()).toBeLessThan(780);
    // Some phones draw their buttons over the bottom of the page, and tell how high they are.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride" as any, { insets: { bottom: 48 } });
    await expect.poll(toolBottom).toBeLessThan(780 - 48);
    // Others leave less room than 100vh says, which only the dynamic height knows.
    expect(await page.evaluate(() => {
        const board = document.querySelector("canvas")!.parentElement!.parentElement!;
        const rules = [...document.styleSheets].flatMap((sheet) => {
            const all = (list: CSSRuleList): CSSRule[] => [...list].flatMap((r) => [r, ...("cssRules" in r ? all((r as CSSGroupingRule).cssRules) : [])]);
            return all(sheet.cssRules);
        });
        return rules.filter((r): r is CSSStyleRule => r instanceof CSSStyleRule && !!r.style.height && board.matches(r.selectorText)).map((r) => r.style.height);
    })).toEqual(["100dvh"]);
    await context.close();
});

test("on a phone, the Text tool opens a field to type in", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    const { roomId } = await openNewBoard(page);
    const box = (await page.locator("canvas").boundingBox())!;
    const tapBoard = (x: number, y: number) => page.touchscreen.tap(box.x + x, box.y + y);
    const texts = async () => (await savedShapes(roomId)).filter((s) => s.type === "text").map((s: any) => s.text);
    const typing = () => page.evaluate(() => document.activeElement?.matches("input, textarea") ?? false);
    await page.getByRole("button", { name: "Text", exact: true }).tap();

    // Phones only show their keyboard for a field that has the focus. Android Chrome also wants
    // the tap itself to land on it, not a script to move the focus there.
    await page.evaluate(() => {
        addEventListener("mousedown", (e) => { (window as any).tapped = (e.target as Element).tagName; }, true);
    });
    const tapped = () => page.evaluate(() => (window as any).tapped);
    await tapBoard(100, 300);
    await expect.poll(typing).toBe(true);
    expect(await tapped()).toBe("INPUT");
    // It should be where the text goes, as phones scroll it into view above the keyboard.
    const field = (await page.locator("input:focus, textarea:focus").boundingBox())!;
    expect(Math.abs(field.x - (box.x + 100))).toBeLessThan(20);
    expect(Math.abs(field.y - (box.y + 300))).toBeLessThan(20);

    // Phone keyboards insert whole words, often without telling which keys were pressed.
    await page.keyboard.insertText("Hello");
    // Tapping the text again goes on with it, which also brings back a keyboard that was closed.
    await tapBoard(110, 305);
    await page.waitForTimeout(300);
    expect(await tapped()).toBe("INPUT");
    expect(await typing()).toBe(true);
    await page.keyboard.insertText(" phonee");
    await page.keyboard.press("Backspace");
    await expect.poll(texts).toEqual(["Hello phone"]);
    await page.keyboard.press("Enter");
    expect(await typing()).toBe(false);

    // Closing the keyboard ends typing as well, and a text left empty doesn't stay.
    await tapBoard(100, 400);
    await expect.poll(typing).toBe(true);
    await page.keyboard.insertText("Second");
    await tapBoard(100, 480);
    await expect.poll(async () => (await texts()).length).toBe(3);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect.poll(texts).toEqual(["Hello phone", "Second"]);

    // One Undo takes back a whole text.
    await page.getByTitle("Undo").tap();
    await expect.poll(texts).toEqual(["Hello phone"]);
    await context.close();
});

test("text can have its own font, size, color and be bold, before and after typing", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    const { roomId } = await openNewBoard(page);
    const box = (await page.locator("canvas").boundingBox())!;
    const options = page.getByRole("group", { name: "Text options" });
    const option = (name: string) => options.getByRole("button", { name, exact: true });
    const text = async () => {
        const [shape] = (await savedShapes(roomId)).filter((s) => s.type === "text") as any[];
        return shape && { text: shape.text, font: shape.font, size: shape.fontSize, bold: shape.bold, color: shape.color };
    };
    await expect(options).toHaveCount(0);
    await page.getByRole("button", { name: "Text", exact: true }).tap();
    for (const name of ["Normal font", "Book font", "Typewriter font", "Handwriting font", "Bold", "Smaller text", "Larger text", "Red text", "Black text"]) {
        await expect(option(name)).toBeInViewport({ ratio: 1 });
    }

    // Before typing
    for (const name of ["Handwriting font", "Larger text", "Larger text", "Red text"]) await option(name).tap();
    await expect(option("Handwriting font")).toHaveAttribute("aria-pressed", "true");
    await page.touchscreen.tap(box.x + 100, box.y + 300);
    await expect(page.getByLabel("Text on the board")).toBeFocused();
    await page.keyboard.insertText("Hello");
    // While typing, without closing the keyboard
    await option("Bold").tap();
    await expect(page.getByLabel("Text on the board")).toBeFocused();
    await page.keyboard.insertText(" you");
    const typed = { text: "Hello you", font: "hand", size: 24, bold: true, color: "#D32F2F" };
    await expect.poll(text).toEqual(typed);
    await page.keyboard.press("Enter");

    // Afterwards, and Undo takes it back
    await option("Typewriter font").tap();
    await expect.poll(text).toEqual({ ...typed, font: "mono" });
    await page.getByTitle("Undo").tap();
    await expect.poll(text).toEqual(typed);

    // What is selected has a dotted outline, and none of the filled squares there used to be.
    const pixels = (wanted: number[]) => page.evaluate(([r, g, b]) => {
        const canvas = document.querySelector("canvas")!;
        const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        let count = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i] === r && data[i + 1] === g && data[i + 2] === b) count++;
        return count;
    }, wanted);
    expect(await pixels([0x4e, 0xcd, 0xc4])).toBe(0);
    expect(await pixels([0x64, 0x74, 0x8b])).toBeGreaterThan(20);

    // Touching the letters takes hold of the text, also after touching elsewhere.
    await page.getByRole("button", { name: "Hand", exact: true }).tap();
    await page.getByRole("button", { name: "Rectangle", exact: true }).tap();
    await page.touchscreen.tap(box.x + 140, box.y + 315);
    await expect(options).toBeVisible();
    expect((await savedShapes(roomId)).filter((s) => s.type === "rect")).toEqual([]);

    // Text grows when zooming in, like everything else.
    const ink = () => inkIn(page, { x1: box.x, y1: box.y + 200, x2: box.x + 390, y2: box.y + 500 });
    const before = await ink();
    await page.mouse.move(box.x + 110, box.y + 310);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
    await expect.poll(ink).toBeGreaterThan(before * 1.4);
    await context.close();
});

test("the hand moves the board with a mouse, and changes no drawing", async ({ page }) => {
    const { roomId } = await openNewBoard(page);
    const box = (await page.locator("canvas").boundingBox())!;
    const inkAt = (x: number) => inkIn(page, { x1: box.x + x - 4, y1: box.y + 210, x2: box.x + x + 4, y2: box.y + 290 });
    await dragOnBoard(page, { x: 300, y: 200 }, { x: 300, y: 300 });
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(1);
    const before = await savedShapes(roomId);

    await page.getByRole("button", { name: "Hand", exact: true }).click();
    await dragOnBoard(page, { x: 300, y: 250 }, { x: 400, y: 250 });
    await expect.poll(() => inkAt(400)).toBeGreaterThan(50);
    // Letting go ends it.
    await page.mouse.move(box.x + 600, box.y + 260);
    expect(await inkAt(400)).toBeGreaterThan(50);
    expect(await savedShapes(roomId)).toEqual(before);
});

test("a small note tells the others who is drawing, and covers nothing", async ({ page, browser }) => {
    const { user, roomId } = await openNewBoard(page);
    const otherContext = await browser.newContext({ viewport: { width: 390, height: 780 } });
    const other = await otherContext.newPage();
    await openNewBoard(other, roomId);
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    const note = other.getByText(`${user.name} is drawing`, { exact: true });
    await dragOnBoard(page, { x: 200, y: 100 }, { x: 300, y: 200 });
    await expect(note).toBeVisible();
    const covered = await other.evaluate(() => [...document.querySelectorAll("button")].filter((button) => {
        const box = button.getBoundingClientRect();
        // Hidden on this screen
        if (!box.width) return false;
        return !button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    }).map((button) => button.title || button.ariaLabel || button.textContent));
    expect(covered).toEqual([]);

    // Still drawing: the note stays for as long as new shapes keep coming.
    await page.waitForTimeout(2000);
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await dragOnBoard(page, { x: 200, y: 250 }, { x: 300, y: 300 });
    await page.waitForTimeout(2000);
    await expect(note).toBeVisible();
    // Nobody needs to be told that they are drawing themselves.
    await expect(page.getByText(user.name)).toHaveCount(0);
    await expect(page.getByText("Active Drawing")).toHaveCount(0);
    await expect(note).toHaveCount(0);
    await otherContext.close();
});

/** Whether a shape is drawn at a point of the board. Shapes are filled light blue. */
function filledAt(page: Page, point: { x: number; y: number }) {
    return page.locator("canvas").evaluate((canvas, { x, y }) => {
        const [r, , b] = (canvas as HTMLCanvasElement).getContext("2d")!.getImageData(x, y, 1, 1).data;
        return b! - r! > 15;
    }, point);
}

/** Checks what is drawn at some points, on every given page. */
async function expectFilled(pages: Page[], points: { x: number; y: number }[], expected: boolean[]) {
    for (const page of pages) {
        await expect.poll(() => Promise.all(points.map((point) => filledAt(page, point)))).toEqual(expected);
    }
}

test("Undo and Redo change only your own shapes, for everyone", async ({ page, browser }) => {
    const { roomId } = await openNewBoard(page);
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    await openNewBoard(other, roomId);
    const undo = page.getByTitle("Undo", { exact: true });
    const redo = page.getByTitle("Redo", { exact: true });
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();

    const mine = { x: 250, y: 150 }, theirs = { x: 450, y: 150 }, both = [page, other];
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await dragOnBoard(page, { x: 200, y: 100 }, { x: 300, y: 200 });
    await expectFilled(both, [mine], [true]);
    await other.getByRole("button", { name: "Rectangle", exact: true }).click();
    await dragOnBoard(other, { x: 400, y: 100 }, { x: 500, y: 200 });
    await expectFilled(both, [mine, theirs], [true, true]);

    await undo.click();
    await expectFilled(both, [mine, theirs], [false, true]);
    await expect(undo).toBeDisabled();
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(1);
    await redo.click();
    await expectFilled(both, [mine, theirs], [true, true]);
    await expect(redo).toBeDisabled();
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(2);

    // The other person moves my shape: undoing my drawing would undo their work, so it stays.
    const moved = { x: 250, y: 400 };
    await dragOnBoard(other, mine, moved);
    await expectFilled(both, [mine, moved], [false, true]);
    await undo.click();
    await expect(undo).toBeDisabled();
    await expectFilled(both, [mine, moved, theirs], [false, true, true]);
    // They can undo their move themselves.
    await other.getByTitle("Undo", { exact: true }).click();
    await expectFilled(both, [mine, moved, theirs], [true, false, true]);

    await page.reload();
    await openBoard(page);
    await expectFilled([page], [mine, moved, theirs], [true, false, true]);
    await otherContext.close();
});

test("Undo and Redo can be pressed faster than the server answers", async ({ page }) => {
    await page.routeWebSocket(/token=/, (ws) => {
        const server = ws.connectToServer();
        server.onMessage((message) => {
            setTimeout(() => ws.send(message), 500);
        });
    });
    const { roomId } = await openNewBoard(page);
    const at = { x: 250, y: 150 };
    // Late answers to earlier presses must not bring anything back, or take it away.
    const staysFilled = async (expected: boolean) => {
        const seen = new Set<boolean>();
        for (let i = 0; i < 15; i++) {
            seen.add(await filledAt(page, at));
            await page.waitForTimeout(60);
        }
        expect([...seen]).toEqual([expected]);
    };
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await dragOnBoard(page, { x: 200, y: 100 }, { x: 300, y: 200 });
    await page.keyboard.press("Control+z");
    await staysFilled(false);
    await page.keyboard.press("Control+y");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+y");
    await staysFilled(true);
    for (const key of ["z", "y", "z", "y", "z"]) {
        await page.keyboard.press(`Control+${key}`);
        await page.waitForTimeout(150);
    }
    await staysFilled(false);
    await page.getByTitle("Redo", { exact: true }).click();
    await staysFilled(true);
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(1);
});

test("Undo and Redo work for moving, resizing, erasing, cutting and typing", async ({ page }) => {
    const { roomId } = await openNewBoard(page);
    const undo = page.getByTitle("Undo", { exact: true });
    const redo = page.getByTitle("Redo", { exact: true });
    const saved = () => savedShapes(roomId);
    const first = { x: 250, y: 150 }, second = { x: 450, y: 350 };
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await dragOnBoard(page, { x: 200, y: 100 }, { x: 300, y: 200 });
    await expect.poll(async () => (await saved()).length).toBe(1);

    // Moving
    await dragOnBoard(page, first, second);
    await expectFilled([page], [first, second], [false, true]);
    await undo.click();
    await expectFilled([page], [first, second], [true, false]);
    await redo.click();
    await expectFilled([page], [first, second], [false, true]);
    await undo.click();

    // Resizing, by the bottom right corner
    await page.locator("canvas").click({ position: first });
    await dragOnBoard(page, { x: 300, y: 200 }, { x: 400, y: 300 });
    const larger = { x: 380, y: 280 };
    await expectFilled([page], [first, larger], [true, true]);
    await undo.click();
    await expectFilled([page], [first, larger], [true, false]);

    // Erasing
    await page.getByRole("button", { name: "Eraser", exact: true }).click();
    await page.locator("canvas").click({ position: first });
    await expect.poll(async () => (await saved()).length).toBe(0);
    await undo.click();
    await expectFilled([page], [first], [true]);
    await expect.poll(async () => (await saved()).length).toBe(1);

    // Cutting, with the keyboard
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await page.locator("canvas").click({ position: first });
    await page.keyboard.press("Control+x");
    await expect.poll(async () => (await saved()).length).toBe(0);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await saved()).length).toBe(1);
    await page.keyboard.press("Control+y");
    await expect.poll(async () => (await saved()).length).toBe(0);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await saved()).length).toBe(1);
    await page.keyboard.press("Control+Shift+Z");
    await expect.poll(async () => (await saved()).length).toBe(0);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await saved()).length).toBe(1);

    // Typing: all of a text at once, not letter by letter
    const texts = async () => (await saved()).filter((s) => s.type === "text").map((s) => s.text);
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.locator("canvas").click({ position: { x: 600, y: 100 } });
    await expect.poll(texts).toEqual([""]);
    await page.waitForTimeout(300);
    await page.keyboard.type("Hello", { delay: 30 });
    await expect.poll(texts).toEqual(["Hello"]);
    await page.keyboard.press("Control+z");
    await expect.poll(texts).toEqual([]);
    await redo.click();
    await expect.poll(texts).toEqual(["Hello"]);
    // Drawing something new leaves nothing to redo.
    await undo.click();
    await expect(redo).toBeEnabled();
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await dragOnBoard(page, { x: 600, y: 300 }, { x: 700, y: 400 });
    await expect(redo).toBeDisabled();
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
    await expect(page.getByRole("status").filter({ hasText: "Board link copied" })).toHaveCount(1);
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

/** Opens the menu and chooses something in it. */
async function chooseInMenu(page: Page, name: string) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("group", { name: "Main menu" }).getByRole("button", { name }).click();
}

const pickTool = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();

test("a board can be saved to a file and opened on another board, for everyone and as one step", async ({ page, browser }) => {
    const { roomId } = await openNewBoard(page);
    await chooseInMenu(page, "Save to file");
    await expect(page.getByText("The board is empty")).toBeVisible();
    for (const [tool, x] of [["Rectangle", 200], ["Diamond", 350], ["Circle", 500], ["Arrow", 650]] as const) {
        await pickTool(page, tool);
        await dragOnBoard(page, { x, y: 150 }, { x: x + 100, y: 250 });
    }
    await pickTool(page, "Pencil");
    await dragOnBoard(page, { x: 200, y: 350 }, { x: 300, y: 400 });
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(5);
    const looks = (shapes: any[]) => shapes.map(({ id, ...shape }) => shape);
    const drawn = looks(await savedShapes(roomId));

    const [download] = await Promise.all([page.waitForEvent("download"), chooseInMenu(page, "Save to file")]);
    expect(download.suggestedFilename()).toBe(`drawsync-board-${roomId}.drawsync`);
    const file = { name: "plan.drawsync", mimeType: "application/json", buffer: await readFile(await download.path()) };

    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    const { roomId: target } = await openNewBoard(other);
    const watching = await otherContext.newPage();
    await watching.goto(other.url());
    await openBoard(watching);
    await other.getByLabel("File to open").setInputFiles(file);
    await expect(other.getByText("Opened 5 shapes")).toBeVisible();
    await expect.poll(async () => looks(await savedShapes(target))).toEqual(drawn);
    await expect.poll(() => inkIn(watching, { x1: 0, y1: 0, x2: 1280, y2: 700 })).toBeGreaterThan(200);
    // On a board that isn't empty it asks. Adding keeps what is there.
    await other.getByLabel("File to open").setInputFiles(file);
    await other.getByRole("button", { name: "Add it to this board" }).click();
    await expect.poll(async () => (await savedShapes(target)).length).toBe(10);
    await other.getByTitle("Undo", { exact: true }).click();
    await expect.poll(async () => (await savedShapes(target)).length).toBe(5);
    await other.getByLabel("File to open").setInputFiles(file);
    await other.getByRole("button", { name: "Replace what is there" }).click();
    await expect(other.getByText("Opened 5 shapes")).toBeVisible();
    await expect.poll(async () => (await savedShapes(target)).length).toBe(5);
    await otherContext.close();
});

test("an Excalidraw file opens, and other files say what is wrong", async ({ page }) => {
    const { roomId } = await openNewBoard(page);
    const open = (name: string, content: unknown) => page.getByLabel("File to open").setInputFiles({
        name, mimeType: "application/json", buffer: Buffer.from(typeof content === "string" ? content : JSON.stringify(content)),
    });
    for (const bad of ["not json", { some: "thing" }]) {
        await open("bad.json", bad);
        await expect(page.getByText("This isn't a DrawSync or Excalidraw file")).toBeVisible();
    }
    await open("odd.drawsync", { type: "drawsync", shapes: [{ type: "rect", x: "1", y: 0, width: 5, height: 5 }, { type: "page" }, null] });
    await expect(page.getByText("There is nothing to open in this file")).toBeVisible();
    expect(await savedShapes(roomId)).toEqual([]);

    const look = { strokeColor: "#1e1e1e", backgroundColor: "#ffc9c9", strokeWidth: 2, strokeStyle: "dashed", opacity: 50 };
    await open("drawing.excalidraw", {
        type: "excalidraw", version: 2, appState: { viewBackgroundColor: "#fdf8ec" }, elements: [
            { type: "ellipse", x: 0, y: 0, width: 120, height: 80, ...look },
            { type: "arrow", x: 10, y: 10, width: 50, height: 50, points: [[0, 0], [50, 50]], ...look },
            { type: "text", x: 0, y: 100, text: "One\nTwo", fontSize: 20, lineHeight: 1.25, fontFamily: 5, ...look },
            { type: "image", x: 0, y: 0, width: 10, height: 10, ...look },
            { type: "rectangle", isDeleted: true, x: 0, y: 0, width: 10, height: 10, ...look },
        ],
    });
    await expect(page.getByText("Opened 4 shapes. 1 could not be opened.")).toBeVisible();
    await expect.poll(async () => (await savedShapes(roomId)).filter((s) => s.type !== "page")).toMatchObject([
        { type: "rect", form: "ellipse", width: 120, height: 80, style: { fillColor: "#ffc9c9", opacity: 0.5, strokeStyle: { type: "dashed" } } },
        { type: "line", arrow: true, startX: 10, endX: 60 },
        { type: "text", text: "One", y: 100, font: "hand" },
        { type: "text", text: "Two", y: 125 },
    ]);
    await expect.poll(async () => (await savedShapes(roomId)).find((s) => s.type === "page")).toMatchObject({ background: "#fdf8ec", pattern: "none" });
});

test("a picture can be exported without background, in dark colors and as SVG", async ({ page }) => {
    const roomId = await roomWithShapes({ x: -100, y: -50 }, { x: 150, y: 0 });
    await openNewBoard(page, roomId);
    const save = async (kind: string, ...switches: string[]) => {
        await chooseInMenu(page, "Export image");
        for (const name of switches) await page.getByRole("switch", { name }).click({ force: true });
        const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: kind, exact: true }).click()]);
        await expect(page.getByRole("dialog")).toHaveCount(0);
        return { name: download.suggestedFilename(), data: await readFile(await download.path()) };
    };
    const corner = (data: Buffer) => page.evaluate(async (base64) => {
        const image = await createImageBitmap(await (await fetch("data:image/png;base64," + base64)).blob());
        const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        ctx.drawImage(image, 0, 0);
        return [...ctx.getImageData(2, 2, 1, 1).data];
    }, data.toString("base64"));
    expect(await corner((await save("PNG")).data)).toEqual([255, 255, 255, 255]);
    expect((await corner((await save("PNG", "Background")).data))[3]).toBe(0);
    const [r, , , a] = await corner((await save("PNG", "Dark colors")).data);
    expect(r).toBeLessThan(40);
    expect(a).toBe(255);
    const svg = await save("SVG");
    expect(svg.name).toBe(`drawsync-board-${roomId}.svg`);
    const text = svg.data.toString();
    expect(text).toContain("#ff0000");
    expect(await page.evaluate((svg) => new DOMParser().parseFromString(svg, "image/svg+xml").querySelector("parsererror") === null, text)).toBe(true);
});

test("the theme is dark or light as you choose, and stays so", async ({ page }) => {
    const { roomId } = await openNewBoard(page);
    const surface = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g)!.map(Number)[0]!);
    expect(await surface()).toBeGreaterThan(200);
    await chooseInMenu(page, "Dark");
    await expect.poll(surface).toBeLessThan(60);
    // The board is shown dark, while the shapes keep their colors.
    await expect(page.locator("canvas")).toHaveCSS("filter", /invert/);
    await page.reload();
    await openBoard(page);
    expect(await surface()).toBeLessThan(60);
    await page.goto("/room");
    expect(await surface()).toBeLessThan(60);
    await page.goto(`/canvas/${roomId}`);
    await openBoard(page);
    await chooseInMenu(page, "Light");
    await expect.poll(surface).toBeGreaterThan(200);
    await page.keyboard.press("Escape");
    expect(await savedShapes(roomId)).toEqual([]);

    // Without a choice it is the device's.
    await chooseInMenu(page, "Same as device");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(surface).toBeLessThan(60);
});

test("the page's color and pattern change for everyone and are saved", async ({ page, browser }) => {
    const { roomId } = await openNewBoard(page);
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    await openNewBoard(other, roomId);
    const looks = (p: Page) => p.locator("canvas").evaluate((canvas) => {
        const { width, height } = canvas as HTMLCanvasElement;
        const { data } = (canvas as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, width, height);
        const colors = new Set<string>();
        for (let i = 0; i < data.length; i += 4) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        return colors.size === 1 ? [...colors][0] : "pattern";
    });
    expect(await looks(other)).toBe("pattern");
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("button", { name: "Plain", exact: true }).click();
    await page.getByRole("button", { name: "Mint page" }).click();
    for (const p of [page, other]) await expect.poll(() => looks(p)).toBe("238,250,242");
    await other.reload();
    await openBoard(other);
    await expect.poll(() => looks(other)).toBe("238,250,242");
    await otherContext.close();
});

test("new shapes can be drawn in any direction, selected, styled, moved, copied and removed", async ({ page }) => {
    const { roomId } = await openNewBoard(page);
    const shapes = () => savedShapes(roomId) as Promise<any[]>;
    // Up and to the left, which has to end up the same
    await page.keyboard.press("r");
    await dragOnBoard(page, { x: 400, y: 300 }, { x: 300, y: 200 });
    await expect.poll(async () => (await shapes()).length).toBe(1);
    expect((await shapes())[0]).toMatchObject({ type: "rect", width: 100, height: 100 });
    // Drawing selects the shape, and its style can be changed right away.
    await page.getByRole("button", { name: "Red fill" }).click();
    await page.getByRole("button", { name: "Dashed line" }).click();
    await page.getByRole("button", { name: "Thick line" }).click();
    await page.getByRole("button", { name: "Round corners" }).click();
    const styled = { rounded: true, style: { fillColor: "#FFC9C9", strokeWidth: 8, strokeStyle: { type: "dashed" } } };
    await expect.poll(async () => (await shapes())[0]).toMatchObject(styled);
    await page.waitForTimeout(800);

    await dragOnBoard(page, { x: 350, y: 250 }, { x: 450, y: 250 });
    await expectFilled([page], [{ x: 320, y: 250 }], [false]);
    const [moved] = await shapes();
    await page.keyboard.press("Control+d");
    await expect.poll(async () => (await shapes()).length).toBe(2);
    expect((await shapes())[1]).toMatchObject({ ...styled, x: moved.x + 20, y: moved.y + 20 });
    await page.getByRole("button", { name: "Send to back" }).click();
    await expect.poll(async () => (await shapes())[1].z).toBe(-1);
    await page.keyboard.press("Delete");
    await expect.poll(shapes).toEqual([moved]);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await shapes()).length).toBe(2);

    // A click with a tool makes no shape. Text can be moved with the mouse.
    await page.keyboard.press("d");
    await page.locator("canvas").click({ position: { x: 700, y: 500 } });
    await page.keyboard.press("t");
    await page.locator("canvas").click({ position: { x: 600, y: 400 } });
    await page.keyboard.type("rdo");
    await page.keyboard.press("Enter");
    const text = async () => (await shapes()).find((s) => s.type === "text");
    await expect.poll(async () => (await text())?.text).toBe("rdo");
    const before = await text();
    await page.keyboard.press("v");
    await dragOnBoard(page, { x: 608, y: 408 }, { x: 708, y: 458 });
    await expect.poll(async () => { const t = await text(); return [t.x - before.x, t.y - before.y]; }).toEqual([100, 50]);
    expect(await shapes()).toHaveLength(3);

    // Clearing asks first, and is one step.
    await chooseInMenu(page, "Clear the board");
    await page.getByRole("button", { name: "Clear it" }).click();
    await expect.poll(shapes).toEqual([]);
    await page.getByTitle("Undo", { exact: true }).click();
    await expect.poll(async () => (await shapes()).length).toBe(3);
});

test("the zoom buttons zoom, go back and show everything", async ({ page }) => {
    await openNewBoard(page, await roomWithShapes({ x: -3000, y: -100 }, { x: 3000, y: 100 }));
    const percent = page.getByTitle("Back to 100%");
    await expect(percent).toHaveText("100%");
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
    await expect(percent).toHaveText("120%");
    await percent.click();
    await expect(percent).toHaveText("100%");
    const size = page.viewportSize()!;
    const ink = () => inkIn(page, { x1: 0, y1: 0, x2: size.width, y2: size.height });
    expect(await ink()).toBe(0);
    await page.getByRole("button", { name: "Show everything" }).click();
    await expect.poll(ink).toBeGreaterThan(50);
});

test("the text options stay above a phone's keyboard", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    await openNewBoard(page);
    await page.getByRole("button", { name: "Text", exact: true }).tap();
    await page.touchscreen.tap(100, 250);
    await expect(page.getByLabel("Text on the board")).toBeFocused();
    // Android makes only the visual viewport smaller
    await page.evaluate(() => {
        Object.defineProperty(visualViewport!, "height", { value: 440 });
        visualViewport!.dispatchEvent(new Event("resize"));
    });
    const options = page.getByRole("group", { name: "Text options" });
    await expect.poll(async () => { const box = (await options.boundingBox())!; return box.y + box.height; }).toBeLessThan(440);
    await context.close();
});

test("the rooms page lists the boards opened lately, until signing out", async ({ page }) => {
    const { roomId } = await openNewBoard(page);
    await page.goto("/room");
    await page.getByRole("link", { name: `Room ${roomId}` }).click();
    await openBoard(page);
    await chooseInMenu(page, "Sign out");
    await page.waitForURL("**/signin");
    expect(await page.evaluate(() => localStorage.getItem("drawsync-recent-boards"))).toBeNull();
});
test("several shapes can be selected and moved, colored, copied, reordered and removed together", async ({ page, browser }) => {
    const { roomId } = await openNewBoard(page);
    const otherContext = await browser.newContext();
    const other = await otherContext.newPage();
    await openNewBoard(other, roomId);
    const shapes = () => savedShapes(roomId) as Promise<any[]>;
    const places = async () => (await shapes()).map(({ x, y }) => [x, y]);
    const count = page.getByTitle("Shapes selected");
    for (const x of [300, 450, 700]) {
        await pickTool(page, "Rectangle");
        await dragOnBoard(page, { x, y: 200 }, { x: x + 80, y: 280 });
    }
    await page.keyboard.press("t");
    await page.locator("canvas").click({ position: { x: 310, y: 320 } });
    await page.keyboard.type("note");
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await shapes()).map(({ text }) => text)).toEqual([undefined, undefined, undefined, "note"]);
    const start = await places();
    const plus = (dx: number, dy: number, which: number[]) => start.map(([x, y], i) => (which.includes(i) ? [x + dx, y + dy] : [x, y]));

    // A box takes what is entirely in it, here not the third rectangle.
    await page.keyboard.press("v");
    await dragOnBoard(page, { x: 260, y: 160 }, { x: 740, y: 380 });
    await expect(count).toHaveText("3");
    // Dragging one of them moves them all, for everyone, and is one step.
    await dragOnBoard(page, { x: 340, y: 240 }, { x: 340, y: 360 });
    await expect.poll(places).toEqual(plus(0, 120, [0, 1, 3]));
    await expectFilled([page, other], [{ x: 490, y: 240 }, { x: 490, y: 360 }, { x: 740, y: 240 }], [false, true, true]);
    await page.keyboard.press("Control+z");
    await expect.poll(places).toEqual(start);
    await expect(count).toHaveText("3");
    // Between the shapes they can be taken hold of too.
    await dragOnBoard(page, { x: 415, y: 300 }, { x: 425, y: 310 });
    await expect.poll(places).toEqual(plus(10, 10, [0, 1, 3]));
    await page.keyboard.press("Control+z");
    await expect.poll(places).toEqual(start);

    // Colors, also of the text, and as one step
    await page.getByRole("button", { name: "Red stroke" }).click();
    const colors = async () => (await shapes()).map((s) => (s.type === "text" ? s.color : s.style.strokeColor));
    const before = "#1976D2";
    await expect.poll(colors).toEqual(["#E03131", "#E03131", before, "#E03131"]);
    await page.waitForTimeout(800);

    // Shift adds one more and takes one away. A copy is made of what is selected.
    await page.locator("canvas").click({ position: { x: 740, y: 240 }, modifiers: ["Shift"] });
    await expect(count).toHaveText("4");
    await page.locator("canvas").click({ position: { x: 340, y: 240 }, modifiers: ["Shift"] });
    await expect(count).toHaveText("3");
    await page.keyboard.press("Control+d");
    await expect.poll(async () => (await places()).slice(4)).toEqual([1, 2, 3].map((i) => [start[i]![0] + 20, start[i]![1] + 20]));
    await page.getByRole("button", { name: "Send to back" }).click();
    await expect.poll(async () => (await shapes()).map(({ z }) => z)).toEqual([undefined, undefined, undefined, undefined, -3, -2, -1]);
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await shapes()).length).toBe(4);

    // Everything, then with a click only one, and with a click beside it nothing
    await page.keyboard.press("Control+a");
    await expect(count).toHaveText("4");
    await page.locator("canvas").click({ position: { x: 740, y: 240 } });
    await expect(count).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Duplicate" })).toBeVisible();
    await page.locator("canvas").click({ position: { x: 640, y: 480 } });
    await expect(page.getByRole("button", { name: "Duplicate" })).toHaveCount(0);

    // Cut and paste keep them together. Undo brings back one step at a time.
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+x");
    await expect.poll(shapes).toEqual([]);
    await page.keyboard.press("Control+v");
    await expect.poll(async () => (await shapes()).length).toBe(4);
    const pasted = await places();
    pasted.forEach(([x, y], i) => {
        expect(x - pasted[0]![0]).toBeCloseTo(start[i]![0] - start[0]![0]);
        expect(y - pasted[0]![1]).toBeCloseTo(start[i]![1] - start[0]![1]);
    });
    await page.keyboard.press("Control+z");
    await expect.poll(shapes).toEqual([]);
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await places()).sort()).toEqual([...start].sort());
    await otherContext.close();
});

test("on a phone, a finger selects several shapes, and two still zoom", async ({ browser }) => {
    const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    const roomId = await roomWithShapes({ x: -140, y: -160 }, { x: 80, y: -120 });
    await openNewBoard(page, roomId);
    const box = (await page.locator("canvas").boundingBox())!;
    const cdp = await context.newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...points: [number, number][]) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
    // The middle of the board is at (0, 0) in its own coordinates
    const at = (x: number, y: number): [number, number] => [box.x + box.width / 2 + x, box.y + box.height / 2 + y];
    const drag = async (from: [number, number], to: [number, number]) => {
        await touch("touchStart", from);
        for (let i = 1; i <= 5; i++) await touch("touchMove", [from[0] + ((to[0] - from[0]) * i) / 5, from[1] + ((to[1] - from[1]) * i) / 5]);
        await touch("touchEnd");
    };
    const count = page.getByTitle("Shapes selected");
    await expect.poll(() => inkIn(page, { x1: 0, y1: 150, x2: 390, y2: 400 })).toBeGreaterThan(50);
    const [rect, circle] = (await savedShapes(roomId)) as any[];

    await page.getByRole("button", { name: "Select", exact: true }).tap();
    await drag(at(-170, -190), at(150, -50));
    await expect(count).toHaveText("2");
    // Two fingers move the board and leave the shapes and the selection alone.
    await touch("touchStart", at(-90, -130));
    await touch("touchStart", at(-90, -130), at(80, -120));
    await touch("touchMove", at(-90, -110), at(80, -100));
    await touch("touchEnd", at(-90, -110));
    await touch("touchEnd");
    await expect(count).toHaveText("2");
    expect(await savedShapes(roomId)).toEqual([rect, circle]);

    await drag(at(-90, -110), at(-90, -10));
    await expect.poll(async () => ((await savedShapes(roomId)) as any[]).map((s) => [s.y ?? s.centerY])).toEqual([[-60], [-20]]);
    await page.getByRole("button", { name: "Delete", exact: true }).tap();
    await expect.poll(() => savedShapes(roomId)).toEqual([]);
    await page.getByRole("button", { name: "Undo", exact: true }).tap();
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(2);
    await context.close();
});

test("while a board is still loading, nothing gets lost and it isn't called empty", async ({ page }) => {
    const roomId = await roomWithShapes({ x: -300, y: -50 }, { x: 150, y: 0 });
    const [red] = (await savedShapes(roomId)) as any[];
    // What was saved is fetched right away, but reaches the page only later
    let arrive = () => {};
    const arrived = new Promise<void>((resolve) => { arrive = resolve; });
    await page.route("**/chats/*", async (route) => {
        const response = await route.fetch();
        await arrived;
        await route.fulfill({ response });
    });
    const asked = page.waitForRequest("**/chats/*");
    await openNewBoard(page, roomId);
    await asked;

    // Meanwhile someone else draws and erases, and so do you.
    const user = await newUser();
    const other = connect(user.token);
    await other.opened;
    other.send({ type: "join_room", roomId });
    await expect.poll(() => other.messages.some((m) => m.type === "participant_count_update")).toBe(true);
    const theirs = { ...red, id: randomBytes(8).toString("hex"), x: -100 };
    other.send({ type: "draw", roomId, shape: theirs });
    other.send({ type: "erase", roomId, shapeId: red.id });
    await pickTool(page, "Rectangle");
    await dragOnBoard(page, { x: 300, y: 150 }, { x: 380, y: 220 });
    await expect.poll(async () => (await savedShapes(roomId)).length).toBe(3);

    await chooseInMenu(page, "Export image");
    await expect(page.getByText("The board is still loading")).toBeVisible();
    arrive();
    await expect(page.getByRole("dialog", { name: "Export image" })).toBeVisible();
    await page.keyboard.press("Escape");

    // The board has what is saved, no more and no less.
    const [download] = await Promise.all([page.waitForEvent("download"), chooseInMenu(page, "Save to file")]);
    const file = JSON.parse(await readFile(await download.path(), "utf8"));
    const places = (shapes: any[]) => shapes.map((s) => [s.type, s.x ?? s.centerX]).sort();
    expect(places(file.shapes)).toEqual(places((await savedShapes(roomId)) as any[]));
    expect(file.shapes).toHaveLength(3);
    other.ws.close();
});
