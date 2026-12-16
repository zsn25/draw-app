// Where the frontend finds the backends.
//
// Locally nothing needs to be set: the API and WebSocket server are found on ports 3002
// and 8081 of the host the page was loaded from. When deployed, set the NEXT_PUBLIC_*
// variables at build time (Next.js inlines them into the browser bundle).

function fromEnv(value: string | undefined) {
    const trimmed = value?.trim().replace(/\/+$/, "");
    return trimmed ? trimmed : undefined;
}

// Each variable is read by its full name so Next.js can inline it.
const HTTP_URL = fromEnv(process.env.NEXT_PUBLIC_HTTP_URL);
const WS_URL = fromEnv(process.env.NEXT_PUBLIC_WS_URL);
const ML_URL = fromEnv(process.env.NEXT_PUBLIC_ML_URL);

export function getHost() {
    if (typeof window !== "undefined" && window.location && window.location.hostname) {
        return window.location.hostname;
    }
    return "localhost";
}

/** HTTP API, e.g. https://drawsync-api.example.com */
export function getBackendUrl() {
    return HTTP_URL ?? `http://${getHost()}:3002`;
}

/** WebSocket server, e.g. wss://drawsync-ws.example.com */
export function getWsUrl() {
    return WS_URL ?? `ws://${getHost()}:8081`;
}

/** Path of a board, relative to the frontend's own address. */
export function getCanvasPath(roomId: string | number) {
    return `/canvas/${roomId}`;
}

/** The optional Python AI service. AI features are hidden when it isn't configured. */
export const AI_ENABLED = ML_URL !== undefined;

export function getMLBackendUrl() {
    return ML_URL ?? "";
}
