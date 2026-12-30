import { ReactNode } from "react";

/** A square button with an icon. With `activated` it is one that is on or off. */
export function IconButton({ icon, onClick, activated, label, shortcut, disabled }: {
    icon: ReactNode;
    onClick: () => void;
    activated?: boolean;
    label: string;
    shortcut?: string;
    disabled?: boolean;
}) {
    return (
        <button
            type="button"
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-30 ${
                activated ? "bg-accent text-white" : "text-ink enabled:hover:bg-hover"
            }`}
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            aria-pressed={activated}
            title={label}
        >
            {icon}
            {shortcut && (
                <span aria-hidden="true" className={`absolute bottom-0.5 right-1 hidden text-[9px] leading-none lg:block ${activated ? "text-white/80" : "text-muted"}`}>
                    {shortcut}
                </span>
            )}
        </button>
    );
}