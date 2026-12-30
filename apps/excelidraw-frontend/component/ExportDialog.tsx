import { useEffect, useState } from "react";
import { Copy, Download } from "lucide-react";
import type { Game } from "@/draw/Game";
import { saveAs } from "@/lib/saveAs";
import { Dialog } from "./Dialog";
import { plainButton, primaryButton } from "./styles";

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
    return (
        <label className="flex cursor-pointer items-center justify-between py-1 text-sm">
            {label}
            <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
            <span className="h-6 w-10 rounded-full bg-line p-0.5 transition-colors after:block after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-accent peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-focus-visible:ring-offset-2" />
        </label>
    );
}

/** Saves the whole drawing as a picture, or copies it. */
export function ExportDialog({ game, roomId, dark: startDark, onClose, notify }: {
    game: Game;
    roomId: string;
    dark: boolean;
    onClose: () => void;
    notify: (message: string) => void;
}) {
    const [background, setBackground] = useState(true);
    const [dark, setDark] = useState(startDark);
    const [scale, setScale] = useState(2);
    const [preview, setPreview] = useState<string | null>(null);
    const [problem, setProblem] = useState("");
    const name = `drawsync-board-${roomId}`;

    useEffect(() => {
        let url: string | null = null;
        let gone = false;
        game.toPng({ background, dark, scale: 1 }).then((picture) => {
            if (!picture || gone) return;
            url = URL.createObjectURL(picture);
            setPreview(url);
        }, () => setPreview(null));
        return () => {
            gone = true;
            if (url) URL.revokeObjectURL(url);
        };
    }, [game, background, dark]);

    const save = async (make: () => Promise<Blob | null> | Blob | null, extension: string) => {
        try {
            const picture = await make();
            if (!picture) return;
            saveAs(picture, `${name}.${extension}`);
            notify("Picture saved");
            onClose();
        } catch (error) {
            console.error("Error saving the picture:", error);
            setProblem("Couldn't save the picture");
        }
    };

    const copy = async () => {
        try {
            const picture = game.toPng({ background, dark, scale }).then((blob) => {
                if (!blob) throw new Error("The board is empty");
                return blob;
            });
            // Given as a promise, or Safari forgets that a button was pressed
            await navigator.clipboard.write([new ClipboardItem({ "image/png": picture })]);
            notify("Picture copied");
            onClose();
        } catch {
            setProblem("This browser doesn't allow copying pictures. Save it as PNG instead.");
        }
    };

    return (
        <Dialog title="Export image" onClose={onClose} wide>
            <div className="grid gap-5 sm:grid-cols-[1.2fr_1fr]">
                <div className="see-through flex h-44 items-center justify-center overflow-hidden rounded-2xl border border-line p-3 sm:h-64">
                    {/* Not next/image: it is made on the spot */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {preview && <img src={preview} alt="How the picture will look" className="max-h-full max-w-full object-contain" />}
                </div>
                <div className="space-y-2">
                    <Switch label="Background" on={background} onChange={setBackground} />
                    <Switch label="Dark colors" on={dark} onChange={setDark} />
                    <div className="flex items-center justify-between py-1 text-sm">
                        Size
                        <div className="flex rounded-xl bg-hover p-1">
                            {[1, 2, 3].map((size) => (
                                <button key={size} onClick={() => setScale(size)} aria-pressed={scale === size} className={`rounded-lg px-3 py-1 text-xs font-semibold ${scale === size ? "bg-accent text-white" : "text-muted"}`}>
                                    {size}x
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 pt-2">
                        <button className={primaryButton} onClick={() => save(() => game.toPng({ background, dark, scale }), "png")}><Download size={16} /> PNG</button>
                        <button className={plainButton} onClick={() => save(() => game.toSvg({ background, dark, scale }), "svg")}><Download size={16} /> SVG</button>
                    </div>
                    <button className={`${plainButton} w-full`} onClick={copy}><Copy size={16} /> Copy to clipboard</button>
                    {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
                </div>
            </div>
        </Dialog>
    );
}