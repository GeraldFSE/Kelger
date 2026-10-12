"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

import { sendPasswordResetEmailAction } from "@/app/actions/auth";
import { useAuth } from "@/app/providers";
import { BrandMark } from "@/components/brand-mark";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { UserMenu } from "@/components/site-nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getPresenceTextColor, presenceAvatars, presenceColors, type PresenceAvatarId } from "@/lib/presence";

function CursorPreview({ name, color }: { name: string; color: string }) {
  const previewName = name.trim() || "Your name";

  return (
    <div className="account-presence-preview-canvas" aria-label={`Cursor preview for ${previewName}`}>
      <span className="account-presence-preview-node account-presence-preview-node--one" />
      <span className="account-presence-preview-node account-presence-preview-node--two" />
      <div className="account-presence-preview-cursor" style={{ color }}>
        <svg viewBox="0 0 22 29" aria-hidden="true" focusable="false">
          <path d="M2 1 19.6 14.3l-7.3 1.6 4 8.5-3.4 1.5-4-8.5-5.7 5.6Z" fill="currentColor" stroke="#fff" strokeWidth="1.35" strokeLinejoin="round" />
        </svg>
        <span style={{ backgroundColor: color, color: getPresenceTextColor(color) }}>{previewName}</span>
      </div>
      <span className="account-presence-preview-grid-label">A collaborator’s view</span>
    </div>
  );
}

export function AccountSettings() {
  const { user, signOut, updateProfile } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [avatar, setAvatar] = useState<PresenceAvatarId>(user?.avatar ?? "person");
  const [color, setColor] = useState(user?.color ?? presenceColors[0]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [presenceMessage, setPresenceMessage] = useState<string | null>(null);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [presenceSaving, setPresenceSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const accountUser = user;

  if (!accountUser) return null;

  const hasPresenceChanges = name.trim() !== accountUser.name.trim()
    || avatar !== (accountUser.avatar ?? "person")
    || color.toLowerCase() !== (accountUser.color ?? presenceColors[0]).toLowerCase();

  async function handleResetEmail() {
    setMessage(null);
    setError(null);
    setSaving(true);
    const result = await sendPasswordResetEmailAction();
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setMessage(`Password reset instructions were sent to ${accountUser!.email}.`);
  }

  async function handlePresenceSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (presenceSaving || !hasPresenceChanges) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setPresenceError("Add a display name before saving.");
      return;
    }

    setPresenceSaving(true);
    setPresenceError(null);
    setPresenceMessage(null);
    const result = await updateProfile({ name: trimmedName, avatar, color });
    setPresenceSaving(false);
    if (result.error) {
      setPresenceError(result.error);
      return;
    }
    setName(trimmedName);
    setPresenceMessage("Presence settings saved.");
  }

  async function handleSignOut() {
    setSigningOut(true);
    const result = await signOut();
    if (result.error) {
      setSigningOut(false);
      setError(result.error);
    }
  }

  return (
    <main className="account-shell">
      <header className="account-header">
        <Link className="brand-lockup" href="/" aria-label="Kelger home">
          <span className="brand-mark" aria-hidden="true"><BrandMark /></span>
          <span className="brand-kicker">KELGER</span>
        </Link>
        <div className="account-header-links">
          <nav className="account-header-nav" aria-label="Main navigation">
            <Link className="nav-text-link" href="/studio">Projects</Link>
            <Link className="nav-text-link is-active" href="/account" aria-current="page">Account</Link>
            <Link className="nav-text-link" href="/admin">Admin</Link>
          </nav>
          <UserMenu />
        </div>
      </header>

      <section className="account-main" id="main-content">
        <div className="account-card">
          <div className="account-heading">
            <div>
              <p className="eyebrow">Account</p>
              <h1>Account settings</h1>
              <p>Manage how you sign in to Kelger.</p>
            </div>
          </div>

          <div className="account-section">
            <div className="account-section-heading">
              <div>
                <h2>Sign-in details</h2>
                <p>Your email is used to access your account.</p>
              </div>
              <span className="account-mode-label">InsForge</span>
            </div>
            <div className="account-detail-row">
              <span>Email</span>
              <strong>{accountUser.email}</strong>
            </div>
            <div className="account-detail-row">
              <span>Account type</span>
              <strong>Online account</strong>
            </div>
          </div>

          <div className="account-section account-presence-section">
            <div className="account-section-heading">
              <div>
                <h2>How collaborators see you</h2>
                <p>Set the identity shown beside your cursor and in the connected people list.</p>
              </div>
            </div>

            <div className="account-presence-layout">
              <form className="account-presence-form" onSubmit={(event) => void handlePresenceSubmit(event)}>
                <div className="account-field">
                  <label htmlFor="account-display-name">Display name</label>
                  <Input id="account-display-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={48} required />
                </div>

                <div className="account-field">
                  <span className="account-field-label">Avatar</span>
                  <div className="account-avatar-grid" role="radiogroup" aria-label="Choose an avatar">
                    {presenceAvatars.map((choice) => (
                      <Button key={choice.id} type="button" size="icon" variant="secondary" className={`account-avatar-choice${avatar === choice.id ? " is-selected" : ""}`} onClick={() => setAvatar(choice.id)} aria-label={choice.label} aria-pressed={avatar === choice.id}>
                        <PresenceAvatarGlyph avatar={choice.id} />
                      </Button>
                    ))}
                  </div>
                </div>

                <div className="account-field">
                  <span className="account-field-label">Cursor color</span>
                  <div className="account-color-row">
                    <div className="account-color-swatches" role="radiogroup" aria-label="Choose a cursor color">
                      {presenceColors.map((choice) => (
                        <Button key={choice} type="button" size="icon" variant="ghost" className={`account-color-swatch${color.toLowerCase() === choice.toLowerCase() ? " is-selected" : ""}`} style={{ backgroundColor: choice }} onClick={() => setColor(choice)} aria-label={choice} aria-pressed={color.toLowerCase() === choice.toLowerCase()} />
                      ))}
                    </div>
                    <label className="account-custom-color">
                      <span>Custom</span>
                      <Input type="color" value={color} onChange={(event) => setColor(event.target.value)} aria-label="Choose a custom cursor color" />
                    </label>
                  </div>
                </div>

                {presenceError ? <p className="account-message account-message--error" role="alert">{presenceError}</p> : null}
                {presenceMessage ? <p className="account-message" role="status">{presenceMessage}</p> : null}
                <div className="account-presence-actions">
                  <Button type="submit" variant="dark" disabled={presenceSaving || !hasPresenceChanges}>{presenceSaving ? "Saving…" : "Save presence"}</Button>
                </div>
              </form>

              <aside className="account-presence-preview" aria-label="Collaborator cursor preview">
                <div className="account-presence-preview-heading">
                  <span>Preview</span>
                  <strong>Seen on the canvas</strong>
                </div>
                <CursorPreview name={name} color={color} />
              </aside>
            </div>
          </div>

          <div className="account-section">
            <div className="account-section-heading">
              <div>
                <h2>Password</h2>
                <p>Request a secure reset link by email.</p>
              </div>
            </div>

            <Button type="button" variant="secondary" onClick={() => void handleResetEmail()} disabled={saving}>
              {saving ? "Sending…" : "Email me a reset link"}
            </Button>
          </div>

          {error ? <p className="account-message account-message--error" role="alert">{error}</p> : null}
          {message ? <p className="account-message" role="status">{message}</p> : null}

          <div className="account-actions">
            <Button type="button" variant="secondary" onClick={() => void handleSignOut()} disabled={signingOut}>{signingOut ? "Signing out…" : "Sign out"}</Button>
          </div>
          <p className="account-footnote">Your presence settings apply to every project you join.</p>
        </div>
      </section>
    </main>
  );
}
