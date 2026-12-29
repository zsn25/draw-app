import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { API, WS, WS_IS_LOCAL, connect, newRoom, newUser, oldSecretToken, post, savedShapes, sleep, tokenSignedWith } from "./helpers";

const root = path.resolve(__dirname, "..");
const tsx = createRequire(path.join(root, "package.json")).resolve("tsx/cli");

const shape = (id: string) => ({ id, type: "rect", x: 10, y: 10, width: 40, height: 30 });

test.describe("HTTP API", () => {
    test("sign up, sign in and create a room", async () => {
        const user = await newUser();
        expect(user.token.split(".")).toHaveLength(3);
        expect(Number(await newRoom(user.token))).toBeGreaterThan(0);
    });

    test("a wrong password and an unknown email get the same 401", async () => {
        const user = await newUser();
        const wrongPassword = await post("/signin", { email: user.email, password: user.password.slice(0, -1) + "Z" });
        const unknownEmail = await post("/signin", { email: "nobody." + user.email, password: user.password });
        for (const r of [wrongPassword, unknownEmail]) {
            expect(r.status).toBe(401);
            expect(r.json).toEqual({ message: "Incorrect email or password" });
        }
    });

    test("invalid input gets a 400 with a message", async () => {
        const cases: [string, object, RegExp][] = [
            ["/signup", { email: "not-an-email", password: "Pw!abcdefgh", name: "Tester" }, /valid email/],
            ["/signup", { email: "ok.address@example.com", password: "short", name: "Tester" }, /at least 8/],
            ["/signup", { email: "ok.address@example.com", password: "nouppercase!1", name: "Tester" }, /uppercase/],
            ["/signin", { email: "", password: "x" }, /valid email/],
        ];
        for (const [path, body, message] of cases) {
            const r = await post(path, body);
            expect(r.status, `${path} ${JSON.stringify(body)}`).toBe(400);
            expect(r.json?.message).toMatch(message);
        }
        const user = await newUser();
        const room = await post("/room", { name: "ab" }, { Authorization: `Bearer ${user.token}` });
        expect(room.status).toBe(400);
        expect(room.json?.message).toMatch(/at least 3/);
    });

    test("signing up twice with one email gets a 409", async () => {
        const user = await newUser();
        const again = await post("/signup", { email: user.email, password: user.password, name: "Someone Else" });
        expect(again.status).toBe(409);
    });

    test("creating a room with a taken name gets a 409", async () => {
        const user = await newUser();
        const name = `dup-${Date.now()}`;
        const headers = { Authorization: `Bearer ${user.token}` };
        expect((await post("/room", { name }, headers)).status).toBe(200);
        const again = await post("/room", { name }, headers);
        expect(again.status).toBe(409);
        expect(again.json).toEqual({ message: "A room with this name already exists" });
    });

    test("both servers answer a health check", async () => {
        expect(await (await fetch(`${API}/health`)).json()).toEqual({ status: "ok" });
        const ws = await fetch(WS.replace(/^ws/, "http") + "/health");
        expect(ws.status).toBe(200);
        expect(await ws.text()).toBe("ok");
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
    test("connections without a valid token are refused and told why", async () => {
        const user = await newUser();
        const roomId = await newRoom(user.token);
        for (const token of [null, "garbage", oldSecretToken(user.userId)]) {
            const c = connect(token);
            await c.opened;
            c.send({ type: "join_room", roomId });
            await expect.poll(() => c.messages.length).toBeGreaterThan(0);

            // The close code can get lost between a deployed server and the client, so it is
            // only checked locally. The board relies on the message.
            if (WS_IS_LOCAL) {
                expect(await Promise.race([c.closed, sleep(5000).then(() => "still open")])).toBe(1008);
            } else {
                await sleep(1000);
            }
            // Nothing else: the attempt to join the room got no answer.
            expect(c.messages).toEqual([{ type: "unauthorized", message: "Please sign in again" }]);
            c.ws.close();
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

    test("a board loads each shape as it is now", async () => {
        const user = await newUser();
        const roomId = await newRoom(user.token);
        const c = connect(user.token);
        await c.opened;
        c.send({ type: "join_room", roomId });
        await expect.poll(() => c.messages.some((m) => m.type === "participant_count_update")).toBe(true);
        // One at a time: the server tells everyone once a change is saved.
        const change = async (message: object) => {
            const before = c.messages.length;
            c.send({ roomId, ...message });
            await expect.poll(() => c.messages.slice(before).some((m) => ["draw", "edit_shape", "erase"].includes(m.type))).toBe(true);
        };
        await change({ type: "draw", shape: shape("moved") });
        await change({ type: "draw", shape: shape("erased") });
        await change({ type: "draw", shape: shape("restored") });
        await change({ type: "edit_shape", shape: { ...shape("moved"), x: 500 } });
        await change({ type: "erase", shapeId: "erased" });
        await change({ type: "erase", shapeId: "restored" });
        // Someone still dragging a shape that was just erased doesn't bring it back; drawing it again does.
        await change({ type: "edit_shape", shape: { ...shape("erased"), x: 600 } });
        await change({ type: "draw", shape: { ...shape("restored"), x: 700 } });
        c.ws.close();
        expect(await savedShapes(roomId)).toEqual([{ ...shape("moved"), x: 500 }, { ...shape("restored"), x: 700 }]);
    });

    test("quick changes are saved and shared in the order they were made", async () => {
        const user = await newUser();
        const roomId = await newRoom(user.token);
        const c = connect(user.token);
        await c.opened;
        c.send({ type: "join_room", roomId });
        await expect.poll(() => c.messages.some((m) => m.type === "participant_count_update")).toBe(true);
        const ids = Array.from({ length: 15 }, (_, i) => `shape ${i}`);
        for (const id of ids) {
            c.send({ type: "draw", roomId, shape: shape(id) });
            // The last bit of a drag, letting go, and Undo straight after it
            c.send({ type: "edit_shape", roomId, shape: { ...shape(id), x: 1 }, isDragging: true });
            c.send({ type: "edit_shape", roomId, shape: { ...shape(id), x: 2 }, isDragging: false });
            c.send({ type: "edit_shape", roomId, shape: { ...shape(id), x: 3 }, isDragging: false });
        }
        const edits = () => c.messages.filter((m) => m.type === "edit_shape");
        await expect.poll(() => edits().length, { timeout: 20_000 }).toBe(ids.length * 3);
        // Moves that are still going on are saved a moment later
        await new Promise((resolve) => setTimeout(resolve, 500));
        c.ws.close();
        for (const id of ids) {
            expect(edits().filter((m) => m.shape.id === id).map((m) => m.shape.x)).toEqual([1, 2, 3]);
        }
        expect(await savedShapes(roomId)).toEqual(ids.map((id) => ({ ...shape(id), x: 3 })));
    });

    test("a board with more than 1000 saved changes loads all of them", async () => {
        test.skip(!WS_IS_LOCAL, "adds over a thousand rows, too many for a deployed database");
        const user = await newUser();
        const roomId = await newRoom(user.token);
        const c = connect(user.token);
        await c.opened;
        c.send({ type: "join_room", roomId });
        await expect.poll(() => c.messages.some((m) => m.type === "participant_count_update")).toBe(true);
        const saved = (type: string) => c.messages.filter((m) => m.type === type).length;
        c.send({ type: "draw", roomId, shape: shape("first") });
        await expect.poll(() => saved("draw")).toBe(1);
        for (let i = 1; i <= 1010; i++) {
            c.send({ type: "edit_shape", roomId, shape: { ...shape("first"), x: i } });
            if (i % 100 === 0) await expect.poll(() => saved("edit_shape")).toBe(i);
        }
        await expect.poll(() => saved("edit_shape")).toBe(1010);
        c.send({ type: "draw", roomId, shape: shape("newest") });
        await expect.poll(() => saved("draw")).toBe(2);
        c.ws.close();
        expect((await savedShapes(roomId)).map((s) => s.id)).toEqual(["first", "newest"]);
    });

    test("cursors reach the others in the room, with the account's name, and aren't saved", async () => {
        const alice = await newUser();
        const bob = await newUser();
        const roomId = await newRoom(alice.token);
        const otherRoom = await newRoom(alice.token);
        const cursors = (c: ReturnType<typeof connect>) => c.messages.filter((m) => m.type === "cursor");
        const joined = async (token: string, room: string) => {
            const c = connect(token);
            await c.opened;
            c.send({ type: "join_room", roomId: room });
            await expect.poll(() => c.messages.some((m) => m.type === "participant_count_update")).toBe(true);
            return c;
        };
        const a = await joined(alice.token, roomId);
        const b = await joined(bob.token, roomId);
        const elsewhere = await joined(bob.token, otherRoom);

        // Claiming another name, or sending nonsense, changes nothing.
        a.send({ type: "user_activity", roomId, activity: "moving", userName: "Somebody Else" });
        a.send({ type: "cursor", roomId, x: "1", y: {} });
        a.send({ type: "cursor", roomId, x: 12.5, y: -40, name: "Somebody Else" });
        await expect.poll(() => cursors(b).length).toBe(1);
        const [cursor] = cursors(b);
        expect(cursor).toEqual({ type: "cursor", roomId, cursorId: expect.any(String), name: alice.name, x: 12.5, y: -40 });

        // Someone who hasn't joined the room can't show a cursor in it.
        elsewhere.send({ type: "cursor", roomId, x: 1, y: 1 });

        // Leaving takes the cursor away. A hosted server can take 10 seconds to notice.
        a.ws.close();
        await expect.poll(() => cursors(b).length, { timeout: 15_000 }).toBe(2);
        expect(cursors(b)[1]).toEqual({ type: "cursor", roomId, cursorId: cursor.cursorId, x: null, y: null });

        expect(cursors(a)).toEqual([]);
        expect(cursors(elsewhere)).toEqual([]);
        const saved = await (await fetch(`${API}/chats/${roomId}`)).json();
        expect(saved.messages).toEqual([]);
        b.ws.close();
        elsewhere.ws.close();
    });
});

// Starts its own API whose database can't be reached, so it never touches a real one.
test("the API survives an unreachable database and says so", async () => {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise((resolve) => probe.close(resolve));

    const secret = "unreachable-database-test-secret";
    const api = spawn(process.execPath, [tsx, "src/index.ts"], {
        cwd: path.join(root, "apps/http-backend"),
        env: { ...process.env, PORT: String(port), JWT_SECRET: secret, DATABASE_URL: "postgresql://nobody:nothing@127.0.0.1:1/none" },
        stdio: "ignore",
    });
    try {
        const url = `http://127.0.0.1:${port}`;
        const health = () => fetch(`${url}/health`).then((r) => r.status, () => 0);
        await expect.poll(health, { timeout: 20_000 }).toBe(200);

        const json = { "Content-Type": "application/json" };
        const account = { email: "someone@example.com", password: "Pw!abcdefgh", name: "Someone" };
        const auth = { Authorization: `Bearer ${tokenSignedWith(secret, "someone")}` };
        const requests: [string, RequestInit][] = [
            ["/signup", { method: "POST", headers: json, body: JSON.stringify(account) }],
            ["/signin", { method: "POST", headers: json, body: JSON.stringify(account) }],
            ["/room", { method: "POST", headers: { ...json, ...auth }, body: JSON.stringify({ name: "any-room" }) }],
            ["/room/any-room", {}],
        ];
        for (const [route, init] of requests) {
            const res = await fetch(url + route, init).catch(() => null);
            expect(res?.status, route).toBe(500);
            expect(await res!.json(), route).toEqual({ message: "Something went wrong. Please try again." });
            expect(await health(), `still running after ${route}`).toBe(200);
        }
    } finally {
        api.kill();
    }
});

test.describe("JWT_SECRET", () => {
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
