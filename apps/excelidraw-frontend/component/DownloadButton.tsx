"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import type { Game } from "@/draw/Game";

/** Saves a picture of the whole drawing. */
export function DownloadButton({ roomId, game }: { roomId: string; game?: Game }) {
    const [message, setMessage] = useState("");

    useEffect(() => {
        if (!message) return;
        const timer = setTimeout(() => setMessage(""), 3000);
        return () => clearTimeout(timer);
    }, [message]);

    const download = async () => {
        if (!game) return;
        try {
            const picture = await game.toPng();
            if (!picture) {
                setMessage("Nothing to download yet");
                return;
            }
            setMessage("");
            const url = URL.createObjectURL(picture);
            const link = document.createElement("a");
            link.download = `drawsync-board-${roomId}.png`;
            link.href = url;
            link.click();
            // Later, because some browsers are still reading it when click() returns.
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (error) {
            console.error("Error saving the picture:", error);
            setMessage("Couldn't save the picture");
        }
    };

    return (
        <div className="relative">
            <button
                onClick={download}
                className="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-all duration-200"
                title="Download"
            >
                <Download size={16} />
            </button>
            <span
                role="status"
                className={message
                    ? "absolute left-full top-1/2 -translate-y-1/2 ml-4 z-50 px-3 py-1.5 rounded-lg bg-gray-900 text-white text-xs whitespace-nowrap shadow-lg"
                    : "sr-only"}
            >
                {message}
            </span>
        </div>
    );
}
