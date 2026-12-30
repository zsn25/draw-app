import { ReactNode, useEffect, useRef } from "react";
import { X } from "lucide-react";

/** A window over the page. The browser keeps the focus in it, and Escape closes it. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        if (dialog && !dialog.open) dialog.showModal();
    }, []);

    return (
        <dialog
            ref={ref}
            role="dialog"
            aria-label={title}
            onClose={onClose}
            // The dialog itself is only clicked outside its content
            onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
            className={`m-auto w-[calc(100vw-2rem)] ${wide ? "max-w-2xl" : "max-w-md"} max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl border border-line bg-surface p-0 text-ink shadow-float backdrop:bg-[#0c0e16]/50 backdrop:backdrop-blur-sm`}
        >
            <div className="p-5 sm:p-6">
                <div className="mb-4 flex items-start justify-between gap-4">
                    <h2 className="font-display text-xl font-bold">{title}</h2>
                    <button onClick={() => ref.current?.close()} aria-label="Close" className="-mr-1 -mt-1 rounded-lg p-2 text-muted hover:bg-hover hover:text-ink">
                        <X size={18} />
                    </button>
                </div>
                {children}
            </div>
        </dialog>
    );
}
