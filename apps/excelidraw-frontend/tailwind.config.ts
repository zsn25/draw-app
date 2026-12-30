import type { Config } from "tailwindcss";

// Each color has a light and a dark value, in app/globals.css
const color = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: "class",
  content: ["./component/**/*.{js,ts,jsx,tsx,mdx}", "./app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        paper: color("paper"),
        surface: color("surface"),
        hover: color("hover"),
        line: color("line"),
        ink: color("ink"),
        muted: color("muted"),
        danger: color("danger"),
        accent: { DEFAULT: color("accent"), soft: color("accent-soft"), ink: color("accent-ink") },
      },
      fontFamily: { display: ["var(--font-display)", "cursive"] },
      boxShadow: { float: "0 1px 2px rgb(20 26 60 / 0.06), 0 6px 20px -6px rgb(20 26 60 / 0.18)" },
    },
  },
  plugins: [],
} satisfies Config;