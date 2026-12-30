/** The boards opened last in this browser, newest first, for the rooms page. */
export interface RecentBoard {
    id: string;
    name?: string;
    at: number;
}

const KEY = "drawsync-recent-boards";

export function recentBoards(): RecentBoard[] {
    try {
        const boards = JSON.parse(localStorage.getItem(KEY) ?? "[]");
        return Array.isArray(boards) ? boards.filter((b) => typeof b?.id === "string" && typeof b.at === "number") : [];
    } catch {
        return [];
    }
}

export function rememberBoard(id: string, name?: string) {
    const all = recentBoards();
    const known = all.find((b) => b.id === id);
    const boards = [{ id, name: name ?? known?.name, at: Date.now() }, ...all.filter((b) => b.id !== id)].slice(0, 6);
    try {
        localStorage.setItem(KEY, JSON.stringify(boards));
    } catch {
        // Only a convenience
    }
}

export const forgetBoards = () => localStorage.removeItem(KEY);