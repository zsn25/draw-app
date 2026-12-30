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
                className="flex h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-accent px-3.5 text-sm font-semibold text-white transition hover:brightness-110"
                title="Copy a link to this board"
            >
                {copied ? <Check size={14} /> : <Share2 size={14} />}
                <span>{copied ? "Link copied" : "Share"}</span>
            </button>
            {/* Read out by screen readers. Outside the button, or it would hide the button's name. */}
            <span role="status" className="sr-only">{copied ? "Board link copied" : ""}</span>

            {manualLink && (
                <div className="absolute right-0 top-full z-50 mt-3 w-72 rounded-2xl border border-line bg-surface p-3 shadow-float">
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-xs text-ink">Copy this link to share the board:</p>
                        <button
                            onClick={() => setManualLink(null)}
                            className="p-1 text-muted hover:text-ink"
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
                        className="w-full select-text rounded-lg border border-line bg-paper px-2 py-1.5 text-xs text-ink"
                    />
                </div>
            )}
        </div>
    );
}
