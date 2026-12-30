import { Dialog } from "./Dialog";

const GROUPS: [string, [string, string][]][] = [
    ["Tools", [
        ["Select", "V"], ["Hand", "H"], ["Pencil", "P"], ["Rectangle", "R"], ["Diamond", "D"], ["Circle", "O"], ["Arrow", "A"], ["Line", "L"],
        ["Text", "T"], ["Eraser", "E"], ["Color Picker", "I"],
    ]],
    ["Shapes", [
        ["Select all", "Ctrl A"], ["Add to selection", "Shift + click"], ["Undo", "Ctrl Z"], ["Redo", "Ctrl Y"], ["Copy", "Ctrl C"], ["Cut", "Ctrl X"], ["Paste", "Ctrl V"], ["Duplicate", "Ctrl D"],
        ["Delete", "Delete"], ["To front / to back", "] / ["], ["Move a little", "Arrow keys"], ["Square, circle or straight line", "Shift + draw"],
    ]],
    ["Board", [
        ["Open file", "Ctrl O"], ["Save to file", "Ctrl S"], ["Export image", "Ctrl Shift E"], ["Zoom in / out", "Ctrl + / Ctrl -"],
        ["Back to 100%", "Ctrl 0"], ["Show everything", "Shift 1"], ["Move the board", "Space + drag"],
    ]],
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
    return (
        <Dialog title="Help and shortcuts" onClose={onClose} wide>
            <ul className="mb-6 space-y-1.5 text-sm leading-relaxed text-muted">
                <li>Tap a shape with Select to move it, resize it by its corners, or change its colors.</li>
                <li>Drag a box around several shapes with Select to move, copy, color or delete them together.</li>
                <li>Pinch with two fingers, or scroll, to zoom. This works with every tool.</li>
                <li>Double-click a text with Select, or tap it with Text, to go on typing.</li>
                <li>The Color Picker takes over the colors of the shape you tap.</li>
                <li>Open file also takes Excalidraw drawings. Pictures inside them are left out.</li>
            </ul>
            <div className="grid gap-6 sm:grid-cols-3">
                {GROUPS.map(([title, keys]) => (
                    <section key={title}>
                        <h3 className="mb-2 font-display text-base font-bold">{title}</h3>
                        <dl className="space-y-1.5 text-xs">
                            {keys.map(([what, key]) => (
                                <div key={what} className="flex items-baseline justify-between gap-3">
                                    <dt className="text-muted">{what}</dt>
                                    <dd className="shrink-0 font-medium">{key}</dd>
                                </div>
                            ))}
                        </dl>
                    </section>
                ))}
            </div>
        </Dialog>
    );
}
