"use client";

import { getCanvasPath, getWsUrl } from "@/config";
import { initDraw } from "@/draw";
import { useEffect, useRef, useState } from "react";
import {Canvas } from "./canvas";
import { Wifi, WifiOff, RefreshCw, AlertCircle } from "lucide-react";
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
    const [isConnecting, setIsConnecting] = useState(false);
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

        setIsConnecting(true);
        setConnectionError(null);

        try {
            console.log("Attempting to connect to WebSocket:", getWsUrl());
            const ws = new WebSocket(`${getWsUrl()}?token=${encodeURIComponent(token)}`);
            wsRef.current = ws;
            
            ws.onopen = () => {
                console.log("WebSocket connected successfully");
                setSocket(ws);
                setIsConnecting(false);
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
                setIsConnecting(false);
                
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
            setIsConnecting(false);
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
            <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
                <div className="max-w-md w-full space-y-4 bg-white p-8 rounded-xl shadow-lg text-center">
                    <AlertCircle className="mx-auto h-12 w-12 text-indigo-600" />
                    <h1 className="text-2xl font-bold text-gray-900">This board doesn&apos;t exist</h1>
                    <p className="text-sm text-gray-600">
                        Check the number or the link, or ask the person who shared it for a new one.
                    </p>
                    <Link
                        href="/room"
                        className="block w-full py-3 px-4 rounded-md text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 transition-colors"
                    >
                        Go to rooms
                    </Link>
                </div>
            </div>
        );
    }

    if (connectionError) {
        return (
            <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center p-4">
                <div className="max-w-md w-full space-y-6 bg-white/10 backdrop-blur-md p-8 rounded-2xl border border-white/20 shadow-2xl text-center">
                    <div className="flex justify-center">
                        <div className="w-16 h-16 bg-red-500/20 rounded-full flex items-center justify-center">
                            <AlertCircle className="w-8 h-8 text-red-400" />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <h2 className="text-white text-xl font-semibold">Connection Error</h2>
                        <p className="text-white/70">{connectionError}</p>
                    </div>
                    <div className="space-y-3">
                        <button 
                            onClick={() => {
                                setConnectionError(null);
                                setRetryCount(0);
                                connectWebSocket();
                            }}
                            className="w-full bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-medium transition-colors duration-200 flex items-center justify-center space-x-2"
                        >
                            <RefreshCw className="w-4 h-4" />
                            <span>Retry Connection</span>
                        </button>
                        <button 
                            onClick={() => window.location.href = '/signin'}
                            className="w-full bg-white/10 hover:bg-white/20 text-white px-6 py-3 rounded-xl font-medium transition-colors duration-200"
                        >
                            Back to Sign In
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    if (isConnecting) {
        return (
            <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center p-4">
                <div className="max-w-md w-full space-y-6 bg-white/10 backdrop-blur-md p-8 rounded-2xl border border-white/20 shadow-2xl text-center">
                    <div className="flex justify-center">
                        <div className="w-16 h-16 bg-blue-500/20 rounded-full flex items-center justify-center">
                            <Wifi className="w-8 h-8 text-blue-400 animate-pulse" />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <h2 className="text-white text-xl font-semibold">Connecting to server...</h2>
                        <p className="text-white/70">Establishing secure connection</p>
                    </div>
                    <div className="flex justify-center">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-400"></div>
                    </div>
                    {retryCount > 0 && (
                        <p className="text-white/50 text-sm">Retry attempt {retryCount}</p>
                    )}
                </div>
            </div>
        );
    }

    if (!socket) {
        return (
            <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center p-4">
                <div className="max-w-md w-full space-y-6 bg-white/10 backdrop-blur-md p-8 rounded-2xl border border-white/20 shadow-2xl text-center">
                    <div className="flex justify-center">
                        <div className="w-16 h-16 bg-gray-500/20 rounded-full flex items-center justify-center">
                            <WifiOff className="w-8 h-8 text-gray-400" />
                        </div>
                    </div>
                    <div className="space-y-2">
                        <h2 className="text-white text-xl font-semibold">No connection</h2>
                        <p className="text-white/70">Unable to establish connection</p>
                    </div>
                    <button 
                        onClick={() => {
                            setRetryCount(0);
                            connectWebSocket();
                        }}
                        className="w-full bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-medium transition-colors duration-200 flex items-center justify-center space-x-2"
                    >
                        <Wifi className="w-4 h-4" />
                        <span>Connect</span>
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="h-screen">
            <Canvas roomId={roomId} socket={socket} />
        </div>
    );
}