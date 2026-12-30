import { ReactNode, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FolderOpen, HelpCircle, Home, ImageDown, Menu, Monitor, Moon, Save, Sparkles, Sun, Trash2 } from "lucide-react";
import { AI_ENABLED } from "@/config";
import type { Page, PagePattern } from "@/draw/shapes";
import type { Theme } from "@/lib/theme";
import { floating } from "./styles";
import { SignOutButton } from "./SignOutButton";

const BACKGROUNDS = [
    ["White", "#ffffff"], ["Paper", "#fdf8ec"], ["Mint", "#eefaf2"], ["Sky", "#eef6ff"], ["Rose", "#fff1f3"], ["Gray", "#f1f3f5"],
] as const;
const PATTERNS: [string, PagePattern][] = [["Grid", "grid"], ["Dots", "dots"], ["Lines", "lines"], ["Plain", "none"]];
const THEMES: [string, Theme, ReactNode][] = [["Light", "light", <Sun key="l" size={16} />], ["Dark", "dark", <Moon key="d" size={16} />], ["Same as device", "system", <Monitor key="s" size={16} />]];

const item = "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-ink transition-colors hover:bg-hover";

/** The board's menu: files, pictures, the page and the theme. */
export function MainMenu({ page, onPage, theme, onTheme, onOpen, onSave, onExport, onClear, onHelp }: {
    page: Page;
    onPage: (change: Partial<Pick<Page, "background" | "pattern">>) => void;
    theme: Theme;
    onTheme: (theme: Theme) => void;
    onOpen: () => void;
    onSave: () => void;
    onExport: () => void;
    onClear: () => void;
    onHelp: () => void;
}) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            // Only this menu, not what is selected on the board
            e.stopPropagation();
            setOpen(false);
        };
        document.addEventListener("pointerdown", onDown, true);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("pointerdown", onDown, true);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [open]);

    const entry = (label: string, icon: ReactNode, action: () => void, keys?: string) => (
        <button className={item} onClick={() => { setOpen(false); action(); }}>
            <span className="text-muted">{icon}</span>
            <span className="flex-1">{label}</span>
            {keys && <kbd className="hidden font-sans text-xs text-muted lg:block">{keys}</kbd>}
        </button>
    );

    return (
        <div ref={ref} className="relative">
            <button
                onClick={() => setOpen(!open)}
                aria-label="Menu"
                title="Menu"
                aria-expanded={open}
                className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${open ? "bg-accent-soft text-accent-ink" : "text-ink hover:bg-hover"}`}
            >
                <Menu size={18} />
            </button>
            {open && (
                <div role="group" aria-label="Main menu" className={`absolute -left-1.5 top-full z-40 mt-3 max-h-[calc(100dvh-6rem)] w-[min(18rem,calc(100vw-1.5rem))] overflow-y-auto p-2 !bg-surface ${floating}`}>
                    {entry("Open file", <FolderOpen size={17} />, onOpen, "Ctrl+O")}
                    {entry("Save to file", <Save size={17} />, onSave, "Ctrl+S")}
                    {entry("Export image", <ImageDown size={17} />, onExport, "Ctrl+Shift+E")}
                    {entry("Clear the board", <Trash2 size={17} />, onClear)}
                    <hr className="my-2 border-line" />
                    <div className="space-y-2.5 px-3 py-1">
                        <p className="text-xs font-medium text-muted">Page, for everyone on this board</p>
                        <div className="flex items-center justify-between">
                            {BACKGROUNDS.map(([name, color]) => (
                                <button
                                    key={color}
                                    onClick={() => onPage({ background: color })}
                                    aria-label={`${name} page`}
                                    title={`${name} page`}
                                    aria-pressed={page.background.toLowerCase() === color}
                                    className={`shown-color h-7 w-7 rounded-lg border border-black/15 ${page.background.toLowerCase() === color ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}
                                >
                                    <span style={{ backgroundColor: color }} />
                                </button>
                            ))}
                            <label title="Any page color" className="any-color relative h-7 w-7 cursor-pointer overflow-hidden rounded-lg border border-black/15">
                                <input type="color" aria-label="Any page color" value={page.background} onChange={(e) => onPage({ background: e.target.value })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                            </label>
                        </div>
                        <div className="flex rounded-xl bg-hover p-1">
                            {PATTERNS.map(([name, pattern]) => (
                                <button key={pattern} onClick={() => onPage({ pattern })} aria-pressed={page.pattern === pattern} className={`flex-1 rounded-lg py-1.5 text-xs font-medium ${page.pattern === pattern ? "bg-surface text-ink shadow-sm" : "text-muted"}`}>
                                    {name}
                                </button>
                            ))}
                        </div>
                    </div>
                    <hr className="my-2 border-line" />
                    <div className="flex items-center justify-between px-3 py-1 text-sm">
                        Theme
                        <div className="flex rounded-xl bg-hover p-1">
                            {THEMES.map(([name, value, icon]) => (
                                <button key={value} onClick={() => onTheme(value)} aria-label={name} title={name} aria-pressed={theme === value} className={`rounded-lg px-3 py-1.5 ${theme === value ? "bg-surface text-ink shadow-sm" : "text-muted"}`}>
                                    {icon}
                                </button>
                            ))}
                        </div>
                    </div>
                    <hr className="my-2 border-line" />
                    {entry("Help and shortcuts", <HelpCircle size={17} />, onHelp, "?")}
                    {AI_ENABLED && <Link href="/ai-tools" className={item}><Sparkles size={17} className="text-muted" /> AI tools</Link>}
                    <Link href="/room" className={item}><Home size={17} className="text-muted" /> All boards</Link>
                    <SignOutButton className={item} />
                </div>
            )}
        </div>
    );
}