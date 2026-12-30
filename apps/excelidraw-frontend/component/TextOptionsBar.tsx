import { Bold, Minus, Plus } from "lucide-react";
import { TEXT_FONTS, TEXT_SIZES, type TextFont, type TextOptions } from "@/draw/textOptions";
import { floating } from "./styles";

const COLORS = [
    ["Black", "#000000"], ["Gray", "#757575"], ["Blue", "#1565C0"], ["Green", "#2E7D32"],
    ["Orange", "#F57C00"], ["Red", "#D32F2F"], ["Pink", "#EC407A"], ["Purple", "#7B1FA2"],
] as const;

const button = (pressed = false) =>
    `flex h-8 w-8 items-center justify-center rounded-lg text-sm transition-colors disabled:opacity-30 ${
        pressed ? "bg-accent text-white" : "text-ink enabled:hover:bg-hover"
    }`;

/** Font, size, boldness and color, for the selected text and the next ones. */
export function TextOptionsBar({ options, onChange }: { options: TextOptions; onChange: (change: Partial<TextOptions>) => void }) {
    const smaller = TEXT_SIZES.filter((size) => size < options.size).pop();
    const larger = TEXT_SIZES.find((size) => size > options.size);
    return (
        <div
            role="group"
            aria-label="Text options"
            // Keeps the focus on the text being typed, or a phone would close its keyboard
            onMouseDown={(e) => e.preventDefault()}
            className={`pointer-events-auto w-max space-y-2 p-2 ${floating}`}
        >
            <div className="flex items-center justify-center space-x-1">
                {(Object.keys(TEXT_FONTS) as TextFont[]).map((font) => (
                    <button
                        key={font}
                        onClick={() => onChange({ font })}
                        className={button(options.font === font)}
                        style={{ fontFamily: TEXT_FONTS[font].family }}
                        aria-label={TEXT_FONTS[font].label}
                        title={TEXT_FONTS[font].label}
                        aria-pressed={options.font === font}
                    >
                        Aa
                    </button>
                ))}
                <button onClick={() => onChange({ bold: !options.bold })} className={button(options.bold)} aria-label="Bold" title="Bold" aria-pressed={options.bold}>
                    <Bold size={15} />
                </button>
                <button onClick={() => smaller && onChange({ size: smaller })} disabled={!smaller} className={button()} aria-label="Smaller text" title="Smaller text">
                    <Minus size={15} />
                </button>
                <span className="w-6 text-center text-xs tabular-nums text-ink" title="Text size">{Math.round(options.size)}</span>
                <button onClick={() => larger && onChange({ size: larger })} disabled={!larger} className={button()} aria-label="Larger text" title="Larger text">
                    <Plus size={15} />
                </button>
            </div>
            <div className="flex items-center justify-between px-1">
                {COLORS.map(([name, color]) => (
                    <button
                        key={color}
                        onClick={() => onChange({ color })}
                        className={`shown-color h-7 w-7 rounded-full border border-black/10 ${options.color.toUpperCase() === color ? "ring-2 ring-accent ring-offset-2 ring-offset-surface" : ""}`}
                        aria-label={`${name} text`}
                        title={`${name} text`}
                        aria-pressed={options.color.toUpperCase() === color}
                    >
                        <span style={{ backgroundColor: color }} />
                    </button>
                ))}
            </div>
        </div>
    );
}