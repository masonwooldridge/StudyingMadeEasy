"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthShell from "../components/auth-shell";
import { API_URL } from "../lib/api";

type Phase = "idle" | "registering" | "signing-in" | "opening" | "created";

const sessionChangedMessage =
  "Your account was created, but this browser is already signed in. Log in when you’re ready to switch accounts.";
const manualSignInMessage =
  "Your account was created. Automatic sign-in didn’t finish. Log in with your new account without creating it again.";

export default function RegisterPage() {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState("");
  const activeAttempt = useRef<AbortController | null>(null);
  const busy = phase === "registering" || phase === "signing-in" || phase === "opening";

  useEffect(() => () => {
    const controller = activeAttempt.current;
    activeAttempt.current = null;
    controller?.abort();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (activeAttempt.current || phase !== "idle") return;

    let initialToken: string | null;
    try {
      initialToken = localStorage.getItem("access_token");
    } catch {
      setError("This browser is blocking site storage. Enable it to create and use an account.");
      return;
    }

    const controller = new AbortController();
    activeAttempt.current = controller;
    const current = () => activeAttempt.current === controller;
    const headers = { "Content-Type": "application/json" };
    const body = JSON.stringify({ email: email.trim(), password });
    let created = false;
    let timer = window.setTimeout(() => controller.abort(), 60_000);
    setError("");
    setNotice("");
    setPhase("registering");

    try {
      const registration = await fetch(`${API_URL}/auth/register`, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      if (!current()) return;

      if (registration.status !== 201) {
        if (registration.status === 409) {
          setError("An account already uses that email. Log in instead.");
        } else if (registration.status === 400 || registration.status === 422) {
          setError("Check your email and password and try again.");
        } else if (registration.status === 429) {
          setError("Too many attempts. Wait a moment before trying again.");
        } else {
          setError("We couldn’t confirm that your account was created. Try logging in before you sign up again.");
        }
        setPhase("idle");
        return;
      }

      created = true;
      setPassword("");
      if (initialToken !== null || localStorage.getItem("access_token") !== null) {
        setNotice(sessionChangedMessage);
        setPhase("created");
        return;
      }

      window.clearTimeout(timer);
      timer = window.setTimeout(() => controller.abort(), 30_000);
      setPhase("signing-in");
      const login = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers,
        body,
        signal: controller.signal,
      });
      const data: unknown = login.ok ? await login.json().catch(() => null) : null;
      if (!current()) return;
      if (localStorage.getItem("access_token") !== null) {
        setNotice(sessionChangedMessage);
        setPhase("created");
        return;
      }
      if (!data || typeof data !== "object" || !("access_token" in data) ||
          typeof data.access_token !== "string" || !data.access_token.trim()) {
        setNotice(manualSignInMessage);
        setPhase("created");
        return;
      }

      localStorage.setItem("access_token", data.access_token);
      setPhase("opening");
      router.replace("/dashboard");
    } catch {
      if (!current()) return;
      if (created) {
        setNotice(manualSignInMessage);
        setPhase("created");
      } else {
        setError("We couldn’t confirm that your account was created. Try logging in before you sign up again.");
        setPhase("idle");
      }
    } finally {
      window.clearTimeout(timer);
      if (current()) activeAttempt.current = null;
    }
  }

  return (
    <AuthShell
      eyebrow="Start studying deliberately"
      title="Build your personal knowledge desk."
      subtitle="Bring your course material together and get answers you can trace back to the page."
      footer={
        <p>
          Already have an account?{" "}
          <Link href="/login" className="font-bold text-[#264a38] underline decoration-[#b65f42]/50 underline-offset-4">
            Log in
          </Link>
        </p>
      }
    >
      {phase === "created" ? (
        <div className="space-y-5">
          <p role="status" className="rounded-xl border border-[#d9d4c8] bg-[#f6f3eb] px-4 py-3 text-sm leading-6 text-[#344239]">{notice}</p>
          <Link href="/login" className="focus-ring block w-full rounded-xl bg-[#264a38] px-5 py-3.5 text-center font-bold text-white transition hover:bg-[#173326]">Go to login</Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} aria-busy={busy} className="space-y-5">
          <div>
            <label htmlFor="register-email" className="mb-2 block text-sm font-bold text-[#344239]">
              Email
            </label>

            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              disabled={busy}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              className="focus-ring w-full rounded-xl border border-[#cfc9bc] bg-white px-4 py-3.5 text-[#1d251f] outline-none transition focus:border-[#264a38]"
              placeholder="you@example.com"
            />
          </div>

          <div>
            <label htmlFor="register-password" className="mb-2 block text-sm font-bold text-[#344239]">
              Password
            </label>

            <input
              id="register-password"
              name="password"
              type="password"
              autoComplete="new-password"
              disabled={busy}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={8}
              className="focus-ring w-full rounded-xl border border-[#cfc9bc] bg-white px-4 py-3.5 text-[#1d251f] outline-none transition focus:border-[#264a38]"
              placeholder="At least 8 characters"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-[#b65f42]/20 bg-[#f0ded4] px-4 py-3 text-sm text-[#8f3f2b]">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="focus-ring w-full rounded-xl bg-[#264a38] px-5 py-3.5 font-bold text-white transition hover:bg-[#173326] disabled:opacity-50"
          >
            {phase === "registering" ? "Creating account…" :
              phase === "signing-in" ? "Signing you in…" :
                phase === "opening" ? "Opening your study desk…" : "Create account"}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
