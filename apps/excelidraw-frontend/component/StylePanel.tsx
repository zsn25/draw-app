import { ReactNode } from "react";
import { Lock, LockOpen } from "lucide-react";
import type { BoardState, StyleOptions } from "@/draw/Game";
import { floating } from "./styles";

const STROKES = [
    ["Black", "#1E1E1E"], ["Red", "#E03131"], ["Orange", "#E8590C"], ["Green", "#2F9E44"], ["Blue", "#1976D2"], ["Purple", "#7048E8"], ["Pink", "#D6336C"],
] as const;
const FILLS = [
    ["No", "transparent"], ["Red", "#FFC9C9"], ["Yellow", "#FFEC99"], ["Green", "#B2F2BB"], ["Blue", "#E3F2FD"], ["Purple", "#D0BFFF"], ["Pink", "#FCC2D7"],
] as const;
const WIDTHS = [["Thin", 2], ["Medium", 4], ["Thick", 8]] as const;
const PATTERNS = [["Solid", "solid", undefined], ["Dashed", "dashed", "6 4"], ["Dotted", "dotted", "0.1 4.5"]] as const;

function Swatches({ kind, colors, value, onPick }: { kind: string; colors: readonly (readonly [string, string])[]; value: string; onPick: (color: string) => void }) {
    const custom = !colors.some(([, color]) => color.toLowerCase() === value.toLowerCase());
    const chosen = "ring-2 ring-accent ring-offset-2 ring-offset-surface";
    return (
        <Section title={kind}>
            <div className="flex items-center justify-between">
                {colors.map(([name, color]) => (
                    <button
                        key={color}
                        onClick={() => onPick(color)}
                        className={`shown-color h-6 w-6 rounded-lg border border-black/15 ${color === "transparent" ? "see-through" : ""} ${color.toLowerCase() === value.toLowerCase() ? chosen : ""}`}
                        aria-label={`${name} ${kind.toLowerCase()}`}
                        title={`${name} ${kind.toLowerCase()}`}
                        aria-pressed={color.toLowerCase() === value.toLowerCase()}
                    >
                        <span style={{ backgroundColor: color }} />
                    </button>
                ))}
                <label title={`Any ${kind.toLowerCase()} color`} className={`relative h-6 w-6 cursor-pointer overflow-hidden rounded-lg border border-black/15 any-color ${custom ? chosen : ""}`}>
                    <input
                        type="color"
                        aria-label={`Any ${kind.toLowerCase()} color`}
                        value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff"}
                        onChange={(e) => onPick(e.target.value)}
                        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                </label>
            </div>
        </Section>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <div>
            <p className="mb-1.5 text-xs font-medium text-muted">{title}</p>
            {children}
        </div>
    );
}

function Choice({ label, chosen, onClick, children }: { label: string; chosen: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            onClick={onClick}
            aria-label={label}
            title={label}
            aria-pressed={chosen}
            className={`flex h-9 flex-1 items-center justify-center rounded-lg transition-colors ${chosen ? "bg-accent-soft text-accent-ink" : "text-ink hover:bg-hover"}`}
        >
            {children}
        </button>
    );
}

/** How the selected shapes look, and the next ones. */
export function StylePanel({ board, onChange, onKeepTool }: {
    board: BoardState;
    onChange: (change: Partial<StyleOptions>) => void;
    onKeepTool: (keep: boolean) => void;
}) {
    const { style } = board;
    return (
        <div role="group" aria-label="Style" className={`pointer-events-auto max-h-[46dvh] w-[min(17rem,calc(100vw-1.5rem))] space-y-3 overflow-y-auto p-3.5 lg:max-h-none ${floating}`}>
            <Swatches kind="Stroke" colors={STROKES} value={style.strokeColor} onPick={(strokeColor) => onChange({ strokeColor })} />
            <Swatches kind="Fill" colors={FILLS} value={style.fillColor} onPick={(fillColor) => onChange({ fillColor })} />
            <div className="grid grid-cols-2 gap-4">
                <Section title="Width">
                    <div className="flex gap-1">
                        {WIDTHS.map(([name, width]) => (
                            <Choice key={name} label={`${name} line`} chosen={style.strokeWidth === width} onClick={() => onChange({ strokeWidth: width })}>
                                <span className="w-5 rounded-full bg-current" style={{ height: { 2: 2, 4: 4, 8: 7 }[width] }} />
                            </Choice>
                        ))}
                    </div>
                </Section>
                <Section title="Line">
                    <div className="flex gap-1">
                        {PATTERNS.map(([name, pattern, dash]) => (
                            <Choice key={name} label={`${name} line`} chosen={style.pattern === pattern} onClick={() => onChange({ pattern })}>
                                <svg width="22" height="6" aria-hidden="true"><path d="M2 3H20" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={dash} /></svg>
                            </Choice>
                        ))}
                    </div>
                </Section>
                <Section title="Corners">
                    <div className="flex gap-1">
                        {[["Sharp corners", false, "M4 16V4H16"], ["Round corners", true, "M4 16V11A7 7 0 0 1 11 4H16"]].map(([name, rounded, path]) => (
                            <Choice key={String(name)} label={String(name)} chosen={style.rounded === rounded} onClick={() => onChange({ rounded: !!rounded })}>
                                <svg width="20" height="20" aria-hidden="true"><path d={String(path)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
                            </Choice>
                        ))}
                    </div>
                </Section>
                <Section title={`Opacity ${Math.round(style.opacity * 100)}%`}>
                    <input
                        type="range"
                        min="10"
                        max="100"
                        step="10"
                        aria-label="Opacity"
                        value={Math.round(style.opacity * 100)}
                        onChange={(e) => onChange({ opacity: Number(e.target.value) / 100 })}
                        className="h-9 w-full accent-[rgb(var(--accent))]"
                    />
                </Section>
            </div>
            <button
                onClick={() => onKeepTool(!board.keepTool)}
                aria-pressed={board.keepTool}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs transition-colors ${board.keepTool ? "bg-accent-soft text-accent-ink" : "text-muted hover:bg-hover"}`}
            >
                {board.keepTool ? <Lock size={14} /> : <LockOpen size={14} />}
                Keep the tool after drawing
            </button>
        </div>
    );
}