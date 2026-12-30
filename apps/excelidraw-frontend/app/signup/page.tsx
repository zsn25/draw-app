"use client";
import React, { useEffect, useState } from "react";
import axios from "axios";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getBackendUrl } from "@/config";
import { nextPath } from "@/lib/nextPath";
import { primaryButton } from "@/component/styles";
import { Field, PageCard, Problem, problemOf } from "@/component/PageCard";

export default function SignUp() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const [signinLink, setSigninLink] = useState("/signin");
  const router = useRouter();

  // Keep the page to continue to after signing in, such as a shared board.
  useEffect(() => {
    const next = nextPath(window.location.search);
    if (next) setSigninLink(`/signin?next=${encodeURIComponent(next)}`);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setProblem("");
    try {
      const { data } = await axios.post(`${getBackendUrl()}/signup`, { email, password, name });
      if (!data.userId) throw new Error(data.message ?? "Couldn't create the account. Please try again.");
      router.push(`${signinLink}${signinLink.includes("?") ? "&" : "?"}created=1`);
    } catch (error) {
      setProblem(problemOf(error));
      setLoading(false);
    }
  };

  return (
    <PageCard
      title="Create your account"
      intro={<>Already have an account? <Link href={signinLink} className="font-medium text-accent-ink underline underline-offset-2">Sign in</Link></>}
    >
      <form className="space-y-5" onSubmit={handleSubmit}>
        <Field label="Full name" id="name" type="text" autoComplete="name" required placeholder="Enter your name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Email address" id="email" type="email" autoComplete="email" required placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="Password" id="password" type="password" autoComplete="new-password" required placeholder="••••••••"
          hint="At least 8 characters, with a capital letter, a small letter and a symbol such as ! ? @ or #"
          value={password} onChange={(e) => setPassword(e.target.value)}
        />
        <Problem>{problem}</Problem>
        <button type="submit" disabled={loading} className={`${primaryButton} w-full`}>{loading ? "Creating..." : "Create account"}</button>
      </form>
    </PageCard>
  );
}