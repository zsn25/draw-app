export const THEME_KEY = "drawsync-theme";

/** Runs before the page is shown, so that it doesn't flash in the other theme first. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");document.documentElement.classList.toggle("dark",t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))}catch(e){}`;