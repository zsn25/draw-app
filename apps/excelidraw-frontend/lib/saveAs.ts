/** Hands a file to the browser to save. */
export function saveAs(content: Blob, name: string) {
    const url = URL.createObjectURL(content);
    const link = document.createElement("a");
    link.download = name;
    link.href = url;
    link.click();
    // Later, because some browsers are still reading it when click() returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}