"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { resetPasswordAction } from "@/app/actions/auth";
import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getPasswordValidationError, PASSWORD_REQUIREMENTS } from "@/lib/auth-validation";

export function ResetPasswordScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(token ? null : "This password reset link is missing or expired.");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const passwordError = getPasswordValidationError(password);
    if (passwordError) {
      setError(passwordError);
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }
    setSubmitting(true);
    const result = await resetPasswordAction(token, password);
    setSubmitting(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    router.replace("/sign-in?reset=success");
  }

  return (
    <main className="auth-shell">
      <header className="auth-header">
        <Link className="brand-lockup" href="/" aria-label="Kelger home">
          <span className="brand-mark" aria-hidden="true"><BrandMark /></span>
          <span className="brand-kicker">KELGER</span>
        </Link>
        <Link className="nav-text-link" href="/sign-in">Back to sign in</Link>
      </header>

      <section className="auth-main" id="main-content">
        <div className="auth-card">
          <p className="eyebrow">Account access</p>
          <h1>Set a new password</h1>
          <p className="auth-copy">Choose a new password for your Kelger account.</p>

          <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
            <div className="auth-field">
              <label htmlFor="reset-password">New password</label>
              <Input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required aria-describedby="reset-password-requirements" disabled={!token} />
              <ul className="password-requirements" id="reset-password-requirements">
                {PASSWORD_REQUIREMENTS.map((requirement) => <li className={requirement.test(password) ? "is-valid" : ""} key={requirement.id}><span aria-hidden="true" />{requirement.label}</li>)}
              </ul>
            </div>
            <div className="auth-field">
              <label htmlFor="reset-password-confirm">Confirm new password</label>
              <Input id="reset-password-confirm" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required disabled={!token} />
            </div>
            {error ? <p className="auth-message auth-message--error" role="alert">{error}</p> : null}
            <Button className="auth-submit" type="submit" variant="dark" disabled={!token || submitting}>{submitting ? "Saving…" : "Update password"}</Button>
          </form>
        </div>
      </section>
    </main>
  );
}
