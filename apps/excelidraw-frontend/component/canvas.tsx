import { useCallback, useEffect, useRef, useState } from "react";
import {
    ArrowUpRight, BringToFront, Circle, Copy, Diamond, Eraser, Hand, Maximize, Minus, MousePointer2, Palette, Pencil, Pipette, Plus, Redo2,
    SendToBack, Slash, Square, Trash2, Type, Undo2, Users,
} from "lucide-react";
import { Game, type BoardState, type Tool } from "@/draw/Game";
import { rememberBoard } from "@/lib/recentBoards";
import { saveAs } from "@/lib/saveAs";
import { useTheme } from "@/lib/theme";
import { Dialog } from "./Dialog";
import { floating, plainButton, primaryButton } from "./styles";
import { DrawingIndicator } from "./DrawingIndicator";
import { ExportDialog } from "./ExportDialog";
import { HelpDialog } from "./HelpDialog";
import { IconButton } from "./IconButton";
import { LiveCursors } from "./LiveCursors";
import { LogoMark } from "./Logo";
import { MainMenu } from "./MainMenu";
import { ShareButton } from "./ShareButton";
import { StylePanel } from "./StylePanel";
import { TextOptionsBar } from "./TextOptionsBar";

const TOOLS: { tool: Tool; label: string; key: string; icon: typeof Hand }[] = [
    { tool: "select", label: "Select", key: "V", icon: MousePointer2 },
    { tool: "hand", label: "Hand", key: "H", icon: Hand },
    { tool: "pencil", label: "Pencil", key: "P", icon: Pencil },
    { tool: "rect", label: "Rectangle", key: "R", icon: Square },
    { tool: "diamond", label: "Diamond", key: "D", icon: Diamond },
    { tool: "circle", label: "Circle", key: "O", icon: Circle },
    { tool: "arrow", label: "Arrow", key: "A", icon: ArrowUpRight },
    { tool: "line", label: "Line", key: "L", icon: Slash },
    { tool: "text", label: "Text", key: "T", icon: Type },
    { tool: "erase", label: "Eraser", key: "E", icon: Eraser },
    { tool: "colorpicker", label: "Color Picker", key: "I", icon: Pipette },
];
const STYLED_TOOLS: Tool[] = ["pencil", "rect", "diamond", "circle", "arrow", "line"];

const WELCOMED = "drawsync-welcomed";
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function Canvas({ roomId, socket }: { roomId: string; socket: WebSocket }) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [game, setGame] = useState<Game>();
    const [board, setBoard] = useState<BoardState | null>(null);
    const [isConnected, setIsConnected] = useState(false);
    const [participantCount, setParticipantCount] = useState(1);
    const { theme, dark, choose: chooseTheme } = useTheme();

    const [dialog, setDialog] = useState<"welcome" | "help" | "export" | "clear" | null>(null);
    // A file that was chosen, until it is clear where its shapes go
    const [file, setFile] = useState<{ name: string; text: string } | null>(null);
    const [message, setMessage] = useState<{ text: string } | null>(null);
    const notify = useCallback((text: string) => setMessage({ text }), []);
    // On small screens the style panel opens with a button
    const [styleOpen, setStyleOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [typing, setTyping] = useState(false);
    const [textInput, setTextInput] = useState("");
    const textFieldRef = useRef<HTMLInputElement>(null);
    // Where a tap is about to start a text, on the board
    const textTapRef = useRef<{ x: number; y: number } | null>(null);
    // How much of the page a phone's keyboard covers
    const [keyboard, setKeyboard] = useState(0);

    useEffect(() => {
        if (!canvasRef.current) return;
        const g = new Game(canvasRef.current, roomId, socket);
        g.subscribe(setBoard);
        setGame(g);
        return () => g.destroy();
    }, [roomId, socket]);

    useEffect(() => {
        if (!localStorage.getItem(WELCOMED)) setDialog("welcome");
    }, []);

    useEffect(() => {
        if (!message) return;
        const timer = setTimeout(() => setMessage(null), 4000);
        return () => clearTimeout(timer);
    }, [message]);

    useEffect(() => {
        const viewport = window.visualViewport;
        if (!viewport) return;
        const measure = () => {
            const covered = window.innerHeight - viewport.height - viewport.offsetTop;
            setKeyboard(covered > 120 ? covered : 0);
        };
        viewport.addEventListener("resize", measure);
        viewport.addEventListener("scroll", measure);
        return () => {
            viewport.removeEventListener("resize", measure);
            viewport.removeEventListener("scroll", measure);
        };
    }, []);

    useEffect(() => {
        const askCount = () => {
            setIsConnected(true);
            socket.send(JSON.stringify({ type: "get_participant_count", roomId }));
        };
        const handleClose = () => setIsConnected(false);
        const handleMessage = (event: MessageEvent) => {
            try {
                const data = JSON.parse(event.data);
                if (data.type !== "participant_count_update" || data.roomId !== roomId) return;
                setParticipantCount(data.count);
                // Only a board that exists is counted with us on it
                if (data.count > 0) rememberBoard(roomId);
            } catch {
                // Not for us
            }
        };
        socket.addEventListener("open", askCount);
        socket.addEventListener("close", handleClose);
        socket.addEventListener("message", handleMessage);
        // Usually it is open already, and the count sent on joining may have come and gone
        if (socket.readyState === WebSocket.OPEN) askCount();
        return () => {
            socket.removeEventListener("open", askCount);
            socket.removeEventListener("close", handleClose);
            socket.removeEventListener("message", handleMessage);
        };
    }, [socket, roomId]);

    // The board says where a text is typed
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        // Taps and clicks go through the text field, except where it is wanted
        const placeTextField = (x: number, y: number) => {
            const field = textFieldRef.current;
            if (!field) return;
            field.style.left = `${x - 12}px`;
            field.style.top = `${y - 12}px`;
            field.style.pointerEvents = "auto";
        };
        const removeTextField = () => {
            textTapRef.current = null;
            if (textFieldRef.current) textFieldRef.current.style.pointerEvents = "none";
        };

        let tapTimeout: ReturnType<typeof setTimeout>;
        const handleTextTap = (event: Event) => {
            const { at, x, y } = (event as CustomEvent).detail;
            textTapRef.current = at;
            placeTextField(x, y);
            // The finger slid or stayed too long, so no tap follows
            clearTimeout(tapTimeout);
            tapTimeout = setTimeout(() => { if (textTapRef.current) removeTextField(); }, 700);
        };
        const handleTextEdit = (event: Event) => {
            const { text, x, y } = (event as CustomEvent).detail;
            setTextInput(text);
            setTyping(true);
            // Phones scroll to where the field is
            textTapRef.current = null;
            placeTextField(x, y);
            textFieldRef.current?.focus();
        };
        const handleTypingFinished = () => {
            setTextInput("");
            setTyping(false);
            removeTextField();
            textFieldRef.current?.blur();
        };

        canvas.addEventListener("textTap", handleTextTap);
        canvas.addEventListener("textEdit", handleTextEdit);
        canvas.addEventListener("typingFinished", handleTypingFinished);
        return () => {
            clearTimeout(tapTimeout);
            canvas.removeEventListener("textTap", handleTextTap);
            canvas.removeEventListener("textEdit", handleTextEdit);
            canvas.removeEventListener("typingFinished", handleTypingFinished);
        };
    }, []);

    // For what needs the whole board, which takes a moment to load
    const whenLoaded = useCallback(async () => {
        if (!game?.isLoading) return;
        notify("The board is still loading");
        await game.loaded;
        setMessage(null);
    }, [game, notify]);

    const saveFile = useCallback(async () => {
        await whenLoaded();
        if (!game || game.isEmpty) {
            notify("The board is empty");
            return;
        }
        saveAs(new Blob([game.saveFile()], { type: "application/json" }), `drawsync-board-${roomId}.drawsync`);
        notify("Board saved to a file");
    }, [game, notify, roomId, whenLoaded]);

    const openIfDrawn = useCallback(async (next: "export" | "clear") => {
        await whenLoaded();
        if (!game || game.isEmpty) notify("The board is empty");
        else setDialog(next);
    }, [game, notify, whenLoaded]);
    const exportImage = useCallback(() => openIfDrawn("export"), [openIfDrawn]);

    const openShapes = useCallback((text: string, replace: boolean) => {
        setFile(null);
        try {
            const { opened, skipped } = game!.openFile(text, replace);
            notify(`Opened ${opened} ${opened === 1 ? "shape" : "shapes"}${skipped ? `. ${skipped} could not be opened.` : ""}`);
        } catch (error) {
            notify(error instanceof Error ? error.message : "Couldn't open this file");
        }
    }, [game, notify]);

    const chooseFile = useCallback(async (chosen: File | undefined) => {
        if (!chosen || !game) return;
        if (chosen.size > MAX_FILE_BYTES) {
            notify("This file is too large. The most is 10 MB.");
            return;
        }
        const text = await chosen.text();
        await whenLoaded();
        if (game.isEmpty) openShapes(text, true);
        else setFile({ name: chosen.name, text });
    }, [game, notify, openShapes, whenLoaded]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (document.querySelector("dialog[open]")) return;
            const command = (e.ctrlKey || e.metaKey) && !e.altKey;
            const key = e.key.toLowerCase();
            const action = command && !e.shiftKey && key === "o" ? () => fileInputRef.current?.click()
                : command && !e.shiftKey && key === "s" ? saveFile
                : command && e.shiftKey && key === "e" ? exportImage
                : !command && e.key === "?" && !(e.target as HTMLElement).closest?.("input, textarea") ? () => setDialog("help")
                : null;
            if (!action) return;
            e.preventDefault();
            action();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [saveFile, exportImage]);

    const tool = board?.tool ?? "pencil";
    const selected = board?.selected ?? null;
    const showTextOptions = !!board && (tool === "text" || selected === "text");
    const hasStyle = !!board && (selected ? selected !== "text" : STYLED_TOOLS.includes(tool));
    // Over the keyboard there is only room for the text options
    const aboveKeyboard = typing && keyboard > 0;

    return (
        // As high as what is visible, and clear of a phone's own buttons, which can cover the bottom
        <div className="h-dvh overflow-hidden bg-paper pb-[env(safe-area-inset-bottom)]">
            {/* overflow-clip, because overflow-hidden can still be scrolled, by moving the focus */}
            <div
                className="relative h-full overflow-clip"
                onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
                onDrop={(e) => {
                    if (!e.dataTransfer.files.length) return;
                    e.preventDefault();
                    chooseFile(e.dataTransfer.files[0]);
                }}
            >
                <canvas
                    ref={canvasRef}
                    data-board
                    onPointerDown={() => setStyleOpen(false)}
                    className="absolute inset-0 h-full w-full touch-none select-none"
                />

                {/* Takes the typing for the Text tool. The board itself shows the text. */}
                <input
                    ref={textFieldRef}
                    data-board-text
                    type="text"
                    aria-label="Text on the board"
                    tabIndex={-1}
                    autoComplete="off"
                    enterKeyHint="done"
                    value={textInput}
                    onChange={(e) => {
                        setTextInput(e.target.value);
                        game?.typeText(e.target.value);
                    }}
                    onKeyDown={(e) => {
                        // Enter can also mean choosing a word from the keyboard's suggestions
                        if ((e.key === "Enter" && !e.nativeEvent.isComposing) || e.key === "Escape") game?.finishTyping();
                        // The board shows the cursor at the end of the text, so it stays there
                        if (["ArrowLeft", "ArrowUp", "Home"].includes(e.key)) e.preventDefault();
                    }}
                    onFocus={() => { if (textTapRef.current) game?.startText(textTapRef.current); }}
                    onClick={(e) => e.currentTarget.setSelectionRange(textInput.length, textInput.length)}
                    onBlur={() => game?.finishTyping()}
                    className="pointer-events-none absolute h-10 min-w-48 touch-none border-0 p-0 text-base opacity-0 [field-sizing:content]"
                />
                <input
                    ref={fileInputRef}
                    type="file"
                    aria-label="File to open"
                    tabIndex={-1}
                    accept=".drawsync,.excalidraw,.json,application/json"
                    className="hidden"
                    onChange={(e) => {
                        chooseFile(e.target.files?.[0]);
                        // So that the same file can be chosen again
                        e.target.value = "";
                    }}
                />

                {/* Above the drawing, below the toolbars */}
                <LiveCursors roomId={roomId} socket={socket} game={game} canvasRef={canvasRef} />

                <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex items-start justify-between">
                    <div className="flex flex-col items-start gap-2">
                        <div className={`pointer-events-auto flex items-center gap-1 p-1.5 ${floating}`}>
                            {board && (
                                <MainMenu
                                    page={board.page}
                                    onPage={(change) => game?.setPage(change)}
                                    theme={theme}
                                    onTheme={chooseTheme}
                                    onOpen={() => fileInputRef.current?.click()}
                                    onSave={saveFile}
                                    onExport={exportImage}
                                    onClear={() => openIfDrawn("clear")}
                                    onHelp={() => setDialog("help")}
                                />
                            )}
                            <div className="hidden items-center gap-2 pr-3 sm:flex">
                                <LogoMark size={24} />
                                <h1 className="font-display text-base font-bold">DrawSync</h1>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 rounded-lg bg-surface/80 px-2 py-1 text-xs text-muted">
                            <span className={`h-2 w-2 rounded-full ${isConnected ? "bg-green-500" : "bg-red-500"}`} />
                            <span>{isConnected ? "Connected" : "Disconnected"}</span>
                            <span>Room: {roomId}</span>
                        </div>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                        <div className={`pointer-events-auto flex items-center gap-1 p-1.5 ${floating}`}>
                            <div className="flex items-center gap-1.5 px-2.5 text-sm text-muted">
                                <Users size={16} />
                                <span title="People on this board">{participantCount}</span>
                            </div>
                            <ShareButton roomId={roomId} />
                        </div>
                        <DrawingIndicator roomId={roomId} socket={socket} />
                    </div>
                </div>

                {board && hasStyle && (
                    <div className={`absolute bottom-[11.75rem] left-1/2 z-10 -translate-x-1/2 sm:bottom-[8.75rem] lg:bottom-auto lg:left-auto lg:right-3 lg:top-20 lg:block lg:translate-x-0 ${styleOpen ? "" : "hidden"}`}>
                        <StylePanel board={board} onChange={(change) => game?.setStyle(change)} onKeepTool={(keep) => game?.setKeepTool(keep)} />
                    </div>
                )}

                <div
                    className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex flex-col items-center gap-2"
                    style={aboveKeyboard ? { bottom: keyboard + 8 } : undefined}
                >
                    {showTextOptions && <TextOptionsBar options={board.text} onChange={(change) => game?.setTextOptions(change)} />}
                    {board && !aboveKeyboard && (
                        <>
                            <div className="flex items-center gap-2">
                                <div className={`pointer-events-auto flex p-1 lg:absolute lg:bottom-0 lg:left-3 ${floating}`}>
                                    <IconButton icon={<Undo2 size={17} />} label="Undo" disabled={!board.canUndo} onClick={() => game?.undo()} />
                                    <IconButton icon={<Redo2 size={17} />} label="Redo" disabled={!board.canRedo} onClick={() => game?.redo()} />
                                </div>
                                {selected && !typing && (
                                    <div role="group" aria-label="Selected shapes" className={`pointer-events-auto flex items-center p-1 ${floating}`}>
                                        {board.selectedCount > 1 && (
                                            <span title="Shapes selected" className="min-w-8 px-1.5 text-center text-sm font-medium tabular-nums text-ink">{board.selectedCount}</span>
                                        )}
                                        <IconButton icon={<Copy size={17} />} label="Duplicate" onClick={() => game?.duplicateSelected()} />
                                        <IconButton icon={<BringToFront size={17} />} label="Bring to front" onClick={() => game?.reorderSelected("front")} />
                                        <IconButton icon={<SendToBack size={17} />} label="Send to back" onClick={() => game?.reorderSelected("back")} />
                                        <IconButton icon={<Trash2 size={17} />} label="Delete" onClick={() => game?.deleteSelected()} />
                                    </div>
                                )}
                                <div className={`pointer-events-auto items-center p-1 lg:absolute lg:bottom-0 lg:right-3 lg:flex ${selected ? "hidden" : "flex"} ${floating}`}>
                                    <IconButton icon={<Minus size={17} />} label="Zoom out" onClick={() => game?.zoomBy(1 / 1.2)} />
                                    <button onClick={() => game?.resetZoom()} title="Back to 100%" className="h-10 w-12 rounded-xl text-xs tabular-nums text-ink hover:bg-hover">
                                        {Math.round(board.zoom * 100)}%
                                    </button>
                                    <IconButton icon={<Plus size={17} />} label="Zoom in" onClick={() => game?.zoomBy(1.2)} />
                                    <IconButton icon={<Maximize size={16} />} label="Show everything" onClick={() => game?.zoomToFit()} />
                                </div>
                            </div>
                            <div role="group" aria-label="Tools" className={`pointer-events-auto grid grid-cols-6 gap-1 p-1.5 sm:flex ${floating}`}>
                                {TOOLS.map(({ tool: name, label, key, icon: Icon }) => (
                                    <IconButton key={name} icon={<Icon size={18} />} label={label} shortcut={key} activated={tool === name} onClick={() => game?.setTool(name)} />
                                ))}
                                <div className="lg:hidden">
                                    <IconButton icon={<Palette size={18} />} label="Colors and lines" disabled={!hasStyle} onClick={() => setStyleOpen(!styleOpen)} />
                                </div>
                            </div>
                        </>
                    )}
                </div>

                <div role="status" className="pointer-events-none absolute inset-x-0 top-24 z-30 flex justify-center px-4">
                    {message && <p className="rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-paper shadow-float">{message.text}</p>}
                </div>
            </div>

            {dialog === "welcome" && (
                <Dialog
                    title="Welcome to DrawSync"
                    onClose={() => {
                        localStorage.setItem(WELCOMED, "1");
                        setDialog(null);
                    }}
                >
                    <ul className="space-y-3 text-sm leading-relaxed text-muted">
                        <li><strong className="text-ink">Draw</strong> with the tools at the bottom. Everything is saved as you go.</li>
                        <li><strong className="text-ink">Zoom</strong> by pinching or scrolling, and move around with the hand.</li>
                        <li><strong className="text-ink">Share</strong> the link at the top right, and others draw along.</li>
                        <li><strong className="text-ink">The menu</strong> at the top left opens and saves files, and has the dark theme.</li>
                    </ul>
                    {/* Closes the dialog, as the only button of its form */}
                    <form method="dialog" className="mt-6"><button className={`${primaryButton} w-full`}>Get Started</button></form>
                </Dialog>
            )}
            {dialog === "help" && <HelpDialog onClose={() => setDialog(null)} />}
            {dialog === "export" && game && <ExportDialog game={game} roomId={roomId} dark={dark} onClose={() => setDialog(null)} notify={notify} />}
            {dialog === "clear" && (
                <Dialog title="Clear the board?" onClose={() => setDialog(null)}>
                    <p className="text-sm text-muted">This removes everything for everyone on this board. You can bring it back with Undo until you leave.</p>
                    <div className="mt-6 grid grid-cols-2 gap-2">
                        <button className={plainButton} onClick={() => setDialog(null)}>Keep it</button>
                        <button
                            className={`${primaryButton} !bg-[#c82337]`}
                            onClick={() => {
                                game?.clearBoard();
                                setDialog(null);
                            }}
                        >
                            Clear it
                        </button>
                    </div>
                </Dialog>
            )}
            {file && (
                <Dialog title="Open file" onClose={() => setFile(null)}>
                    <p className="break-words text-sm text-muted">There is a drawing on this board already. Where should {file.name} go?</p>
                    <div className="mt-6 grid gap-2">
                        <button className={primaryButton} onClick={() => openShapes(file.text, false)}>Add it to this board</button>
                        <button className={plainButton} onClick={() => openShapes(file.text, true)}>Replace what is there</button>
                    </div>
                </Dialog>
            )}
        </div>
    );
}
