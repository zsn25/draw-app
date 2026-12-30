"use client";

import { useCallback, useEffect, useState } from "react";
import { THEME_KEY } from "./themeScript";

export type Theme = "light" | "dark" | "system";

const CHANGED = "drawsync-theme-changed";

function saved(): Theme {
    try {
        const theme = localStorage.getItem(THEME_KEY);
        return theme === "light" || theme === "dark" ? theme : "system";
    } catch {
        return "system";
    }
}

/** The chosen theme, whether that is dark right now, and a way to choose another. */
export function useTheme() {
    const [theme, setTheme] = useState<Theme>("system");
    const [dark, setDark] = useState(false);

    useEffect(() => {
        const system = matchMedia("(prefers-color-scheme: dark)");
        const apply = () => {
            const theme = saved();
            const dark = theme === "dark" || (theme === "system" && system.matches);
            document.documentElement.classList.toggle("dark", dark);
            setTheme(theme);
            setDark(dark);
        };
        apply();
        // The device's theme, another tab, and other parts of this page
        system.addEventListener("change", apply);
        window.addEventListener("storage", apply);
        window.addEventListener(CHANGED, apply);
        return () => {
            system.removeEventListener("change", apply);
            window.removeEventListener("storage", apply);
            window.removeEventListener(CHANGED, apply);
        };
    }, []);

    const choose = useCallback((theme: Theme) => {
        localStorage.setItem(THEME_KEY, theme);
        window.dispatchEvent(new Event(CHANGED));
    }, []);

    return { theme, dark, choose };
}