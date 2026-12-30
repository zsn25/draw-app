"use client";
import React, { useEffect, useState } from "react";
import axios from "axios";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getBackendUrl } from "@/config";
import { nextPath } from "@/lib/nextPath";
import { primaryButton } from "@/component/styles";
import { Field, PageCard, Problem, problemOf } from "@/component/PageCard";

export default function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [signupLink, setSignupLink] = useState("/signup");
  const router = useRouter();

  useEffect(() => {
    // Someone new who followed a board link still gets to that board after signing up.
    const next = nextPath(window.location.search);
    if (next) setSignupLink(`/signup?next=${encodeURIComponent(next)}`);
    const params = new URLSearchParams(window.location.search);
    if (params.get("expired")) setNotice("Your session has ended. Please sign in again.");
    else if (params.get("created")) setNotice("Your account is ready. Sign in to start drawing.");
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setProblem("");
    try {
      const { data } = await axios.post(`${getBackendUrl()}/signin`, { email, password });
      if (!data.token) throw new Error(data.message ?? "Couldn't sign you in. Please try again.");
      localStorage.setItem("authToken", data.token);
      router.push(nextPath(window.location.search) ?? "/room");
    } catch (error) {
      setProblem(problemOf(error));
      setLoading(false);
    }
  };

  return (
    <PageCard
      title="Sign in to DrawSync"
      intro={<>Or <Link href={signupLink} className="font-medium text-accent-ink underline underline-offset-2">create a new account</Link></>}
    >
      {notice && <p role="status" className="mb-5 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent-ink">{notice}</p>}
      <form className="space-y-5" onSubmit={handleSubmit}>
        <Field label="Email address" id="email" type="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Password" id="password" type="password" autoComplete="current-password" required placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} />
        <Problem>{problem}</Problem>
        <button type="submit" disabled={loading} className={`${primaryButton} w-full`}>{loading ? "Signing in..." : "Sign in"}</button>
      </form>
    </PageCard>
  );
}