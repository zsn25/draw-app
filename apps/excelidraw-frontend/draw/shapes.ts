// What can be on a board, and how it looks. Everything here is about shapes alone: the board
// itself (tools, zooming, sharing changes) is in Game.ts.
import { TEXT_FONTS, type TextFont } from "./textOptions";

export type StrokePattern = "solid" | "dashed" | "dotted" | "dash-dot";

export interface ShapeStyle {
  fillColor: string; // or "transparent"
  strokeColor: string;
  strokeWidth: number;
  strokeStyle: { type: StrokePattern; width: number };
  opacity: number;
  textColor?: string;
}

// Shapes with a higher z are in front. Otherwise the newest is.
type Base = { id: string; z?: number; style?: ShapeStyle };
export type RectShape = Base & {
  type: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
  // What is drawn in this rectangle, if not the rectangle itself
  form?: "diamond" | "ellipse";
  rounded?: boolean;
};
// Circles from before they could be ovals. New ones are a rect with the form "ellipse".
export type CircleShape = Base & { type: "circle"; centerX: number; centerY: number; radius: number };
export type LineShape = Base & { type: "line"; startX: number; startY: number; endX: number; endY: number; arrow?: boolean };
export type PathShape = Base & { type: "path"; points: Point[] };
export type TextShape = Base & {
  type: "text";
  x: number;
  y: number;
  text: string;
  fontSize: number;
  // Texts from before these could be chosen don't have them
  font?: TextFont;
  bold?: boolean;
  color: string;
};
export type Shape = RectShape | CircleShape | LineShape | PathShape | TextShape;

export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };
/** Where the board's own coordinates are on the screen. */
export type View = { scale: number; offsetX: number; offsetY: number };

export type PagePattern = "grid" | "dots" | "lines" | "none";
/** The board's own background. It is shared like a shape, under a fixed id. */
export type Page = { id: "page"; type: "page"; background: string; pattern: PagePattern };
export const PAGE_ID = "page";
export const DEFAULT_PAGE: Page = { id: PAGE_ID, type: "page", background: "#ffffff", pattern: "grid" };

export const DEFAULT_STYLE: ShapeStyle = {
  fillColor: "#E3F2FD",
  strokeColor: "#1976D2",
  strokeWidth: 2,
  strokeStyle: { type: "solid", width: 2 },
  opacity: 1,
};

export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

const COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const isColor = (value: unknown): value is string => typeof value === "string" && COLOR.test(value);

export function toPage(value: any): Page {
  return {
    ...DEFAULT_PAGE,
    ...(isColor(value?.background) && { background: value.background }),
    ...(["grid", "dots", "lines", "none"].includes(value?.pattern) && { pattern: value.pattern }),
  };
}

// ---- Geometry

/** A rectangle with its corner at the top left, whichever way it was dragged. */
function box(shape: RectShape): Box {
  return {
    left: Math.min(shape.x, shape.x + shape.width),
    top: Math.min(shape.y, shape.y + shape.height),
    right: Math.max(shape.x, shape.x + shape.width),
    bottom: Math.max(shape.y, shape.y + shape.height),
  };
}

const diamond = ({ left, top, right, bottom }: Box): Point[] => {
  const x = (left + right) / 2, y = (top + bottom) / 2;
  return [{ x, y: top }, { x: right, y }, { x, y: bottom }, { x: left, y }];
};

const fontOf = (shape: TextShape, size: number) =>
  `${shape.bold ? "bold " : ""}${size}px ${(TEXT_FONTS[shape.font ?? "sans"] ?? TEXT_FONTS.sans).family}`;

let ruler: CanvasRenderingContext2D | null = null;
/** The room a text takes up. Its place is its top left corner. */
export function textSize(shape: TextShape) {
  const size = shape.fontSize || 16;
  ruler ??= document.createElement("canvas").getContext("2d");
  if (!ruler) return { width: 0, height: size * 1.3 };
  ruler.font = fontOf(shape, size);
  return { width: ruler.measureText(shape.text).width, height: size * 1.3 };
}

/** The area a shape covers, or null if there is nothing to see. */
export function boundsOf(shape: Shape): Box | null {
  let area: Box;
  if (shape.type === "rect") {
    area = box(shape);
  } else if (shape.type === "circle") {
    const radius = Math.abs(shape.radius);
    area = { left: shape.centerX - radius, top: shape.centerY - radius, right: shape.centerX + radius, bottom: shape.centerY + radius };
  } else if (shape.type === "line") {
    area = {
      left: Math.min(shape.startX, shape.endX), top: Math.min(shape.startY, shape.endY),
      right: Math.max(shape.startX, shape.endX), bottom: Math.max(shape.startY, shape.endY),
    };
    if (shape.arrow) {
      for (const { x, y } of arrowHead(shape)) {
        area = { left: Math.min(area.left, x), top: Math.min(area.top, y), right: Math.max(area.right, x), bottom: Math.max(area.bottom, y) };
      }
    }
  } else if (shape.type === "path") {
    if (!(shape.points?.length > 1)) return null;
    // Not Math.min(...points): a long drawing has too many of them for that
    area = shape.points.reduce(
      (all, { x, y }) => ({ left: Math.min(all.left, x), top: Math.min(all.top, y), right: Math.max(all.right, x), bottom: Math.max(all.bottom, y) }),
      { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
    );
  } else if (shape.type === "text") {
    if (!shape.text?.trim()) return null;
    const { width, height } = textSize(shape);
    area = { left: shape.x, top: shape.y, right: shape.x + width, bottom: shape.y + height };
  } else {
    return null;
  }
  if (!Object.values(area).every(Number.isFinite)) return null;
  // Lines are drawn half outside the shape
  const line = shape.type === "text" ? 0 : (shape.style ?? DEFAULT_STYLE).strokeWidth / 2;
  return { left: area.left - line, top: area.top - line, right: area.right + line, bottom: area.bottom + line };
}

/** The area all of these shapes cover together. */
export function boundsOfAll(shapes: Shape[]): Box | null {
  let all: Box | null = null;
  for (const shape of shapes) {
    const area = boundsOf(shape);
    if (!area) continue;
    all = all
      ? { left: Math.min(all.left, area.left), top: Math.min(all.top, area.top), right: Math.max(all.right, area.right), bottom: Math.max(all.bottom, area.bottom) }
      : area;
  }
  return all;
}

export function moved<T extends Shape>(shape: T, dx: number, dy: number): T {
  const to: Shape = copy(shape);
  if (to.type === "circle") {
    to.centerX += dx;
    to.centerY += dy;
  } else if (to.type === "line") {
    to.startX += dx;
    to.startY += dy;
    to.endX += dx;
    to.endY += dy;
  } else if (to.type === "path") {
    to.points = to.points.map(({ x, y }) => ({ x: x + dx, y: y + dy }));
  } else {
    to.x += dx;
    to.y += dy;
  }
  return to as T;
}

/** Where a shape can be taken hold of to resize it, on the board. */
export function handlesOf(shape: Shape): (Point & { handle: string })[] {
  if (shape.type === "line") {
    return [{ x: shape.startX, y: shape.startY, handle: "start" }, { x: shape.endX, y: shape.endY, handle: "end" }];
  }
  const area = shape.type === "path" ? null : boundsOf(shape);
  if (!area) return [];
  const { left, top, right, bottom } = area;
  const corners = [
    { x: left, y: top, handle: "nw" }, { x: right, y: top, handle: "ne" },
    { x: left, y: bottom, handle: "sw" }, { x: right, y: bottom, handle: "se" },
  ];
  if (shape.type === "text") return corners;
  const x = (left + right) / 2, y = (top + bottom) / 2;
  return [...corners, { x, y: top, handle: "n" }, { x, y: bottom, handle: "s" }, { x: left, y, handle: "w" }, { x: right, y, handle: "e" }];
}

/** The shape after dragging one of its handles this far. */
export function resized(shape: Shape, handle: string, dx: number, dy: number): Shape {
  const to = copy(shape);
  if (to.type === "line") {
    if (handle === "start") {
      to.startX += dx;
      to.startY += dy;
    } else {
      to.endX += dx;
      to.endY += dy;
    }
    return to;
  }
  // Away from the shape makes it larger, whichever side it is
  const outX = handle.includes("w") ? -dx : handle.includes("e") ? dx : 0;
  const outY = handle.includes("n") ? -dy : handle.includes("s") ? dy : 0;
  if (to.type === "rect") {
    const { left, top, right, bottom } = box(to);
    to.width = Math.max(10, right - left + outX);
    to.height = Math.max(10, bottom - top + outY);
    to.x = handle.includes("w") ? right - to.width : left;
    to.y = handle.includes("n") ? bottom - to.height : top;
  } else if (to.type === "circle") {
    to.radius = Math.max(5, Math.abs(to.radius) + (handle.length === 2 ? (outX + outY) / 2 : outX + outY));
  } else if (to.type === "text") {
    to.fontSize = Math.round(Math.max(8, Math.min(200, (to.fontSize || 16) * (1 + (outX + outY) / 200))));
  }
  return to;
}

function distanceToSegment(x: number, y: number, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const along = length ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length)) : 0;
  return Math.hypot(x - a.x - along * dx, y - a.y - along * dy);
}

/** Whether a point is on a shape, or at most this far from its lines. */
export function isOn(shape: Shape, x: number, y: number, near: number): boolean {
  if (shape.type === "line") {
    return distanceToSegment(x, y, { x: shape.startX, y: shape.startY }, { x: shape.endX, y: shape.endY }) <= near;
  }
  if (shape.type === "path") {
    return shape.points.some((point, i) => i > 0 && distanceToSegment(x, y, shape.points[i - 1]!, point) <= near);
  }
  if (shape.type === "text") {
    const { width, height } = textSize(shape);
    return x >= shape.x && x <= shape.x + width && y >= shape.y && y <= shape.y + height;
  }
  // Without a fill only the outline counts, so that what is inside can be reached
  const hollow = shape.style?.fillColor === "transparent";
  if (shape.type === "rect" && !shape.form) {
    const { left, top, right, bottom } = box(shape);
    const inside = (by: number) => x >= left - by && x <= right + by && y >= top - by && y <= bottom + by;
    return hollow ? inside(near) && !inside(-near) : inside(0);
  }
  if (shape.type === "rect" && shape.form === "diamond") {
    const corners = diamond(box(shape));
    if (hollow) return corners.some((corner, i) => distanceToSegment(x, y, corner, corners[(i + 1) % 4]!) <= near);
    const [top, right] = corners as [Point, Point];
    return Math.abs(x - top.x) / (right.x - top.x || 1) + Math.abs(y - right.y) / (right.y - top.y || 1) <= 1;
  }
  const area = shape.type === "circle"
    ? { x: shape.centerX, y: shape.centerY, rx: Math.abs(shape.radius) || 1, ry: Math.abs(shape.radius) || 1 }
    : { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2, rx: Math.abs(shape.width / 2) || 1, ry: Math.abs(shape.height / 2) || 1 };
  const from = Math.hypot((x - area.x) / area.rx, (y - area.y) / area.ry);
  return hollow ? Math.abs(from - 1) * Math.min(area.rx, area.ry) <= near : from <= 1;
}

// ---- Drawing

function arrowHead(shape: LineShape): [Point, Point] {
  const length = Math.hypot(shape.endX - shape.startX, shape.endY - shape.startY);
  const size = Math.min(length / 2, 10 + (shape.style ?? DEFAULT_STYLE).strokeWidth * 3);
  const angle = Math.atan2(shape.endY - shape.startY, shape.endX - shape.startX);
  return [angle - 0.45, angle + 0.45].map((a) => ({ x: shape.endX - size * Math.cos(a), y: shape.endY - size * Math.sin(a) })) as [Point, Point];
}

const cornerOf = ({ left, top, right, bottom }: Box) => Math.min(24, Math.min(right - left, bottom - top) / 4);

function dashes(style: ShapeStyle): number[] {
  const width = style.strokeWidth;
  switch (style.strokeStyle?.type) {
    case "dashed": return [width * 2 + 6, width * 2 + 4];
    case "dotted": return [0.1, width * 2 + 2];
    case "dash-dot": return [width * 2 + 6, width * 2 + 2, 0.1, width * 2 + 2];
    default: return [];
  }
}

const n = (value: number) => +value.toFixed(2);

/** The outline of a shape as an SVG path. The board and saved pictures both draw this. */
function outline(shape: Exclude<Shape, TextShape>): string {
  if (shape.type === "rect" && !shape.form) {
    const area = box(shape), { left, top, right, bottom } = area;
    if (!shape.rounded) return `M${n(left)} ${n(top)}H${n(right)}V${n(bottom)}H${n(left)}Z`;
    const r = cornerOf(area), arc = (x: number, y: number) => `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}`;
    return `M${n(left + r)} ${n(top)}H${n(right - r)}${arc(right, top + r)}V${n(bottom - r)}${arc(right - r, bottom)}H${n(left + r)}${arc(left, bottom - r)}V${n(top + r)}${arc(left + r, top)}Z`;
  }
  if (shape.type === "rect" && shape.form === "diamond") {
    return `M${diamond(box(shape)).map(({ x, y }) => `${n(x)} ${n(y)}`).join("L")}Z`;
  }
  if (shape.type === "rect" || shape.type === "circle") {
    const area = shape.type === "rect" ? box(shape) : null;
    const rx = area ? (area.right - area.left) / 2 : Math.abs((shape as CircleShape).radius);
    const ry = area ? (area.bottom - area.top) / 2 : rx;
    const x = area ? area.left + rx : (shape as CircleShape).centerX;
    const y = area ? area.top + ry : (shape as CircleShape).centerY;
    const half = (toX: number) => `A${n(rx)} ${n(ry)} 0 0 1 ${n(toX)} ${n(y)}`;
    return `M${n(x - rx)} ${n(y)}${half(x + rx)}${half(x - rx)}Z`;
  }
  if (shape.type === "line") {
    return `M${n(shape.startX)} ${n(shape.startY)}L${n(shape.endX)} ${n(shape.endY)}`;
  }
  // Curves through the middles between the points, which smooths a shaky hand
  const points = shape.points;
  let path = `M${n(points[0]!.x)} ${n(points[0]!.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const at = points[i]!, next = points[i + 1]!;
    path += `Q${n(at.x)} ${n(at.y)} ${n((at.x + next.x) / 2)} ${n((at.y + next.y) / 2)}`;
  }
  const last = points[points.length - 1]!;
  return `${path}L${n(last.x)} ${n(last.y)}`;
}

function headPath(shape: LineShape): string {
  const [a, b] = arrowHead(shape);
  return `M${n(a.x)} ${n(a.y)}L${n(shape.endX)} ${n(shape.endY)}L${n(b.x)} ${n(b.y)}`;
}

const isClosed = (shape: Shape) => shape.type === "rect" || shape.type === "circle";
const textColorOf = (shape: TextShape) => shape.style?.textColor || shape.color || "#000000";

/** Draws a shape on a canvas. `density` is how many of its pixels make one on the screen. */
export function drawShape(ctx: CanvasRenderingContext2D, shape: Shape, view: View, density = 1) {
  const style = shape.style ?? DEFAULT_STYLE;
  ctx.save();
  ctx.setTransform(view.scale * density, 0, 0, view.scale * density, view.offsetX * density, view.offsetY * density);
  ctx.globalAlpha = style.opacity ?? 1;
  if (shape.type === "text") {
    ctx.font = fontOf(shape, shape.fontSize || 16);
    ctx.fillStyle = textColorOf(shape);
    ctx.textBaseline = "top";
    ctx.fillText(shape.text, shape.x, shape.y);
  } else if (shape.type !== "path" || shape.points?.length > 1) {
    const path = new Path2D(outline(shape));
    if (isClosed(shape) && style.fillColor && style.fillColor !== "transparent") {
      ctx.fillStyle = style.fillColor;
      ctx.fill(path);
    }
    ctx.strokeStyle = style.strokeColor;
    ctx.lineWidth = style.strokeWidth;
    ctx.lineJoin = shape.type === "rect" && !shape.rounded && !shape.form ? "miter" : "round";
    ctx.lineCap = "round";
    ctx.setLineDash(dashes(style));
    ctx.stroke(path);
    if (shape.type === "line" && shape.arrow) {
      ctx.setLineDash([]);
      ctx.stroke(new Path2D(headPath(shape)));
    }
  }
  ctx.restore();
}

/** Colors the way the dark theme shows them, so a drawing looks the same there as on the board. */
export const DARK_FILTER = "invert(93%) hue-rotate(180deg)";

/** The same as DARK_FILTER for a finished picture, as not every browser can use filters for that. */
export function darken(data: Uint8ClampedArray) {
  for (let i = 0; i < data.length; i += 4) {
    const r = 237.15 - 0.86 * data[i]!, g = 237.15 - 0.86 * data[i + 1]!, b = 237.15 - 0.86 * data[i + 2]!;
    data[i] = -0.574 * r + 1.43 * g + 0.144 * b;
    data[i + 1] = 0.426 * r + 0.43 * g + 0.144 * b;
    data[i + 2] = 0.426 * r + 1.43 * g - 0.856 * b;
  }
}

const escape = (value: unknown) =>
  String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

/** The shapes as an SVG picture, `area` large. */
export function toSvg(shapes: Shape[], area: Box, background: string | null, dark: boolean): string {
  const width = n(area.right - area.left), height = n(area.bottom - area.top);
  const parts = shapes.map((shape) => {
    const style = shape.style ?? DEFAULT_STYLE;
    const opacity = (style.opacity ?? 1) < 1 ? ` opacity="${escape(style.opacity)}"` : "";
    if (shape.type === "text") {
      const { family } = TEXT_FONTS[shape.font ?? "sans"] ?? TEXT_FONTS.sans;
      return `<text x="${n(shape.x)}" y="${n(shape.y)}" dominant-baseline="hanging" xml:space="preserve" font-family="${escape(family)}" font-size="${escape(shape.fontSize || 16)}"${shape.bold ? ' font-weight="bold"' : ""} fill="${escape(textColorOf(shape))}"${opacity}>${escape(shape.text)}</text>`;
    }
    const fill = isClosed(shape) && style.fillColor !== "transparent" ? escape(style.fillColor) : "none";
    const dash = dashes(style);
    const line = `stroke="${escape(style.strokeColor)}" stroke-width="${escape(style.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round"`;
    const head = shape.type === "line" && shape.arrow ? `<path d="${headPath(shape)}" fill="none" ${line}/>` : "";
    return `<g${opacity}><path d="${outline(shape)}" fill="${fill}" ${line}${dash.length ? ` stroke-dasharray="${dash.join(" ")}"` : ""}/>${head}</g>`;
  });
  const back = background ? `<rect x="${n(area.left)}" y="${n(area.top)}" width="${width}" height="${height}" fill="${escape(background)}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(area.left)} ${n(area.top)} ${width} ${height}" width="${width}" height="${height}"><g${dark ? ` style="filter: ${DARK_FILTER}"` : ""}>${back}${parts.join("")}</g></svg>`;
}

// ---- Files

const LIMIT = 2000;
const MAX_POINTS = 20_000;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 1e7;

/** What a file says about a shape's looks, with anything odd replaced by the usual. */
function cleanStyle(raw: any): ShapeStyle {
  const strokeWidth = isNumber(raw?.strokeWidth) ? Math.max(0.5, Math.min(50, raw.strokeWidth)) : DEFAULT_STYLE.strokeWidth;
  const pattern = raw?.strokeStyle?.type;
  return {
    fillColor: raw?.fillColor === "transparent" || isColor(raw?.fillColor) ? raw.fillColor : "transparent",
    strokeColor: isColor(raw?.strokeColor) ? raw.strokeColor : DEFAULT_STYLE.strokeColor,
    strokeWidth,
    strokeStyle: { type: ["solid", "dashed", "dotted", "dash-dot"].includes(pattern) ? pattern : "solid", width: strokeWidth },
    opacity: isNumber(raw?.opacity) ? Math.max(0.05, Math.min(1, raw.opacity)) : 1,
    ...(isColor(raw?.textColor) && { textColor: raw.textColor }),
  };
}

/** A shape from a file, with a new id and nothing in it that a board doesn't know. Null if it isn't one. */
function cleanShape(raw: any): Shape | null {
  const base = { id: newId(), style: cleanStyle(raw?.style), ...(isNumber(raw?.z) && { z: raw.z }) };
  const has = (...names: string[]) => names.every((name) => isNumber(raw[name]));
  switch (raw?.type) {
    case "rect":
      return has("x", "y", "width", "height")
        ? {
            ...base, type: "rect", x: raw.x, y: raw.y, width: raw.width, height: raw.height,
            ...(["diamond", "ellipse"].includes(raw.form) && { form: raw.form }),
            ...(raw.rounded === true && { rounded: true }),
          }
        : null;
    case "circle":
      return has("centerX", "centerY", "radius") ? { ...base, type: "circle", centerX: raw.centerX, centerY: raw.centerY, radius: raw.radius } : null;
    case "line":
      return has("startX", "startY", "endX", "endY")
        ? { ...base, type: "line", startX: raw.startX, startY: raw.startY, endX: raw.endX, endY: raw.endY, ...(raw.arrow === true && { arrow: true }) }
        : null;
    case "path": {
      if (!Array.isArray(raw.points) || raw.points.length < 2 || raw.points.length > MAX_POINTS) return null;
      if (!raw.points.every((p: any) => isNumber(p?.x) && isNumber(p?.y))) return null;
      return { ...base, type: "path", points: raw.points.map(({ x, y }: Point) => ({ x, y })) };
    }
    case "text":
      if (!has("x", "y") || typeof raw.text !== "string" || !raw.text.trim()) return null;
      return {
        ...base, type: "text", x: raw.x, y: raw.y, text: raw.text.slice(0, 5000),
        fontSize: isNumber(raw.fontSize) ? Math.max(8, Math.min(200, raw.fontSize)) : 16,
        font: Object.hasOwn(TEXT_FONTS, raw.font) ? raw.font : "sans",
        bold: raw.bold === true,
        color: isColor(raw.color) ? raw.color : "#000000",
      };
    default:
      return null;
  }
}

/** The shapes for one element of an Excalidraw file. Empty if a board has nothing like it. */
function fromExcalidraw(el: any): unknown[] {
  const style = {
    fillColor: el.backgroundColor, strokeColor: el.strokeColor, strokeWidth: el.strokeWidth,
    strokeStyle: { type: el.strokeStyle }, opacity: isNumber(el.opacity) ? el.opacity / 100 : 1,
  };
  const { x, y, width, height } = el;
  switch (el.type) {
    case "rectangle": return [{ type: "rect", x, y, width, height, rounded: !!el.roundness, style }];
    case "diamond": return [{ type: "rect", form: "diamond", x, y, width, height, style }];
    case "ellipse": return [{ type: "rect", form: "ellipse", x, y, width, height, style }];
    case "line":
    case "arrow":
    case "freedraw": {
      if (!Array.isArray(el.points)) return [];
      const points = el.points.map((p: any) => ({ x: x + p?.[0], y: y + p?.[1] }));
      if (el.type === "freedraw" || points.length !== 2) return [{ type: "path", points, style }];
      const [a, b] = points;
      return [{ type: "line", startX: a.x, startY: a.y, endX: b.x, endY: b.y, arrow: el.type === "arrow", style }];
    }
    case "text": {
      if (typeof el.text !== "string") return [];
      const font = ({ 2: "sans", 3: "mono", 6: "sans", 8: "mono" } as Record<number, string>)[el.fontFamily] ?? "hand";
      const step = (el.fontSize || 20) * (el.lineHeight || 1.25);
      // A text here is one line
      return el.text.split("\n").map((text: string, i: number) => ({
        type: "text", x, y: y + i * step, text, fontSize: el.fontSize, font, color: el.strokeColor, style: { ...style, textColor: el.strokeColor },
      }));
    }
    default: return [];
  }
}

export function toFile(shapes: Shape[], page: Page): string {
  return JSON.stringify({ type: "drawsync", version: 1, page: { background: page.background, pattern: page.pattern }, shapes }, null, 2);
}

/** Reads a saved board, or an Excalidraw file. Throws an Error with a message for the user. */
export function readFile(text: string): { shapes: Shape[]; page: Page | null; skipped: number } {
  let file: any;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("This isn't a DrawSync or Excalidraw file");
  }
  let raw: unknown[];
  let page: Page | null = null;
  let skipped = 0;
  if (file?.type === "drawsync" && Array.isArray(file.shapes)) {
    raw = file.shapes;
    page = toPage(file.page);
  } else if (file?.type === "excalidraw" && Array.isArray(file.elements)) {
    raw = file.elements.filter((el: any) => el && !el.isDeleted).flatMap((el: any) => {
      const shapes = fromExcalidraw(el);
      if (!shapes.length) skipped++;
      // An empty line of a text is nothing that got lost
      return shapes.filter((s: any) => s.type !== "text" || s.text.trim());
    });
    page = toPage({ background: file.appState?.viewBackgroundColor, pattern: file.appState?.gridModeEnabled ? "grid" : "none" });
  } else {
    throw new Error("This isn't a DrawSync or Excalidraw file");
  }
  if (raw.length > LIMIT) throw new Error(`This file has too many shapes (${raw.length}). The most is ${LIMIT}.`);
  const shapes = raw.map(cleanShape).filter((shape): shape is Shape => !!shape);
  skipped += raw.length - shapes.length;
  if (!shapes.length) throw new Error("There is nothing to open in this file");
  return { shapes, page, skipped };
}
