"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Share2, X } from "lucide-react";
import { getCanvasPath } from "@/config";

/** Copies the board's link, or shows it to copy by hand if the browser blocks copying. */
export function ShareButton({ roomId }: { roomId: string }) {
    const [copied, setCopied] = useState(false);
    const [manualLink, setManualLink] = useState<string | null>(null);
    const wrapperRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), 2000);
        return () => clearTimeout(timer);
    }, [copied]);

    // Keep key presses here away from the board, which uses Ctrl+C to copy shapes and Space
    // to pan. A React handler would run too late: the board listens on the document.
    useEffect(() => {
        const wrapper = wrapperRef.current;
        if (!wrapper) return;
        const onKeyDown = (e: KeyboardEvent) => {
            e.stopPropagation();
            if (e.key === "Escape") setManualLink(null);
        };
        wrapper.addEventListener("keydown", onKeyDown);
        return () => wrapper.removeEventListener("keydown", onKeyDown);
    }, []);

    const share = async () => {
        const link = window.location.origin + getCanvasPath(roomId);
        try {
            // Missing on plain http, except on localhost; that also ends up in the catch.
            await navigator.clipboard.writeText(link);
            setManualLink(null);
            setCopied(true);
        } catch {
            setManualLink(link);
        }
    };

    return (
        <div ref={wrapperRef} className="relative">
            <button
                onClick={share}
                className="flex items-center space-x-1 px-2 py-1.5 rounded bg-gray-900 text-white text-xs font-medium whitespace-nowrap hover:bg-gray-700 transition-all duration-200"
                title="Copy a link to this board"
            >
                {copied ? <Check size={14} /> : <Share2 size={14} />}
                <span>{copied ? "Link copied" : "Share"}</span>
            </button>
            {/* Read out by screen readers. Outside the button, or it would hide the button's name. */}
            <span role="status" className="sr-only">{copied ? "Board link copied" : ""}</span>

            {manualLink && (
                <div className="absolute right-0 top-full mt-2 z-50 w-72 bg-white rounded-xl p-3 border border-gray-200 shadow-lg">
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-xs text-gray-700">Copy this link to share the board:</p>
                        <button
                            onClick={() => setManualLink(null)}
                            className="p-1 text-gray-500 hover:text-gray-900"
                            aria-label="Close board link"
                        >
                            <X size={14} />
                        </button>
                    </div>
                    <input
                        readOnly
                        autoFocus
                        value={manualLink}
                        aria-label="Board link"
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full px-2 py-1.5 border border-gray-300 rounded text-xs text-gray-900 bg-gray-50"
                    />
                </div>
            )}
        </div>
    );
}
