import { Bold, Minus, Plus } from "lucide-react";
import { TEXT_FONTS, TEXT_SIZES, type TextFont, type TextOptions } from "@/draw/textOptions";

const COLORS = [
    ["Black", "#000000"], ["Gray", "#757575"], ["Blue", "#1565C0"], ["Green", "#2E7D32"],
    ["Orange", "#F57C00"], ["Red", "#D32F2F"], ["Pink", "#EC407A"], ["Purple", "#7B1FA2"],
] as const;

const button = (pressed = false) =>
    `w-8 h-8 rounded border flex items-center justify-center text-sm transition-colors disabled:opacity-30 ${
        pressed ? "bg-gray-900 border-gray-900 text-white" : "bg-white border-gray-200 text-gray-700"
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
            className="absolute bottom-20 left-1/2 -translate-x-1/2 w-max z-10 bg-white/95 backdrop-blur-md rounded-2xl p-2 border border-gray-200/60 shadow-lg space-y-2"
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
                    <Bold size={14} />
                </button>
                <button onClick={() => smaller && onChange({ size: smaller })} disabled={!smaller} className={button()} aria-label="Smaller text" title="Smaller text">
                    <Minus size={14} />
                </button>
                <span className="w-6 text-center text-xs text-gray-700" title="Text size">{Math.round(options.size)}</span>
                <button onClick={() => larger && onChange({ size: larger })} disabled={!larger} className={button()} aria-label="Larger text" title="Larger text">
                    <Plus size={14} />
                </button>
            </div>
            <div className="flex items-center justify-between px-1">
                {COLORS.map(([name, color]) => (
                    <button
                        key={color}
                        onClick={() => onChange({ color })}
                        className={`w-7 h-7 rounded-full border border-gray-300 ${options.color.toUpperCase() === color ? "ring-2 ring-gray-900 ring-offset-1" : ""}`}
                        style={{ backgroundColor: color }}
                        aria-label={`${name} text`}
                        title={`${name} text`}
                        aria-pressed={options.color.toUpperCase() === color}
                    />
                ))}
            </div>
        </div>
    );
}