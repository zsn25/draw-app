"use client";

import { getCanvasPath, getWsUrl } from "@/config";

import { useEffect, useRef, useState } from "react";
import { Canvas } from "./canvas";
import { plainButton, primaryButton } from "./styles";
import { LogoMark } from "./Logo";
import { PageCard } from "./PageCard";
import { RefreshCw } from "lucide-react";
import Link from "next/link";

/** Whether a board could have this number. The server can't look up larger ones. */
const isBoardNumber = (roomId: string) => /^[1-9]\d*$/.test(roomId) && Number(roomId) <= 2147483647;

/** Clears a missing or rejected login and goes to sign-in, returning to this board afterwards. */
function sendToSignIn(roomId: string, expired: boolean) {
    localStorage.removeItem("authToken");
    const next = encodeURIComponent(getCanvasPath(roomId));
    window.location.href = `/signin?next=${next}${expired ? "&expired=1" : ""}`;
}

export function RoomCanvas({roomId}: {roomId: string}) {
    const [socket, setSocket] = useState<WebSocket | null>(null);
    const [connectionError, setConnectionError] = useState<string | null>(null);
    const [notFound, setNotFound] = useState(!isBoardNumber(roomId));
    const [retryCount, setRetryCount] = useState(0);
    const retryTimeoutRef = useRef<NodeJS.Timeout | null>(null);
    const wsRef = useRef<WebSocket | null>(null);

    const connectWebSocket = () => {
        const token = localStorage.getItem("authToken");
        if (!token) {
            sendToSignIn(roomId, false);
            return;
        }

        setConnectionError(null);

        try {
            console.log("Attempting to connect to WebSocket:", getWsUrl());
            const ws = new WebSocket(`${getWsUrl()}?token=${encodeURIComponent(token)}`);
            wsRef.current = ws;
            
            ws.onopen = () => {
                console.log("WebSocket connected successfully");
                setSocket(ws);
                setRetryCount(0);
                
                // Join the room
                const data = JSON.stringify({
                    type: "join_room",
                    roomId
                });
                console.log("Joining room:", data);
                ws.send(data);
            };

            // The server rejected the login. It also closes with 1008 (below), but that
            // code can get lost on the way, so it sends this message first.
            let rejected = false;
            const onRejected = () => {
                if (rejected) return;
                rejected = true;
                sendToSignIn(roomId, true);
            };
            // Not ws.onmessage: the drawing code sets that one.
            ws.addEventListener("message", (event) => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === "unauthorized") onRejected();
                    if (data.type === "error" && data.message === "Room not found") setNotFound(true);
                } catch {
                    // Not JSON; the drawing code deals with it.
                }
            });

            ws.onerror = (error) => {
                console.error("WebSocket error:", error);
                // Don't set error immediately, let onclose handle it
            };

            ws.onclose = (event) => {
                console.log("WebSocket closed:", event.code, event.reason);
                setSocket(null);
                
                if (retryTimeoutRef.current) {
                    clearTimeout(retryTimeoutRef.current);
                }

                // 1008: the server rejected the login (expired, or signed with an old secret).
                // Retrying can't help, so ask the user to sign in again.
                if (rejected || event.code === 1008) {
                    onRejected();
                    return;
                }

                if (event.code !== 1000 && event.code !== 1001) {
                    const delay = Math.min(1000 * Math.pow(2, retryCount), 10000);
                    console.log(`Attempting to reconnect in ${delay}ms... (attempt ${retryCount + 1})`);
                    
                    retryTimeoutRef.current = setTimeout(() => {
                        setRetryCount(prev => prev + 1);
                        connectWebSocket();
                    }, delay);
                } else {
                    setConnectionError("Connection closed by server");
                }
            };

        } catch (error) {
            console.error("Error creating WebSocket:", error);
            setConnectionError("Failed to create WebSocket connection.");
        }
    };

    useEffect(() => {
        const missing = !isBoardNumber(roomId);
        setNotFound(missing);
        if (missing) return;

        const initTimeout = setTimeout(() => {
            connectWebSocket();
        }, 500);
        
        // Say goodbye when leaving, so the others' count is right at once: a hosted server can
        // take 10 seconds to notice a closed connection.
        const tellRoom = (type: "join_room" | "leave_room") => {
            const ws = wsRef.current;
            if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, roomId }));
        };
        const onPageHide = () => tellRoom("leave_room");
        // The browser may keep the page and bring it back, still connected, with the Back button.
        const onPageShow = (event: PageTransitionEvent) => {
            if (!event.persisted) return;
            if (localStorage.getItem("authToken")) tellRoom("join_room");
            else sendToSignIn(roomId, false);
        };
        // Signing out in one tab closes the boards in the others.
        const onStorage = (event: StorageEvent) => {
            if (event.key === "authToken" && event.newValue === null) sendToSignIn(roomId, false);
        };
        window.addEventListener("storage", onStorage);
        window.addEventListener("pagehide", onPageHide);
        window.addEventListener("pageshow", onPageShow);

        return () => {
            clearTimeout(initTimeout);
            if (retryTimeoutRef.current) {
                clearTimeout(retryTimeoutRef.current);
            }
            window.removeEventListener("pagehide", onPageHide);
            window.removeEventListener("pageshow", onPageShow);
            window.removeEventListener("storage", onStorage);
            tellRoom("leave_room");
            const ws = wsRef.current;
            wsRef.current = null;
            if (ws) {
                ws.onopen = null;
                ws.onclose = null; // closing on purpose, so don't reconnect
                ws.close(1000, "Component unmounting");
            }
        };
    }, [roomId]);
   
    // Without this the board would open empty, and nothing drawn on it would be saved.
    if (notFound) {
        return (
            <PageCard title="This board doesn't exist" intro="Check the number or the link, or ask the person who shared it for a new one.">
                <Link href="/room" className={`${primaryButton} w-full`}>Go to rooms</Link>
            </PageCard>
        );
    }

    if (connectionError) {
        return (
            <PageCard title="The board was disconnected" intro={`${connectionError}. What you drew before that is saved.`}>
                <button
                    onClick={() => {
                        setConnectionError(null);
                        setRetryCount(0);
                        connectWebSocket();
                    }}
                    className={`${primaryButton} w-full`}
                >
                    <RefreshCw size={16} /> Connect again
                </button>
                <Link href="/room" className={`${plainButton} mt-3 w-full`}>Go to rooms</Link>
            </PageCard>
        );
    }

    if (!socket) {
        return (
            <div className="squared flex h-dvh flex-col items-center justify-center gap-4 bg-paper p-4 text-center text-ink">
                <span className="animate-bounce"><LogoMark size={52} /></span>
                <p role="status" className="font-display text-xl font-bold">{retryCount > 0 ? "Connecting again..." : "Opening the board..."}</p>
                {/* The hosted server sleeps when nobody uses it */}
                <p className="max-w-xs text-sm text-muted">{retryCount > 0 ? "The connection was lost. This page keeps trying." : "The first time in a while, this can take up to a minute."}</p>
            </div>
        );
    }

    return (
        <div className="h-dvh">
            <Canvas roomId={roomId} socket={socket} />
        </div>
    );
}