"use client";

import { useEffect, useState } from "react";
import { LogOut } from "lucide-react";
import { forgetBoards } from "@/lib/recentBoards";

/** Forgets the login in this browser and goes to the sign-in page. Hidden when signed out. */
export function SignOutButton({ className }: { className: string }) {
    const [signedIn, setSignedIn] = useState(false);
    useEffect(() => setSignedIn(localStorage.getItem("authToken") !== null), []);

    const signOut = () => {
        localStorage.removeItem("authToken");
        localStorage.removeItem("userName");
        forgetBoards();
        // A full page load, so nothing of this account stays in memory
        window.location.href = "/signin";
    };

    if (!signedIn) return null;
    return (
        <button type="button" onClick={signOut} title="Sign out" className={className}>
            <LogOut size={16} />
            <span>Sign out</span>
        </button>
    );
}
