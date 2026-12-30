import { InputHTMLAttributes, ReactNode } from "react";
import Link from "next/link";
import { Logo } from "./Logo";

/** The pages around the boards: squared paper with one sheet on it. */
export function PageCard({ title, intro, corner, children }: { title: string; intro?: ReactNode; corner?: ReactNode; children?: ReactNode }) {
    return (
        <div className="squared flex min-h-dvh flex-col bg-paper text-ink">
            <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4 sm:px-6">
                <Link href="/" className="rounded-lg"><Logo /></Link>
                {corner}
            </header>
            <main className="flex flex-1 items-center justify-center px-4 pb-16 pt-4">
                <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-6 shadow-float sm:p-8">
                    <h1 className="font-display text-3xl font-bold leading-tight">{title}</h1>
                    {intro && <p className="mt-2 text-sm text-muted">{intro}</p>}
                    {children && <div className="mt-6">{children}</div>}
                </div>
            </main>
        </div>
    );
}

export const inputClass =
    "block w-full select-text rounded-xl border border-line bg-paper px-3.5 py-2.5 text-base text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";

export function Field({ label, id, hint, ...input }: { label: string; id: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
    return (
        <div>
            <label htmlFor={id} className="mb-1.5 block text-sm font-medium">{label}</label>
            <input id={id} name={id} aria-describedby={hint && `${id}-hint`} className={inputClass} {...input} />
            {hint && <p id={`${id}-hint`} className="mt-1.5 text-sm text-muted">{hint}</p>}
        </div>
    );
}

export function Problem({ children }: { children: ReactNode }) {
    if (!children) return null;
    return <p role="alert" className="break-words text-sm font-medium text-danger">{children}</p>;
}

/** What went wrong with a request, in words for the user. */
export function problemOf(error: any): string {
    return error?.response?.data?.message ?? (error?.request ? "Couldn't reach DrawSync. Check your connection and try again." : error?.message ?? "Something went wrong");
}