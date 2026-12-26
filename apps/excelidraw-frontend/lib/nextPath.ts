/**
 * The ?next= path to continue to after signing in, such as a shared board, or null if there
 * is none. Only paths on this site count, so a crafted link can't send people elsewhere.
 */
export function nextPath(search: string): string | null {
    const next = new URLSearchParams(search).get("next");
    if (!next?.startsWith("/")) return null;
    try {
        // Browsers read "/\host" and "//host" as other sites, so check where it really leads.
        const site = "http://this.site";
        const url = new URL(next, site);
        return url.origin === site && !url.pathname.startsWith("//") ? next : null;
    } catch {
        return null;
    }
}
