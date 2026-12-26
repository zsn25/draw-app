"use client";

import { RefObject, useEffect, useRef, useState } from "react";
import type { Game } from "@/draw/Game";

const SEND_EVERY_MS = 50;
const HIDE_AFTER_MS = 10_000;
/** How quickly an arrow catches up with its latest position; higher is smoother but later. */
const SMOOTHING_MS = 60;
/** Dark enough for the white name tags to be readable. */
const COLORS = ["#1d4ed8", "#be185d", "#15803d", "#c2410c", "#7e22ce", "#0f766e", "#b91c1c", "#a16207"];

interface Cursor {
    id: string;
    name: string;
    color: string;
}

/** Where a cursor is drawn now and where it is heading, in the drawing's own coordinates. */
interface Position {
    x: number;
    y: number;
    targetX: number;
    targetY: number;
    movedAt: number;
}

/**
 * Shows where the other people in the room are pointing, and tells them where we are.
 * It is a layer above the canvas, so moving a cursor doesn't redraw the board.
 */
export function LiveCursors({ roomId, socket, game, canvasRef }: {
    roomId: string;
    socket: WebSocket;
    game: Game | undefined;
    canvasRef: RefObject<HTMLCanvasElement | null>;
}) {
    const [cursors, setCursors] = useState<Cursor[]>([]);
    const positions = useRef(new Map<string, Position>());
    const elements = useRef(new Map<string, HTMLDivElement>());

    // Send our pointer: at most one message every SEND_EVERY_MS, always ending on the latest.
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !game) return;
        let latest: { x: number; y: number } | null = null;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let lastSent = 0;

        const send = (position: { x: number | null; y: number | null }) => {
            if (socket.readyState !== WebSocket.OPEN) return;
            socket.send(JSON.stringify({ type: "cursor", roomId, ...position }));
        };
        const flush = () => {
            timer = null;
            if (!latest) return;
            lastSent = Date.now();
            send(latest);
        };
        const onMove = (e: PointerEvent) => {
            const box = canvas.getBoundingClientRect();
            latest = game.pageToWorld(e.clientX - box.left, e.clientY - box.top);
            timer ??= setTimeout(flush, Math.max(0, SEND_EVERY_MS - (Date.now() - lastSent)));
        };
        // For a finger this also fires when it is lifted.
        const onLeave = () => {
            if (timer) clearTimeout(timer);
            timer = null;
            if (!latest) return;
            latest = null;
            send({ x: null, y: null });
        };

        canvas.addEventListener("pointermove", onMove);
        canvas.addEventListener("pointerdown", onMove);
        canvas.addEventListener("pointerleave", onLeave);
        canvas.addEventListener("pointercancel", onLeave);
        // Say goodbye when the tab closes: a hosted server can take 10 seconds to notice.
        window.addEventListener("pagehide", onLeave);
        return () => {
            onLeave();
            canvas.removeEventListener("pointermove", onMove);
            canvas.removeEventListener("pointerdown", onMove);
            canvas.removeEventListener("pointerleave", onLeave);
            canvas.removeEventListener("pointercancel", onLeave);
            window.removeEventListener("pagehide", onLeave);
        };
    }, [canvasRef, game, roomId, socket]);

    // Receive everyone else's.
    useEffect(() => {
        const known = positions.current;
        const remove = (id: string) => {
            if (known.delete(id)) setCursors((all) => all.filter((c) => c.id !== id));
        };
        const onMessage = (event: MessageEvent) => {
            let data;
            try {
                data = JSON.parse(event.data);
            } catch {
                return;
            }
            if (data.type !== "cursor" || data.roomId !== roomId) return;
            const { cursorId: id, name, x, y } = data;
            if (x === null) {
                remove(id);
                return;
            }
            const position = known.get(id);
            if (position) {
                Object.assign(position, { targetX: x, targetY: y, movedAt: Date.now() });
                return;
            }
            known.set(id, { x, y, targetX: x, targetY: y, movedAt: Date.now() });
            setCursors((all) => {
                const free = COLORS.find((color) => !all.some((c) => c.color === color));
                return [...all, { id, name, color: free ?? COLORS[all.length % COLORS.length]! }];
            });
        };
        // Also clears cursors whose owner vanished without saying so.
        const cleanup = setInterval(() => {
            known.forEach((position, id) => {
                if (Date.now() - position.movedAt > HIDE_AFTER_MS) remove(id);
            });
        }, 1000);

        socket.addEventListener("message", onMessage);
        return () => {
            socket.removeEventListener("message", onMessage);
            clearInterval(cleanup);
            known.clear();
            setCursors([]);
        };
    }, [roomId, socket]);

    // Place the arrows every frame, so they glide and follow our own panning and zooming.
    const anyone = cursors.length > 0;
    useEffect(() => {
        if (!anyone || !game) return;
        let previous = performance.now();
        let frame = requestAnimationFrame(function place(now) {
            const step = 1 - Math.exp(-(now - previous) / SMOOTHING_MS);
            previous = now;
            positions.current.forEach((position, id) => {
                position.x += (position.targetX - position.x) * step;
                position.y += (position.targetY - position.y) * step;
                const element = elements.current.get(id);
                if (!element) return;
                const at = game.worldToPage(position.x, position.y);
                element.style.transform = `translate(${at.x}px, ${at.y}px)`;
                element.style.visibility = "visible";
            });
            frame = requestAnimationFrame(place);
        });
        return () => cancelAnimationFrame(frame);
    }, [anyone, game]);

    return (
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
            {cursors.map(({ id, name, color }) => (
                <div
                    key={id}
                    data-testid="cursor"
                    ref={(element) => {
                        if (element) elements.current.set(id, element);
                        else elements.current.delete(id);
                    }}
                    className="absolute left-0 top-0"
                    // globals.css gives everything a transition, which would make the arrow lag
                    style={{ visibility: "hidden", transition: "none" }}
                >
                    <svg width="18" height="18" viewBox="0 0 18 18" className="block">
                        <path d="M0 0 L5 16 L8.5 9.5 L16 7 Z" fill={color} stroke="white" strokeWidth="1" />
                    </svg>
                    <span
                        className="absolute left-3 top-4 max-w-40 truncate rounded px-1.5 py-0.5 text-xs font-medium text-white"
                        style={{ backgroundColor: color }}
                    >
                        {name}
                    </span>
                </div>
            ))}
        </div>
    );
}
