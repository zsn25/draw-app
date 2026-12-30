import { getExistingShapes } from "./http";
import {
  DEFAULT_PAGE, DEFAULT_STYLE, PAGE_ID, boundsOf, boundsOfAll, copy, darken, drawShape, handlesOf, isOn, moved, newId, readFile,
  resized, textSize, toFile, toPage, toSvg,
  type Box, type LineShape, type Page, type Point, type RectShape, type Shape, type ShapeStyle, type StrokePattern, type TextShape,
} from "./shapes";
import { DEFAULT_TEXT_OPTIONS, type TextOptions } from "./textOptions";

export type Tool =
  | "select" | "hand" | "pencil" | "rect" | "diamond" | "circle" | "arrow" | "line" | "text" | "erase" | "colorpicker";

/** The keys that choose a tool, as in Excalidraw. */
export const TOOL_KEYS: Record<string, Tool> = {
  v: "select", "1": "select", h: "hand", r: "rect", "2": "rect", d: "diamond", "3": "diamond", o: "circle", "4": "circle",
  a: "arrow", "5": "arrow", l: "line", "6": "line", p: "pencil", "7": "pencil", t: "text", "8": "text", e: "erase", "0": "erase", i: "colorpicker",
};

const DRAWING_TOOLS: Tool[] = ["rect", "diamond", "circle", "arrow", "line"];

/** What can be chosen for shapes in the style panel. */
export interface StyleOptions {
  strokeColor: string;
  fillColor: string;
  strokeWidth: number;
  pattern: StrokePattern;
  opacity: number;
  rounded: boolean;
}

/** What the page around the board shows. */
export interface BoardState {
  tool: Tool;
  keepTool: boolean;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
  // The kind of shape that is selected
  selected: Shape["type"] | null;
  style: StyleOptions;
  text: TextOptions;
  page: Page;
}

export interface PictureOptions {
  background: boolean;
  dark: boolean;
  scale: number;
}

// One shape before and after something this person did. Null: it wasn't there.
type Change = { id: string; from: Shape | null; to: Shape | null };

type ChangeType = "draw" | "edit_shape" | "erase";

// What the mouse button or a finger is doing at the moment
type Action =
  | { kind: "pan"; x: number; y: number }
  | { kind: "draw"; start: Point; end: Point }
  | { kind: "path"; points: Point[] }
  | { kind: "move"; from: Shape; start: Point }
  | { kind: "resize"; from: Shape; start: Point; handle: string }
  | { kind: "erase"; start: Point; started: boolean; erased: Change[] }
  | { kind: "pick"; start: Point };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const MIN_SCALE = 0.1;
const MAX_SCALE = 5;

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  public existingShapes: Shape[] = [];
  private page: Page = DEFAULT_PAGE;
  // What this person did, newest last. Each step is everything one action changed.
  private undoSteps: Change[][] = [];
  private redoSteps: Change[][] = [];
  // The latest small change, such as a color, so that quick ones in a row become one step
  private lastQuickStep: { step: Change[]; at: number } | null = null;
  // The text being typed, and what it was before. It becomes one step when it is finished.
  private typing: { id: string; from: Shape | null } | null = null;
  // Changes of our own that the server hasn't sent back yet, by shape
  private sentChanges = new Map<string, { type: ChangeType; json: string; at: number }[]>();
  private roomId: string;
  private socket: WebSocket;

  private tool: Tool = "pencil";
  // Whether a tool stays chosen after drawing with it
  private keepTool = false;
  private selectedShape: Shape | null = null;
  private clipboard: Shape | null = null;
  private action: Action | null = null;
  private spaceDown = false;
  // Two fingers zooming and moving the board: their middle, and how far apart they are
  private pinch: { x: number; y: number; distance: number } | null = null;

  // World (x, y) is at (x * scale + offsetX, y * scale + offsetY) on the canvas
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  // The canvas's size on the page, and how many of its pixels there are to one of those
  private width = 0;
  private height = 0;
  private density = 1;
  private frame: number | null = null;
  private resizeObserver = new ResizeObserver(() => this.fitCanvas());

  // What the next shape and the next text look like
  private currentStyle: ShapeStyle = copy(DEFAULT_STYLE);
  private rounded = false;
  private textOptions: Omit<TextOptions, "color"> = DEFAULT_TEXT_OPTIONS;

  private cursorBlink = false;
  private cursorBlinkInterval: ReturnType<typeof setInterval> | null = null;

  private onState: ((state: BoardState) => void) | null = null;
  private shownState = "";

  constructor(canvas: HTMLCanvasElement, roomId: string, socket: WebSocket) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.roomId = roomId;
    this.socket = socket;

    // Size the canvas and centre the view before anything is drawn or any input is
    // converted to world coordinates
    this.fitCanvas();
    this.resizeObserver.observe(canvas);

    this.init();
    this.socket.onmessage = this.onMessage;
    canvas.addEventListener("mousedown", this.onMouseDown);
    canvas.addEventListener("dblclick", this.onDoubleClick);
    canvas.addEventListener("mousemove", this.onHover);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
    canvas.addEventListener("contextmenu", this.onContextMenu);
    // On the window, so that dragging goes on outside the board and always ends
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    canvas.addEventListener("touchstart", this.onTouchStart, { passive: false });
    canvas.addEventListener("touchmove", this.onTouchMove, { passive: false });
    canvas.addEventListener("touchend", this.onTouchEnd, { passive: false });
    canvas.addEventListener("touchcancel", this.onTouchCancel);
    document.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("keyup", this.onKeyUp);
  }

  destroy() {
    this.resizeObserver.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
    this.stopCursorBlink();
    this.onState = null;
    const { canvas } = this;
    canvas.removeEventListener("mousedown", this.onMouseDown);
    canvas.removeEventListener("dblclick", this.onDoubleClick);
    canvas.removeEventListener("mousemove", this.onHover);
    canvas.removeEventListener("wheel", this.onWheel);
    canvas.removeEventListener("contextmenu", this.onContextMenu);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    canvas.removeEventListener("touchstart", this.onTouchStart);
    canvas.removeEventListener("touchmove", this.onTouchMove);
    canvas.removeEventListener("touchend", this.onTouchEnd);
    canvas.removeEventListener("touchcancel", this.onTouchCancel);
    document.removeEventListener("keydown", this.onKeyDown);
    document.removeEventListener("keyup", this.onKeyUp);
  }

  private async init() {
    const saved: (Shape | Page)[] = await getExistingShapes(this.roomId);
    const page = saved.find((shape) => shape.id === PAGE_ID);
    if (page) this.page = toPage(page);
    this.existingShapes = saved.filter((shape): shape is Shape => shape.id !== PAGE_ID);
    this.clearCanvas();
  }

  // ---- Telling the page around the board what to show

  public subscribe(listener: (state: BoardState) => void) {
    this.onState = listener;
    this.shownState = "";
    this.announce();
  }

  private announce() {
    if (!this.onState) return;
    const shape = this.selectedShape;
    const style = shape?.style ?? this.currentStyle;
    const text = shape?.type === "text" ? shape : null;
    const state: BoardState = {
      tool: this.tool,
      keepTool: this.keepTool,
      zoom: this.scale,
      canUndo: this.undoSteps.length > 0,
      canRedo: this.redoSteps.length > 0,
      selected: shape?.type ?? null,
      style: {
        strokeColor: style.strokeColor,
        fillColor: style.fillColor,
        strokeWidth: style.strokeWidth,
        pattern: style.strokeStyle.type,
        opacity: style.opacity,
        rounded: shape?.type === "rect" ? !!shape.rounded : this.rounded,
      },
      text: {
        font: (text ? text.font : this.textOptions.font) ?? "sans",
        size: text ? text.fontSize : this.textOptions.size,
        bold: !!(text ?? this.textOptions).bold,
        color: (text ? text.style?.textColor || text.color : this.currentStyle.textColor) || DEFAULT_TEXT_OPTIONS.color,
      },
      page: this.page,
    };
    const json = JSON.stringify(state);
    if (json === this.shownState) return;
    this.shownState = json;
    this.onState(state);
  }

  // ---- Changing shapes, here and for everyone else

  private shapeNow(id: string): Shape | null {
    return this.existingShapes.find((shape) => shape.id === id) ?? null;
  }

  /** Make a shape look like this, or remove it (null). */
  private setShape(id: string, shape: Shape | null) {
    if (!shape) {
      this.existingShapes = this.existingShapes.filter((s) => s.id !== id);
      if (this.selectedShape?.id === id) this.selectedShape = null;
      this.sendChange("erase", id, null);
    } else if (this.shapeNow(id)) {
      this.replaceShape(shape);
      this.sendEdit(shape, false);
    } else {
      this.existingShapes.push(shape);
      this.sendChange("draw", id, shape);
    }
    this.requestRedraw();
  }

  private replaceShape(shape: Shape) {
    this.existingShapes = this.existingShapes.map((s) => (s.id === shape.id ? shape : s));
    if (this.selectedShape?.id === shape.id) this.selectedShape = shape;
  }

  private addShape(shape: Shape) {
    this.setShape(shape.id, shape);
    this.record([{ id: shape.id, from: null, to: shape }]);
  }

  private removeShape(id: string) {
    this.finishTyping();
    const from = this.shapeNow(id);
    if (!from) return;
    this.setShape(id, null);
    this.record([{ id, from, to: null }]);
  }

  // Share a change to a shape that is on the board already.
  public sendEdit(shape: Shape | Page, isDragging: boolean) {
    this.sendChange("edit_shape", shape.id, shape, { isDragging });
  }

  private sendChange(type: ChangeType, id: string, shape: Shape | Page | null, extra: object = {}) {
    const sent = this.sentChanges.get(id) ?? [];
    sent.push({ type, json: JSON.stringify(shape), at: Date.now() });
    this.sentChanges.set(id, sent);
    this.socket.send(JSON.stringify({ type, ...(shape ? { shape } : { shapeId: id }), roomId: this.roomId, ...extra }));
  }

  // The server sends every change to everyone, including back to whoever made it. While changes
  // of our own to a shape are on their way, anything that arrives first is about to be replaced
  // by them, except that an edit doesn't bring back a shape someone else has erased.
  private isOutdated(type: ChangeType, id: string, shape: unknown): boolean {
    const json = JSON.stringify(shape);
    // A change that never came back must not hold up the others' for good
    const sent = (this.sentChanges.get(id) ?? []).filter(({ at }) => Date.now() - at < 10_000);
    const own = sent.findIndex((change) => change.type === type && change.json === json);
    if (own !== -1) sent.splice(own, 1);
    if (sent.length) this.sentChanges.set(id, sent);
    else this.sentChanges.delete(id);
    if (own !== -1 || type === "edit_shape") return sent.length > 0;
    return sent.some((change) => change.type === (type === "erase" ? "draw" : "erase"));
  }

  private onMessage = (event: MessageEvent) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message.type === "edit_shape" || message.type === "draw") {
      const { shape } = message;
      if (!shape?.type || !shape.id || this.isOutdated(message.type, shape.id, shape)) return;
      if (shape.id === PAGE_ID) this.page = toPage(shape);
      else if (message.type === "edit_shape") {
        if (same(this.shapeNow(shape.id), shape)) return;
        this.replaceShape(shape);
      } else {
        if (this.shapeNow(shape.id)) return;
        this.existingShapes.push(shape);
      }
      this.requestRedraw();
    } else if (message.type === "erase" && typeof message.shapeId === "string") {
      if (this.isOutdated("erase", message.shapeId, null)) return;
      this.existingShapes = this.existingShapes.filter((s) => s.id !== message.shapeId);
      if (this.selectedShape?.id === message.shapeId) this.selectedShape = null;
      this.requestRedraw();
    }
  };

  // ---- Undo and redo

  private record(changes: Change[]) {
    const step = changes.filter(({ from, to }) => !same(from, to));
    if (!step.length) return;
    this.undoSteps.push(copy(step));
    if (this.undoSteps.length > 100) this.undoSteps.shift();
    this.redoSteps = [];
    this.announce();
  }

  // Record a small change to one shape, together with the ones just before it.
  private recordQuick(from: Shape, to: Shape) {
    const latest = this.undoSteps[this.undoSteps.length - 1];
    const last = this.lastQuickStep;
    if (last && last.step === latest && last.step[0]!.id === to.id && Date.now() - last.at < 700) {
      last.step[0]!.to = copy(to);
    } else {
      this.record([{ id: to.id, from, to }]);
    }
    const step = this.undoSteps[this.undoSteps.length - 1];
    this.lastQuickStep = step ? { step, at: Date.now() } : null;
  }

  public undo() {
    this.stopAction();
    this.replay(this.undoSteps, this.redoSteps, "to", "from");
  }

  public redo() {
    this.stopAction();
    this.replay(this.redoSteps, this.undoSteps, "from", "to");
  }

  // Take the newest step and put its shapes back. A shape that isn't how this person left it was
  // changed by someone else since, so it is left alone, and so is a step with only such shapes.
  private replay(steps: Change[][], opposite: Change[][], left: "from" | "to", wanted: "from" | "to") {
    let step: Change[] | undefined;
    while ((step = steps.pop())) {
      const possible = step.filter((change) => same(this.shapeNow(change.id), change[left]));
      possible.forEach((change) => this.setShape(change.id, copy(change[wanted])));
      if (possible.length) {
        opposite.push(possible);
        break;
      }
    }
    // Right away, and not with the next frame
    this.clearCanvas();
  }

  // ---- Tools and styles

  public setTool(tool: Tool) {
    if (tool === this.tool) return;
    this.stopAction();
    this.tool = tool;
    this.selectedShape = null;
    this.updateCursor();
    this.clearCanvas();
  }

  public setKeepTool(keep: boolean) {
    this.keepTool = keep;
    this.announce();
  }

  // Change how the selected shape looks, if there is one, and the next ones.
  public setStyle(change: Partial<StyleOptions>) {
    const apply = (style: ShapeStyle) => {
      if (change.strokeColor) style.strokeColor = change.strokeColor;
      if (change.fillColor) style.fillColor = change.fillColor;
      if (change.opacity !== undefined) style.opacity = change.opacity;
      if (change.strokeWidth) style.strokeWidth = style.strokeStyle.width = change.strokeWidth;
      if (change.pattern) style.strokeStyle.type = change.pattern;
    };
    apply(this.currentStyle);
    if (change.rounded !== undefined) this.rounded = change.rounded;
    this.changeSelected((to) => {
      to.style ??= copy(DEFAULT_STYLE);
      apply(to.style);
      if (to.type === "rect" && !to.form && change.rounded !== undefined) to.rounded = change.rounded;
    });
    this.clearCanvas();
  }

  public setTextOptions({ color, ...rest }: Partial<TextOptions>) {
    this.textOptions = { ...this.textOptions, ...rest };
    if (color) this.currentStyle.textColor = color;
    this.changeSelected((to) => {
      if (to.type !== "text") return;
      if (rest.font) to.font = rest.font;
      if (rest.size) to.fontSize = rest.size;
      if (rest.bold !== undefined) to.bold = rest.bold;
      if (color) {
        to.color = color;
        if (to.style) to.style.textColor = color;
      }
    });
    this.clearCanvas();
  }

  private changeSelected(change: (shape: Shape) => void) {
    const from = this.selectedShape;
    if (!from) return;
    const to = copy(from);
    change(to);
    if (same(from, to)) return;
    this.setShape(to.id, to);
    // While typing it is part of the step that typing becomes
    if (this.typing?.id !== to.id) this.recordQuick(from, to);
  }

  /** The board's background, for everyone. */
  public setPage(change: Partial<Pick<Page, "background" | "pattern">>) {
    this.page = { ...this.page, ...change };
    this.sendEdit(this.page, false);
    this.clearCanvas();
  }

  // Take over the looks of the shape at this place.
  private pickStyle(at: Point) {
    const style = this.shapeAt(at)?.style;
    if (!style) return;
    const { fillColor, strokeColor, textColor } = style;
    Object.assign(this.currentStyle, { fillColor, strokeColor, textColor });
    this.announce();
  }

  // ---- What can be done with the selected shape

  public deleteSelected() {
    if (this.selectedShape) this.removeShape(this.selectedShape.id);
    this.clearCanvas();
  }

  public duplicateSelected() {
    if (this.selectedShape) this.addCopy(moved(this.selectedShape, 20, 20));
  }

  private addCopy(shape: Shape) {
    this.finishTyping();
    const added = { ...copy(shape), id: newId() };
    this.addShape(added);
    this.tool = "select";
    this.selectedShape = added;
    this.updateCursor();
    this.clearCanvas();
  }

  /** Put the selected shape in front of all others, or behind them. */
  public reorderSelected(where: "front" | "back") {
    const zs = this.existingShapes.filter((s) => s.id !== this.selectedShape?.id).map((s) => s.z ?? 0);
    if (!zs.length) return;
    this.changeSelected((to) => {
      to.z = where === "front" ? Math.max(...zs) + 1 : Math.min(...zs) - 1;
    });
  }

  private paste() {
    const shape = this.clipboard;
    const area = shape && boundsOf(shape);
    if (!area) return;
    const middle = this.screenToWorld(this.width / 2, this.height / 2);
    this.addCopy(moved(shape, middle.x - (area.left + area.right) / 2, middle.y - (area.top + area.bottom) / 2));
  }

  // ---- The whole board

  public get isEmpty() {
    return !boundsOfAll(this.existingShapes);
  }

  /** Remove everything, as one step that Undo brings back. */
  public clearBoard() {
    this.stopAction();
    const changes = this.existingShapes.map((from) => ({ id: from.id, from, to: null }));
    changes.forEach(({ id }) => this.sendChange("erase", id, null));
    this.existingShapes = [];
    this.selectedShape = null;
    this.record(changes);
    this.clearCanvas();
  }

  public saveFile(): string {
    this.finishTyping();
    return toFile(this.ordered(), this.page);
  }

  /** Put what is in a file on the board. Throws an Error with a message for the user. */
  public openFile(text: string, replace: boolean): { opened: number; skipped: number } {
    const { shapes, page, skipped } = readFile(text);
    this.stopAction();
    const removed = replace ? this.existingShapes : [];
    if (!replace) {
      // In front of what is there, and in their own order
      const top = Math.max(0, ...this.existingShapes.map((s) => s.z ?? 0));
      const lowest = Math.min(0, ...shapes.map((s) => s.z ?? 0));
      if (top !== lowest) shapes.forEach((shape) => (shape.z = (shape.z ?? 0) - lowest + top));
    }
    removed.forEach(({ id }) => this.sendChange("erase", id, null));
    shapes.forEach((shape) => this.sendChange("draw", shape.id, shape));
    this.existingShapes = [...(replace ? [] : this.existingShapes), ...shapes];
    this.selectedShape = null;
    this.record([
      ...removed.map((from) => ({ id: from.id, from, to: null })),
      ...shapes.map((to) => ({ id: to.id, from: null, to })),
    ]);
    if (replace && page && !same(page, this.page)) this.setPage(page);
    this.zoomToFit();
    return { opened: shapes.length, skipped };
  }

  // The whole drawing with a small margin, wherever the board is scrolled or zoomed to.
  private pictureArea(): Box | null {
    const area = boundsOfAll(this.existingShapes);
    const margin = 20;
    return area && { left: area.left - margin, top: area.top - margin, right: area.right + margin, bottom: area.bottom + margin };
  }

  /** A PNG without the pattern or anything that marks a selection. Null if the board is empty. */
  public async toPng({ background, dark, scale }: PictureOptions): Promise<Blob | null> {
    const area = this.pictureArea();
    if (!area) return null;
    const width = area.right - area.left, height = area.bottom - area.top;
    // Unless that is more than browsers can handle (Safari on phones stops at 4096 x 4096 pixels in all)
    const density = Math.min(scale, 8192 / Math.max(width, height), Math.sqrt((4096 * 4096) / (width * height)));
    const picture = document.createElement("canvas");
    picture.width = Math.max(1, Math.floor(width * density));
    picture.height = Math.max(1, Math.floor(height * density));
    const ctx = picture.getContext("2d");
    if (!ctx) throw new Error("Could not create the picture");
    if (background) {
      ctx.fillStyle = this.page.background;
      ctx.fillRect(0, 0, picture.width, picture.height);
    }
    const view = { scale: 1, offsetX: -area.left, offsetY: -area.top };
    this.ordered().forEach((shape) => drawShape(ctx, shape, view, density));
    if (dark) {
      const image = ctx.getImageData(0, 0, picture.width, picture.height);
      darken(image.data);
      ctx.putImageData(image, 0, 0);
    }
    return new Promise((resolve, reject) => {
      picture.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not save the picture"))), "image/png");
    });
  }

  public toSvg({ background, dark }: PictureOptions): Blob | null {
    const area = this.pictureArea();
    if (!area) return null;
    return new Blob([toSvg(this.ordered().filter(boundsOf), area, background ? this.page.background : null, dark)], { type: "image/svg+xml" });
  }

  // ---- Where the board is

  // Give the canvas as many pixels as the screen has there. Any other number is stretched to
  // fit, which is blurry. When its size changes, the middle of the view stays in the middle.
  private fitCanvas() {
    const { clientWidth, clientHeight } = this.canvas;
    if (!clientWidth || !clientHeight) return;
    const density = Math.min(3, window.devicePixelRatio || 1);
    if (clientWidth === this.width && clientHeight === this.height && density === this.density) return;
    // World (0, 0) starts at the centre
    this.offsetX += (clientWidth - this.width) / 2;
    this.offsetY += (clientHeight - this.height) / 2;
    this.width = clientWidth;
    this.height = clientHeight;
    this.density = density;
    this.canvas.width = Math.round(clientWidth * density);
    this.canvas.height = Math.round(clientHeight * density);
    this.clearCanvas();
  }

  public screenToWorld(screenX: number, screenY: number): Point {
    this.fitCanvas();
    return { x: (screenX - this.offsetX) / this.scale, y: (screenY - this.offsetY) / this.scale };
  }

  public worldToScreen(worldX: number, worldY: number): Point {
    return { x: worldX * this.scale + this.offsetX, y: worldY * this.scale + this.offsetY };
  }

  private pan(deltaX: number, deltaY: number) {
    this.offsetX += deltaX;
    this.offsetY += deltaY;
    this.clearCanvas();
  }

  // Zoom, keeping the given point of the screen where it is.
  private zoom(factor: number, x: number, y: number) {
    const scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.scale * factor));
    const ratio = scale / this.scale;
    this.scale = scale;
    this.offsetX = x - (x - this.offsetX) * ratio;
    this.offsetY = y - (y - this.offsetY) * ratio;
    this.clearCanvas();
  }

  public zoomBy(factor: number) {
    this.zoom(factor, this.width / 2, this.height / 2);
  }

  public resetZoom() {
    this.zoomBy(1 / this.scale);
  }

  /** Show everything on the board, or its middle if there is nothing. */
  public zoomToFit() {
    const area = boundsOfAll(this.existingShapes) ?? { left: 0, top: 0, right: 0, bottom: 0 };
    // Room for the toolbars
    const width = Math.max(100, this.width - 80), height = Math.max(100, this.height - 260);
    this.scale = Math.max(MIN_SCALE, Math.min(1, width / (area.right - area.left || 1), height / (area.bottom - area.top || 1)));
    this.offsetX = this.width / 2 - ((area.left + area.right) / 2) * this.scale;
    this.offsetY = this.height / 2 - 40 - ((area.top + area.bottom) / 2) * this.scale;
    this.clearCanvas();
  }

  // ---- Drawing

  private ordered(): Shape[] {
    if (!this.existingShapes.some((shape) => shape.z)) return this.existingShapes;
    return [...this.existingShapes].sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
  }

  private requestRedraw() {
    this.frame ??= requestAnimationFrame(() => this.clearCanvas());
  }

  public clearCanvas() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = null;
    const { ctx } = this;
    ctx.setTransform(this.density, 0, 0, this.density, 0, 0);
    ctx.fillStyle = this.page.background;
    ctx.fillRect(0, 0, this.width, this.height);
    this.drawPattern();

    const view = { scale: this.scale, offsetX: this.offsetX, offsetY: this.offsetY };
    const shapes = this.ordered();
    const action = this.action;
    const drawing = action?.kind === "draw" ? this.drawnShape(action.start, action.end)
      : action?.kind === "path" && action.points.length > 1 ? this.drawnPath(action.points)
      : null;
    for (const shape of drawing ? [...shapes, drawing] : shapes) {
      // One that can't be drawn must not take the others with it
      try {
        drawShape(ctx, shape, view, this.density);
      } catch (error) {
        console.error("Could not draw a shape:", error);
      }
    }
    this.drawSelection();
    this.announce();
  }

  private drawPattern() {
    const { ctx, width, height } = this;
    const { pattern } = this.page;
    if (pattern === "none") return;
    // Zoomed out, only every few lines, or they would run together
    let size = 50 * this.scale;
    while (size < 20) size *= 5;
    // The first line at or just before the edge, in step with the drawing
    const startX = this.offsetX - Math.ceil(this.offsetX / size) * size;
    const startY = this.offsetY - Math.ceil(this.offsetY / size) * size;
    ctx.beginPath();
    if (pattern === "dots") {
      for (let x = startX; x <= width + size; x += size / 2) {
        for (let y = startY; y <= height + size; y += size / 2) ctx.rect(x - 1, y - 1, 2, 2);
      }
      ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
      ctx.fill();
      return;
    }
    if (pattern === "grid") {
      for (let x = startX; x <= width + size; x += size) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
      }
    }
    for (let y = startY; y <= height + size; y += pattern === "lines" ? size / 2 : size) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.strokeStyle = pattern === "lines" ? "rgba(25, 80, 180, 0.12)" : "rgba(0, 0, 0, 0.05)";
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.stroke();
  }

  // A dotted, see-through outline around the selected shape. Its corners and sides resize it.
  private drawSelection() {
    const shape = this.selectedShape;
    if (!shape) return;
    const { ctx } = this;
    ctx.save();
    if (shape.type === "text" && this.typing?.id === shape.id && this.cursorBlink) {
      const { width, height } = textSize(shape);
      const { x, y } = this.worldToScreen(shape.x + width, shape.y);
      ctx.strokeStyle = shape.style?.textColor || shape.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + 1, y);
      ctx.lineTo(x + 1, y + height * this.scale);
      ctx.stroke();
    }
    const area = boundsOf(shape);
    if (area) {
      const from = this.worldToScreen(area.left, area.top), to = this.worldToScreen(area.right, area.bottom);
      const gap = 5;
      ctx.strokeStyle = "#64748B";
      ctx.lineWidth = 2;
      ctx.setLineDash([2, 4]);
      ctx.strokeRect(
        Math.round(from.x) - gap, Math.round(from.y) - gap,
        Math.round(to.x - from.x) + 2 * gap, Math.round(to.y - from.y) + 2 * gap,
      );
    }
    ctx.restore();
  }

  // ---- What is under the pointer

  private shapeAt({ x, y }: Point): Shape | null {
    const shapes = this.ordered();
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (isOn(shapes[i]!, x, y, 8 / this.scale)) return shapes[i]!;
    }
    return null;
  }

  private handleAt(x: number, y: number): string | null {
    const shape = this.selectedShape;
    if (!shape) return null;
    const area = boundsOf(shape);
    // On the outline, which is a little outside the shape. On a small one, all of it is needed to move it.
    const gap = area && Math.min(area.right - area.left, area.bottom - area.top) * this.scale < 40 ? 10 : 3;
    const middle = area && this.worldToScreen((area.left + area.right) / 2, (area.top + area.bottom) / 2);
    const found = handlesOf(shape).find((handle) => {
      const at = this.worldToScreen(handle.x, handle.y);
      if (middle && shape.type !== "line") {
        at.x += handle.handle === "n" || handle.handle === "s" ? 0 : Math.sign(at.x - middle.x) * gap;
        at.y += handle.handle === "w" || handle.handle === "e" ? 0 : Math.sign(at.y - middle.y) * gap;
      }
      return Math.abs(x - at.x) <= 11 && Math.abs(y - at.y) <= 11;
    });
    return found?.handle ?? null;
  }

  private updateCursor(x?: number, y?: number) {
    let cursor = "crosshair";
    if (this.action?.kind === "pan") cursor = "grabbing";
    else if (this.tool === "hand" || this.spaceDown) cursor = "grab";
    else if (this.tool === "text") cursor = "text";
    else if (this.tool === "select") {
      cursor = "default";
      if (x !== undefined && y !== undefined) {
        const handle = this.handleAt(x, y);
        if (handle) {
          cursor = ({ n: "ns", s: "ns", e: "ew", w: "ew", nw: "nwse", se: "nwse", ne: "nesw", sw: "nesw" } as Record<string, string>)[handle] ?? "";
          cursor = cursor ? `${cursor}-resize` : "move";
        } else if (this.shapeAt(this.screenToWorld(x, y))) cursor = "move";
      }
    }
    this.canvas.style.cursor = cursor;
  }

  // ---- Mouse and touch. Both go through begin, move and end.

  private placeOf({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  private begin({ x, y }: Point, touch: boolean, pan = false) {
    this.finishTyping();
    const start = this.screenToWorld(x, y);
    const { tool } = this;
    if (pan || this.spaceDown || tool === "hand") {
      this.action = { kind: "pan", x, y };
    } else if (tool === "pencil") {
      this.selectedShape = null;
      this.action = { kind: "path", points: [start] };
    } else if (tool === "erase") {
      // A finger erases once it moves or is lifted, as a second one may still follow
      this.action = { kind: "erase", start, started: !touch, erased: [] };
      if (!touch) this.eraseAt(start);
    } else if (tool === "colorpicker") {
      this.action = { kind: "pick", start };
    } else if (tool === "select") {
      const handle = this.handleAt(x, y);
      const shape = handle ? this.selectedShape : this.shapeAt(start);
      this.selectedShape = shape;
      if (shape && handle) this.action = { kind: "resize", from: copy(shape), start, handle };
      else if (shape) this.action = { kind: "move", from: copy(shape), start };
      else this.action = { kind: "pan", x, y };
    } else if (DRAWING_TOOLS.includes(tool)) {
      this.selectedShape = null;
      this.action = { kind: "draw", start, end: start };
    }
    this.updateCursor(x, y);
    this.clearCanvas();
  }

  private move({ x, y }: Point, shift = false) {
    const { action } = this;
    if (!action) return;
    const at = this.screenToWorld(x, y);
    switch (action.kind) {
      case "pan": {
        const { x: fromX, y: fromY } = action;
        Object.assign(action, { x, y });
        this.pan(x - fromX, y - fromY);
        return;
      }
      case "path": {
        const last = action.points[action.points.length - 1]!;
        if (Math.hypot(at.x - last.x, at.y - last.y) * this.scale >= 1.5) action.points.push(at);
        break;
      }
      case "draw":
        action.end = shift ? this.straighten(action.start, at) : at;
        break;
      case "erase":
        if (!action.started && Math.hypot(at.x - action.start.x, at.y - action.start.y) * this.scale < 12) return;
        action.started = true;
        this.eraseAt(at);
        break;
      case "move":
      case "resize": {
        const dx = at.x - action.start.x, dy = at.y - action.start.y;
        const shape = action.kind === "move" ? moved(action.from, dx, dy) : resized(action.from, action.handle, dx, dy);
        // Someone else may have erased it meanwhile
        if (!this.shapeNow(shape.id)) return;
        this.replaceShape(shape);
        this.sendEdit(shape, true);
        break;
      }
    }
    this.clearCanvas();
  }

  private end() {
    const { action } = this;
    this.action = null;
    if (!action) return;
    switch (action.kind) {
      case "path":
        if (action.points.length > 1) this.addShape(this.drawnPath(action.points));
        break;
      case "draw": {
        const { start, end } = action;
        // A tap or click, which takes hold of what is there
        if (Math.hypot(end.x - start.x, end.y - start.y) * this.scale < 5) {
          this.selectedShape = this.shapeAt(start);
          break;
        }
        const shape = this.drawnShape(start, end);
        this.addShape(shape);
        if (!this.keepTool) {
          this.tool = "select";
          this.selectedShape = shape;
        }
        break;
      }
      case "erase":
        if (!action.started) this.eraseAt(action.start, action);
        this.record(action.erased);
        break;
      case "pick":
        this.pickStyle(action.start);
        break;
      case "move":
      case "resize": {
        const shape = this.shapeNow(action.from.id);
        if (!shape || same(shape, action.from)) break;
        this.sendEdit(shape, false);
        this.record([{ id: shape.id, from: action.from, to: shape }]);
      }
    }
    this.updateCursor();
    this.clearCanvas();
  }

  // Forget what one finger began, because a second one shows it was meant to zoom.
  private cancel() {
    const { action } = this;
    this.action = null;
    if (action?.kind === "move" || action?.kind === "resize") {
      const { from } = action;
      if (this.shapeNow(from.id) && !same(from, this.shapeNow(from.id))) this.setShape(from.id, from);
    } else if (action?.kind === "erase") {
      action.erased.forEach(({ id, from }) => this.setShape(id, from));
    }
    this.clearCanvas();
  }

  // Finish what is still going on, before something else changes the board.
  private stopAction() {
    this.finishTyping();
    if (this.action?.kind === "draw" || this.action?.kind === "path") this.action = null;
    else this.end();
  }

  private eraseAt(at: Point, action = this.action) {
    const shape = this.shapeAt(at);
    if (!shape || action?.kind !== "erase") return;
    action.erased.push({ id: shape.id, from: shape, to: null });
    this.setShape(shape.id, null);
  }

  // With Shift: squares and round circles, and lines at tidy angles.
  private straighten(start: Point, end: Point): Point {
    const dx = end.x - start.x, dy = end.y - start.y;
    if (this.tool === "line" || this.tool === "arrow") {
      const step = Math.PI / 12, angle = Math.round(Math.atan2(dy, dx) / step) * step, length = Math.hypot(dx, dy);
      return { x: start.x + Math.cos(angle) * length, y: start.y + Math.sin(angle) * length };
    }
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: start.x + Math.sign(dx || 1) * size, y: start.y + Math.sign(dy || 1) * size };
  }

  private drawnShape(start: Point, end: Point): RectShape | LineShape {
    const base = { id: newId(), style: copy(this.currentStyle) };
    if (this.tool === "line" || this.tool === "arrow") {
      return { ...base, type: "line", startX: start.x, startY: start.y, endX: end.x, endY: end.y, ...(this.tool === "arrow" && { arrow: true }) };
    }
    return {
      ...base,
      type: "rect",
      x: Math.min(start.x, end.x),
      y: Math.min(start.y, end.y),
      width: Math.abs(end.x - start.x),
      height: Math.abs(end.y - start.y),
      ...(this.tool === "diamond" && { form: "diamond" as const }),
      ...(this.tool === "circle" && { form: "ellipse" as const }),
      ...(this.tool === "rect" && this.rounded && { rounded: true }),
    };
  }

  private drawnPath(points: Point[]): Shape {
    return { id: newId(), type: "path", points, style: copy(this.currentStyle) };
  }

  private onMouseDown = (e: MouseEvent) => {
    if (e.button === 0 && this.tool === "text" && !this.spaceDown) {
      // Or the click takes the focus away from the text again
      e.preventDefault();
      this.finishTyping();
      const { x, y } = this.placeOf(e);
      this.startText(this.screenToWorld(x, y));
      return;
    }
    if (e.button > 2) return;
    // The middle button would start scrolling
    if (e.button === 1) e.preventDefault();
    this.begin(this.placeOf(e), false, e.button !== 0);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.action || this.pinch) return;
    // The button was let go where this page couldn't notice
    if (e.buttons === 0) this.end();
    else this.move(this.placeOf(e), e.shiftKey);
  };

  private onHover = (e: MouseEvent) => {
    if (this.action) return;
    const { x, y } = this.placeOf(e);
    this.updateCursor(x, y);
  };

  private onMouseUp = () => {
    this.end();
  };

  private onDoubleClick = (e: MouseEvent) => {
    if (this.tool !== "select") return;
    const { x, y } = this.placeOf(e);
    const at = this.screenToWorld(x, y);
    if (this.shapeAt(at)?.type === "text") this.startText(at);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const { x, y } = this.placeOf(e);
    this.zoom(e.deltaY > 0 ? 0.9 : 1.1, x, y);
  };

  private onContextMenu = (e: Event) => e.preventDefault();

  // The middle of the first two fingers on the board, and how far apart they are.
  private measurePinch(touches: TouchList) {
    const a = this.placeOf(touches[0]!), b = this.placeOf(touches[1]!);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  // Android Chrome keeps its keyboard closed when the page takes over the touch. A tap with the
  // Text tool is therefore left to the browser, which lands it on the text field.
  private isTextTap(e: TouchEvent) {
    return this.tool === "text" && !this.pinch && e.touches.length <= 1;
  }
  private textTapAt: Point | null = null;

  private onTouchStart = (e: TouchEvent) => {
    if (!this.isTextTap(e)) e.preventDefault();
    // A second finger: zoom and move the board, whatever the tool
    if (e.targetTouches.length >= 2) {
      this.textTapAt = null;
      if (!this.pinch) this.cancel();
      this.pinch = this.measurePinch(e.targetTouches);
    } else if (e.touches.length === 1) {
      const at = this.placeOf(e.touches[0]!);
      if (this.tool === "text") {
        this.finishTyping();
        this.textTapAt = this.screenToWorld(at.x, at.y);
      } else {
        this.begin(at, true);
      }
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    // A finger is never quite still during a tap
    if (this.isTextTap(e)) return;
    e.preventDefault();
    if (!this.pinch) {
      if (e.touches.length === 1) this.move(this.placeOf(e.touches[0]!));
      return;
    }
    // One finger left over from zooming does nothing
    if (e.targetTouches.length < 2) return;
    const now = this.measurePinch(e.targetTouches);
    const before = this.pinch;
    this.pinch = now;
    this.pan(now.x - before.x, now.y - before.y);
    this.zoom(now.distance / before.distance, now.x, now.y);
  };

  private onTouchEnd = (e: TouchEvent) => {
    if (!this.isTextTap(e)) e.preventDefault();
    if (this.pinch) {
      // Zooming ends when all fingers are lifted
      if (e.targetTouches.length >= 2) this.pinch = this.measurePinch(e.targetTouches);
      else if (e.targetTouches.length === 0) this.pinch = null;
      return;
    }
    if (this.textTapAt) {
      const at = this.textTapAt;
      this.textTapAt = null;
      // Puts the text field under the finger just before the tap lands. It starts the text.
      this.canvas.dispatchEvent(new CustomEvent("textTap", { detail: { at, ...this.worldToScreen(at.x, at.y) } }));
      return;
    }
    this.end();
  };

  private onTouchCancel = () => {
    this.cancel();
    this.pinch = null;
    this.textTapAt = null;
  };

  // ---- Typing

  /** Go on with the text at this place, or put a new, empty one there. */
  public startText(at: Point) {
    this.finishTyping();
    const existing = this.shapeAt(at);
    const text: TextShape = existing?.type === "text" ? copy(existing) : {
      id: newId(),
      type: "text",
      x: at.x,
      y: at.y,
      text: "",
      fontSize: this.textOptions.size,
      font: this.textOptions.font,
      bold: this.textOptions.bold,
      color: this.currentStyle.textColor || DEFAULT_TEXT_OPTIONS.color,
      // An old text color must not win from the one above
      style: { ...copy(this.currentStyle), textColor: this.currentStyle.textColor },
    };
    this.typing = { id: text.id, from: existing?.type === "text" ? copy(existing) : null };
    if (!this.typing.from) this.setShape(text.id, text);
    this.selectedShape = this.shapeNow(text.id);
    this.canvas.dispatchEvent(new CustomEvent("textEdit", { detail: { shapeId: text.id, text: text.text, ...this.worldToScreen(text.x, text.y) } }));
    this.startCursorBlink();
  }

  /** What is in the text field, for the text being typed. */
  public typeText(value: string) {
    const shape = this.typing && this.shapeNow(this.typing.id);
    if (shape?.type !== "text") return;
    const typed = { ...shape, text: value };
    this.replaceShape(typed);
    this.sendEdit(typed, false);
    this.clearCanvas();
  }

  // The end of typing a text, which makes all of it one step.
  public finishTyping() {
    const { typing } = this;
    if (!typing) return;
    this.typing = null;
    this.stopCursorBlink();
    const shape = this.shapeNow(typing.id);
    if (shape?.type === "text") {
      const empty = !shape.text.trim();
      if (empty) this.setShape(typing.id, null);
      this.record([{ id: typing.id, from: typing.from, to: empty ? null : shape }]);
    }
    this.clearCanvas();
    this.canvas.dispatchEvent(new CustomEvent("typingFinished"));
  }

  private startCursorBlink() {
    this.stopCursorBlink();
    this.cursorBlink = true;
    this.clearCanvas();
    this.cursorBlinkInterval = setInterval(() => {
      this.cursorBlink = !this.cursorBlink;
      this.clearCanvas();
    }, 500);
  }

  private stopCursorBlink() {
    if (this.cursorBlinkInterval) clearInterval(this.cursorBlinkInterval);
    this.cursorBlinkInterval = null;
    this.cursorBlink = false;
  }

  // ---- Keyboard

  private onKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const inField = !!target?.closest?.("input, textarea, select, [contenteditable]");
    const inBoardText = !!target?.closest?.("[data-board-text]");
    // An open dialog has the keyboard to itself
    if (document.querySelector("dialog[open]")) return;
    const key = e.key.toLowerCase();
    const command = e.ctrlKey || e.metaKey;
    if (command && (key === "z" || key === "y") && (!inField || inBoardText)) {
      e.preventDefault();
      if (key === "y" || e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    // The other shortcuts mean something else in a text field, and Space is a space
    if (inField) return;

    if (command) {
      if (e.altKey || (e.shiftKey && key !== "+")) return;
      const shortcuts: Record<string, () => void> = {
        "0": () => this.resetZoom(),
        "=": () => this.zoomBy(1.2),
        "+": () => this.zoomBy(1.2),
        "-": () => this.zoomBy(1 / 1.2),
        d: () => this.duplicateSelected(),
        v: () => this.paste(),
        c: () => { this.clipboard = this.selectedShape && copy(this.selectedShape); },
        x: () => {
          this.clipboard = this.selectedShape && copy(this.selectedShape);
          this.deleteSelected();
        },
      };
      // Without a selection, Ctrl+C still copies text selected on the page
      if (!shortcuts[key] || ((key === "c" || key === "x") && !this.selectedShape)) return;
      e.preventDefault();
      shortcuts[key]();
      return;
    }

    if (e.altKey) return;
    if (e.key === " ") {
      // On a button it presses the button
      if (target?.closest?.("button, a")) return;
      e.preventDefault();
      this.spaceDown = true;
      if (!this.action) this.updateCursor();
      return;
    }
    if (e.shiftKey && e.code === "Digit1") {
      this.zoomToFit();
      return;
    }
    const step = e.shiftKey ? 1 : 10;
    const arrow = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
    if (arrow) {
      if (!this.selectedShape || this.action) return;
      e.preventDefault();
      this.changeSelected((to) => Object.assign(to, moved(to, ...arrow)));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      if (!this.action) this.deleteSelected();
    } else if (e.key === "]") this.reorderSelected("front");
    else if (e.key === "[") this.reorderSelected("back");
    else if (e.key === "Escape") {
      this.cancel();
      this.setTool("select");
      this.selectedShape = null;
      this.clearCanvas();
    } else if (!e.shiftKey && !e.repeat && TOOL_KEYS[key]) this.setTool(TOOL_KEYS[key]);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.key !== " " || !this.spaceDown) return;
    this.spaceDown = false;
    this.updateCursor();
  };
}
