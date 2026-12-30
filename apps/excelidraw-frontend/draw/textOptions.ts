/** The fonts for text. Each is one the device already has, so it can look a little different elsewhere. */
export const TEXT_FONTS = {
  sans: { label: "Normal font", family: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif' },
  serif: { label: "Book font", family: 'Georgia, "Times New Roman", "Noto Serif", serif' },
  mono: { label: "Typewriter font", family: '"Roboto Mono", "SF Mono", Consolas, "Courier New", monospace' },
  hand: { label: "Handwriting font", family: '"Segoe Print", "Bradley Hand", "Comic Sans MS", "Dancing Script", cursive' },
} as const;

export type TextFont = keyof typeof TEXT_FONTS;

export const TEXT_SIZES = [12, 16, 20, 24, 32, 40, 56, 72];

export interface TextOptions {
  font: TextFont;
  size: number;
  bold: boolean;
  color: string;
}

export const DEFAULT_TEXT_OPTIONS: TextOptions = { font: "sans", size: 16, bold: false, color: "#1565C0" };