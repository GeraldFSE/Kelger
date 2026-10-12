"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { BACKEND_MISSING_ERROR, useAuth } from "@/app/providers";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getNameValidationError, getPasswordConfirmationError, getPasswordValidationError, isCredentialError, isValidEmail, PASSWORD_REQUIREMENTS } from "@/lib/auth-validation";

function safeNextPath(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/studio";
}

export function AuthScreen() {
  const { backendEnabled, signIn, signUp } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [invalidField, setInvalidField] = useState<"name" | "email" | "password" | "confirm-password" | null>(null);
  const credentialsInvalid = mode === "sign-in" && !!error && isCredentialError(error);
  useEffect(() => {
    if (invalidField && error) document.getElementById(`auth-${invalidField}`)?.focus();
  }, [invalidField, error]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setInvalidField(null);
    setError(null);
    setMessage(null);
    if (!isValidEmail(email)) {
      setInvalidField("email");
      setError("Enter a valid email address.");
      return;
    }
    if (!password) {
      setInvalidField("password");
      setError("Enter your password.");
      return;
    }
    if (mode === "sign-up") {
      const nameError = getNameValidationError(name);
      if (nameError) { setInvalidField("name"); setError(nameError); return; }
      const passwordError = getPasswordValidationError(password);
      if (passwordError) {
        setInvalidField("password");
        setError(passwordError);
        return;
      }
      const confirmationError = getPasswordConfirmationError(password, confirmPassword);
      if (confirmationError) { setInvalidField("confirm-password"); setError(confirmationError); return; }
    }
    setSubmitting(true);
    try {
      const result = mode === "sign-in" ? await signIn(email, password) : await signUp(email, password, name.trim());
      if (result.error) {
        setError(result.error);
        return;
      }
      if (result.verificationRequired) {
        setError("Account setup could not finish. Contact the administrator to check the sign-up settings.");
        return;
      }
      if (result.message) {
        setMessage(result.message);
        return;
      }
      router.replace(mode === "sign-up" ? "/studio" : safeNextPath(new URLSearchParams(window.location.search).get("next")));
    } catch {
      setError("Could not connect. Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell">
      <header className="auth-header">
        <Link className="brand-lockup" href="/" aria-label="Kelger home">
          <span className="brand-mark" aria-hidden="true"><BrandMark /></span>
          <span className="brand-kicker">KELGER</span>
        </Link>
        <Link className="nav-text-link" href="/">Back home</Link>
      </header>

      <section className="auth-main" id="main-content">
        <div className="auth-card">
          <p className="eyebrow">Account access</p>
          <h1>{mode === "sign-in" ? "Sign in" : "Create an account"}</h1>
          <p className="auth-copy">{mode === "sign-in" ? "Sign in to continue to your projects." : "Create an account to start modelling."}</p>

          {!backendEnabled ? (
            <Alert variant="destructive" className="border-destructive/40" role="alert">
              <AlertDescription className="text-red-600">{BACKEND_MISSING_ERROR} Set NEXT_PUBLIC_INSFORGE_URL and NEXT_PUBLIC_INSFORGE_ANON_KEY, then restart the app.</AlertDescription>
            </Alert>
          ) : <>
          <div className="auth-mode" role="group" aria-label="Account access mode">
            <Button type="button" size="sm" variant={mode === "sign-in" ? "dark" : "secondary"} disabled={submitting} onClick={() => { setMode("sign-in"); setError(null); setMessage(null); setInvalidField(null); }} aria-pressed={mode === "sign-in"}>Sign in</Button>
            <Button type="button" size="sm" variant={mode === "sign-up" ? "dark" : "secondary"} disabled={submitting} onClick={() => { setMode("sign-up"); setError(null); setMessage(null); setInvalidField(null); }} aria-pressed={mode === "sign-up"}>Create account</Button>
          </div>

          <form className="auth-form" noValidate onSubmit={handleSubmit}>
            {mode === "sign-up" ? <div className="auth-field">
              <Label htmlFor="auth-name">Name</Label>
              <Input id="auth-name" name="name" autoComplete="name" value={name} maxLength={80} required disabled={submitting} placeholder="Your name" aria-invalid={invalidField === "name"} aria-describedby={invalidField === "name" && error ? "auth-error" : undefined} onInvalid={() => setInvalidField("name")} onChange={event => { setName(event.target.value); setInvalidField(null); setError(null); }} />
            </div> : null}
            <div className="auth-field">
              <Label htmlFor="auth-email">Email</Label>
              <Input id="auth-email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} disabled={submitting} aria-invalid={credentialsInvalid || invalidField === "email"} aria-describedby={(credentialsInvalid || invalidField === "email") && error ? "auth-error" : undefined} onInvalid={() => setInvalidField("email")} value={email} onChange={(event) => { setEmail(event.target.value); setInvalidField(null); setError(null); }} placeholder="you@example.com" required />
            </div>
            <div className="auth-field">
              <Label htmlFor="auth-password">Password</Label>
              <Input id="auth-password" name="password" type="password" disabled={submitting} aria-invalid={credentialsInvalid || invalidField === "password"} onInvalid={() => setInvalidField("password")} autoComplete={mode === "sign-in" ? "current-password" : "new-password"} value={password} onChange={(event) => { setPassword(event.target.value); setInvalidField(null); setError(null); }} placeholder="Enter your password" minLength={mode === "sign-up" ? 8 : undefined} required aria-describedby={[mode === "sign-up" ? "password-requirements" : "", (credentialsInvalid || invalidField === "password") && error ? "auth-error" : ""].filter(Boolean).join(" ") || undefined} />
            </div>
            {mode === "sign-up" ? <div className="auth-field">
              <Label htmlFor="auth-confirm-password">Confirm password</Label>
              <Input id="auth-confirm-password" name="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} required disabled={submitting} placeholder="Re-enter your password" aria-invalid={invalidField === "confirm-password"} aria-describedby={invalidField === "confirm-password" && error ? "auth-error" : undefined} onInvalid={() => setInvalidField("confirm-password")} onChange={event => { setConfirmPassword(event.target.value); setInvalidField(null); setError(null); }} />
              <ul className="password-requirements" id="password-requirements">{PASSWORD_REQUIREMENTS.map((requirement) => <li className={requirement.test(password) ? "is-valid" : ""} key={requirement.id}><span aria-hidden="true" />{requirement.label}</li>)}</ul>
            </div> : null}
            {error ? <Alert id="auth-error" variant="destructive" className="border-destructive/40"><AlertDescription className="text-red-600">{error}</AlertDescription></Alert> : null}
            {message ? <p className="auth-message" role="status">{message}</p> : null}
            <Button className="w-full h-10" type="submit" variant="dark" disabled={submitting} aria-busy={submitting}>
              {submitting ? "Working…" : mode === "sign-in" ? "Sign in" : "Create account"}
            </Button>
          </form>
          </>}
        </div>
      </section>
    </main>
  );
}
