import { useEffect, useState } from "react";
import { Pencil } from "lucide-react";

// How long someone counts as drawing after a new shape of theirs
const SHOWN_FOR = 3000;

/** The account this browser is signed in with, read from the login token. */
function ownUserId(): string | null {
    try {
        const payload = localStorage.getItem("authToken")!.split(".")[1]!;
        return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).userId ?? null;
    } catch {
        return null;
    }
}

/** A small note that says which other people are drawing right now. */
export function DrawingIndicator({ roomId, socket }: { roomId: string; socket: WebSocket }) {
    // Names, by user
    const [drawing, setDrawing] = useState<Record<string, string>>({});

    useEffect(() => {
        const self = ownUserId();
        const timers = new Map<string, ReturnType<typeof setTimeout>>();

        const handleMessage = (event: MessageEvent) => {
            let data;
            try {
                data = JSON.parse(event.data);
            } catch {
                return;
            }
            if (data.type !== "draw" || String(data.roomId) !== String(roomId) || !data.drawingUser) return;
            const { userId, userName } = data.drawingUser;
            if (userId === self) return;

            setDrawing((others) => ({ ...others, [userId]: userName }));
            clearTimeout(timers.get(userId));
            timers.set(userId, setTimeout(() => {
                setDrawing(({ [userId]: _, ...others }) => others);
            }, SHOWN_FOR));
        };

        socket.addEventListener("message", handleMessage);
        return () => {
            socket.removeEventListener("message", handleMessage);
            timers.forEach((timer) => clearTimeout(timer));
            setDrawing({});
        };
    }, [socket, roomId]);

    const names = Object.values(drawing);
    if (names.length === 0) return null;

    return (
        <div className="flex items-center space-x-1.5 max-w-48 rounded-xl border border-line bg-surface/95 px-2.5 py-1.5 text-xs text-ink shadow-float">
            <Pencil size={12} className="shrink-0 text-accent-ink" />
            {/* A long name is cut short, not the words after it */}
            <span className="flex min-w-0 whitespace-pre">
                <span className="truncate">{names.length === 1 ? names[0] : `${names.length} people`}</span>
                <span className="shrink-0">{names.length === 1 ? " is drawing" : " are drawing"}</span>
            </span>
        </div>
    );
}
