/** The mark: a marker line that ends in somebody's cursor. */
export function LogoMark({ size = 28 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0">
            <rect width="32" height="32" rx="9" className="fill-accent" />
            <path d="M6 20C8 11 12 9 13.500 13S11 21 15 20" fill="none" stroke="#fff" strokeWidth="2.600" strokeLinecap="round" />
            <path d="M16.500 13.500L26 17.200L21.800 19.300L19.800 23.600Z" fill="#FFD43B" stroke="#FFD43B" strokeWidth="1.500" strokeLinejoin="round" />
        </svg>
    );
}

export function Logo({ className = "" }: { className?: string }) {
    return (
        <span className={`flex items-center gap-2 ${className}`}>
            <LogoMark />
            <span className="font-display text-lg font-bold">DrawSync</span>
        </span>
    );
}