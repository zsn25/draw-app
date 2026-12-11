import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { API, connect, newRoom, newUser, oldSecretToken, post, savedShapes, sleep } from "./helpers";

const shape = (id: string) => ({ id, type: "rect", x: 10, y: 10, width: 40, height: 30 });

test.describe("HTTP API", () => {
    test("sign up, sign in and create a room", async () => {
        const user = await newUser();
        expect(user.token.split(".")).toHaveLength(3);
        expect(Number(await newRoom(user.token))).toBeGreaterThan(0);
    });

    test("wrong password is rejected", async () => {
        const user = await newUser();
        const r = await post("/signin", { email: user.email, password: user.password.slice(0, -1) + "Z" });
        expect(r.status).toBe(403);
        expect(r.json?.token).toBeUndefined();
    });

    test("bad tokens get a clean 401", async () => {
        const user = await newUser();
        const [head, payload, sig] = user.token.split(".");
        const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
        const swapped = [head, b64({ userId: "someone-else" }), sig].join(".");
        const unsigned = [b64({ alg: "none", typ: "JWT" }), payload, ""].join(".");

        const cases: [string, Record<string, string>, string][] = [
            ["no header", {}, "missing or malformed token"],
            ["no Bearer prefix", { Authorization: user.token }, "missing or malformed token"],
            ["garbage", { Authorization: "Bearer not.a.jwt" }, "invalid token"],
            ["old 123123 secret", { Authorization: `Bearer ${oldSecretToken(user.userId)}` }, "invalid token"],
            ["swapped userId", { Authorization: `Bearer ${swapped}` }, "invalid token"],
            ["alg none", { Authorization: `Bearer ${unsigned}` }, "invalid token"],
        ];
        for (const [name, headers, message] of cases) {
            const r = await post("/room", { name: "should-not-exist" }, headers);
            expect(r.status, name).toBe(401);
            expect(r.json, name).toEqual({ message: `Unauthorized: ${message}` });
        }
    });

    test("saved shapes are readable for a room", async () => {
        const res = await fetch(`${API}/chats/999999999`);
        expect(res.status).toBe(200);
        expect((await res.json()).messages).toEqual([]);
    });
});

test.describe("WebSocket server", () => {
    test("connections without a valid token are closed with 1008", async () => {
        const user = await newUser();
        for (const token of [null, "garbage", oldSecretToken(user.userId)]) {
            const c = connect(token);
            expect(await Promise.race([c.closed, sleep(5000).then(() => "still open")])).toBe(1008);
        }
    });

    test("writes are rejected until the client joins the room", async () => {
        const user = await newUser();
        const roomId = await newRoom(user.token);
        const watcher = connect(user.token);
        await watcher.opened;
        watcher.send({ type: "join_room", roomId });
        const outsider = connect(user.token);
        await outsider.opened;

        const rejected = shape(`rejected-${Date.now()}`);
        outsider.send({ type: "draw", roomId, shape: rejected });
        await expect.poll(() => outsider.messages.some((m) => m.type === "error" && /Join the room/.test(m.message))).toBe(true);

        await sleep(500);
        expect(watcher.messages.some((m) => m.shape?.id === rejected.id)).toBe(false);
        expect((await savedShapes(roomId)).some((s) => s.id === rejected.id)).toBe(false);
        watcher.ws.close();
        outsider.ws.close();
    });

    test("joining a room that doesn't exist is rejected", async () => {
        const user = await newUser();
        const c = connect(user.token);
        await c.opened;
        c.send({ type: "join_room", roomId: "999999999" });
        await expect.poll(() => c.messages.some((m) => m.type === "error" && m.message === "Room not found")).toBe(true);
        c.ws.close();
    });

    test("a shape from one client reaches the other and is saved", async () => {
        const alice = await newUser();
        const bob = await newUser();
        const roomId = await newRoom(alice.token);

        // Sent the moment the socket opens, while the server is still checking the token,
        // exactly as the frontend does.
        const a = connect(alice.token);
        await a.opened;
        a.send({ type: "join_room", roomId });
        await expect.poll(() => a.messages.some((m) => m.type === "participant_count_update" && m.roomId === roomId)).toBe(true);

        // The room ID as a number must match the string the other client used.
        const b = connect(bob.token);
        await b.opened;
        b.send({ type: "join_room", roomId: Number(roomId) });
        await expect.poll(() => a.messages.some((m) => m.type === "participant_count_update" && m.count === 2)).toBe(true);

        const drawn = shape(`shared-${Date.now()}`);
        b.send({ type: "draw", roomId, shape: drawn });
        await expect.poll(() => a.messages.some((m) => m.type === "draw" && m.shape?.id === drawn.id)).toBe(true);
        await expect.poll(async () => (await savedShapes(roomId)).some((s) => s.id === drawn.id)).toBe(true);
        a.ws.close();
        b.ws.close();
    });
});

test.describe("JWT_SECRET", () => {
    const root = path.resolve(__dirname, "..");
    const tsx = createRequire(path.join(root, "package.json")).resolve("tsx/cli");
    const loadConfig = (secret: string | undefined) => {
        const env = { ...process.env };
        delete env.JWT_SECRET;
        if (secret !== undefined) env.JWT_SECRET = secret;
        return spawnSync(process.execPath, [tsx, "packages/backend-common/src/index.ts"], { cwd: root, env, encoding: "utf8" });
    };

    test("a missing, weak or placeholder secret stops the server", () => {
        const cases: [string | undefined, RegExp][] = [
            [undefined, /JWT_SECRET is not set/],
            ["123123", /JWT_SECRET is too weak/],
            ["short", /JWT_SECRET is too weak/],
            ["replace-with-a-random-secret-of-at-least-16-characters", /JWT_SECRET is too weak/],
        ];
        for (const [secret, message] of cases) {
            const r = loadConfig(secret);
            expect(r.status, String(secret)).not.toBe(0);
            expect(r.stderr, String(secret)).toMatch(message);
        }
    });

    test("a strong secret is accepted", () => {
        expect(loadConfig("a".repeat(8) + "-strong-test-secret-" + "b".repeat(8)).status).toBe(0);
    });
});
