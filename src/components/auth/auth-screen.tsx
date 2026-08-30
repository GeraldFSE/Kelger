"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { useAuth } from "@/app/providers";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getPasswordValidationError, isValidEmail, PASSWORD_REQUIREMENTS } from "@/lib/auth-validation";

function safeNextPath(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/studio";
}

export function AuthScreen() {
  const { backendEnabled, signIn, signUp } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (!isValidEmail(email)) {
      setError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setError("Enter your password.");
      return;
    }
    if (mode === "sign-up") {
      const passwordError = getPasswordValidationError(password);
      if (passwordError) {
        setError(passwordError);
        return;
      }
    }
    setSubmitting(true);
    const result = mode === "sign-in" ? await signIn(email, password) : await signUp(email, password);
    setSubmitting(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    if (result.message) {
      setMessage(result.message);
      return;
    }
    router.replace(safeNextPath(new URLSearchParams(window.location.search).get("next")));
  }

  return (
    <main className="auth-shell">
      <header className="auth-header">
        <Link className="brand-lockup" href="/" aria-label="Nodal home">
          <span className="brand-mark" aria-hidden="true"><BrandMark /></span>
          <span className="brand-kicker">NODAL</span>
        </Link>
        <Link className="nav-text-link" href="/">Back home</Link>
      </header>

      <section className="auth-main" id="main-content">
        <div className="auth-card">
          <p className="eyebrow">{backendEnabled ? "Account access" : "Local access"}</p>
          <h1>{mode === "sign-in" ? "Sign in" : "Create an account"}</h1>
          <p className="auth-copy">{mode === "sign-in" ? "Sign in to continue to your projects." : "Create an account to start modelling."}</p>

          <div className="auth-mode" role="tablist" aria-label="Account access mode">
            <Button type="button" size="sm" variant={mode === "sign-in" ? "dark" : "secondary"} onClick={() => { setMode("sign-in"); setError(null); setMessage(null); }} role="tab" aria-selected={mode === "sign-in"}>Sign in</Button>
            <Button type="button" size="sm" variant={mode === "sign-up" ? "dark" : "secondary"} onClick={() => { setMode("sign-up"); setError(null); setMessage(null); }} role="tab" aria-selected={mode === "sign-up"}>Create account</Button>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            <div className="auth-field">
              <label htmlFor="auth-email">Email</label>
              <Input id="auth-email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required />
            </div>
            <div className="auth-field">
              <label htmlFor="auth-password">Password</label>
              <Input id="auth-password" name="password" type="password" autoComplete={mode === "sign-in" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Enter your password" minLength={8} required aria-describedby={mode === "sign-up" ? "password-requirements" : undefined} />
              {mode === "sign-up" ? <ul className="password-requirements" id="password-requirements">{PASSWORD_REQUIREMENTS.map((requirement) => <li className={requirement.test(password) ? "is-valid" : ""} key={requirement.id}><span aria-hidden="true" />{requirement.label}</li>)}</ul> : null}
            </div>
            {error ? <p className="auth-message auth-message--error" role="alert">{error}</p> : null}
            {message ? <p className="auth-message" role="status">{message}</p> : null}
            <Button className="auth-submit" type="submit" variant="dark" disabled={submitting}>
              {submitting ? "Working…" : mode === "sign-in" ? "Sign in" : "Create account"}
            </Button>
          </form>

          <p className="auth-footnote">
            {backendEnabled ? "Your display name, avatar, and cursor color are managed from Profile." : "Offline accounts stay on this device. You can sign out and sign back in with the same password."}
          </p>
        </div>
      </section>
    </main>
  );
}
