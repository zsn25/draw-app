import { createHmac, randomBytes } from "node:crypto";

// Point these at a deployment to test it (see PW_BASE_URL in playwright.config.ts).
export const API = (process.env.TEST_HTTP_URL ?? "http://localhost:3002").replace(/\/+$/, "");
export const WS = (process.env.TEST_WS_URL ?? "ws://localhost:8081").replace(/\/+$/, "");
export const WS_IS_LOCAL = ["localhost", "127.0.0.1"].includes(new URL(WS).hostname);

export async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(API + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text };
}

/** Creates a fresh account and returns its credentials and a signed-in token. */
export async function newUser() {
    // A realistic, longer-than-20-character address; the password needs an uppercase
    // letter, a lowercase letter and a symbol.
    const id = randomBytes(4).toString("hex");
    const email = `drawsync.tester.${id}@example.com`;
    const password = `Pw!${randomBytes(6).toString("hex")}`;
    const name = `Tester ${id}`;
    const signup = await post("/signup", { email, password, name });
    if (signup.status !== 200 || !signup.json?.userId) throw new Error(`signup failed: ${signup.status} ${signup.text}`);
    const signin = await post("/signin", { email, password });
    const token: string = signin.json?.token;
    if (!token) throw new Error(`signin failed: ${signin.status} ${signin.text}`);
    const userId: string = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()).userId;
    return { email, password, name, token, userId };
}

export async function newRoom(token: string) {
    const r = await post("/room", { name: `room-${randomBytes(6).toString("hex")}` }, { Authorization: `Bearer ${token}` });
    if (r.status !== 200 || !r.json?.roomId) throw new Error(`room creation failed: ${r.status} ${r.text}`);
    return String(r.json.roomId);
}

/** Shapes saved in a room, as the board loads them. */
export async function savedShapes(roomId: string): Promise<any[]> {
    const res = await fetch(`${API}/chats/${roomId}`);
    const { messages } = await res.json();
    return messages.map((m: { message: string }) => JSON.parse(m.message).shape).filter(Boolean);
}

/** A login token signed with the given secret. */
export function tokenSignedWith(secret: string, userId: string) {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const head = b64({ alg: "HS256", typ: "JWT" });
    const body = b64({ userId, iat: Math.floor(Date.now() / 1000) });
    const sig = createHmac("sha256", secret).update(`${head}.${body}`).digest("base64url");
    return `${head}.${body}.${sig}`;
}

/** A token signed with the hard-coded secret the backends used before phase 2. */
export const oldSecretToken = (userId: string) => tokenSignedWith("123123", userId);

/** A WebSocket client that records every message and how it closed. */
export function connect(token: string | null) {
    const ws = new WebSocket(token === null ? WS : `${WS}?token=${encodeURIComponent(token)}`);
    const messages: any[] = [];
    ws.addEventListener("message", (e) => messages.push(JSON.parse(String(e.data))));
    const opened = new Promise<void>((resolve) => ws.addEventListener("open", () => resolve()));
    const closed = new Promise<number>((resolve) => ws.addEventListener("close", (e) => resolve(e.code)));
    const send = (msg: object) => ws.send(JSON.stringify(msg));
    return { ws, messages, opened, closed, send };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
