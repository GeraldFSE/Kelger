"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

import { useAuth } from "@/app/providers";
import { BrandMark } from "@/components/brand-mark";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { presenceAvatars, presenceColors, type PresenceAvatarId } from "@/lib/presence";

export function ProfileSettings() {
  const { user, signOut, updateProfile } = useAuth();
  const [name, setName] = useState(user?.name ?? "");
  const [avatar, setAvatar] = useState<PresenceAvatarId>(user?.avatar ?? "person");
  const [color, setColor] = useState(user?.color ?? presenceColors[0]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Add a display name before saving.");
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    const result = await updateProfile({ name: trimmedName, avatar, color });
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setMessage("Profile saved.");
  }

  async function handleSignOut() {
    const result = await signOut();
    if (result.error) setError(result.error);
  }

  if (!user) return null;

  return (
    <main className="profile-shell">
      <header className="profile-header">
        <Link className="brand-lockup" href="/studio" aria-label="Back to projects">
          <span className="brand-mark" aria-hidden="true"><BrandMark /></span>
          <span className="brand-kicker">NODAL</span>
        </Link>
        <div className="account-header-links">
          <Link className="nav-text-link" href="/account">Account</Link>
          <Link className="nav-text-link" href="/studio">Back to projects</Link>
        </div>
      </header>

      <section className="profile-main" id="main-content">
        <div className="profile-card">
          <div className="profile-heading">
            <div>
              <p className="eyebrow">Profile</p>
              <h1>Your presence</h1>
              <p>Choose the name, avatar, and cursor color other people see beside your work.</p>
            </div>
            <span className="profile-preview" style={{ backgroundColor: color }} aria-label={`Preview for ${name}`}>
              <PresenceAvatarGlyph avatar={avatar} />
            </span>
          </div>

          <form className="profile-form" onSubmit={handleSubmit}>
            <div className="profile-field">
              <label htmlFor="profile-name">Display name</label>
              <Input id="profile-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={48} required />
            </div>

            <div className="profile-account-row">
              <span className="profile-label">Email</span>
              <span>{user.email}</span>
            </div>

            <div className="profile-field">
              <span className="profile-label">Avatar</span>
              <div className="profile-avatar-grid" role="radiogroup" aria-label="Choose an avatar">
                {presenceAvatars.map((choice) => (
                  <Button key={choice.id} type="button" size="icon" variant="secondary" className={`profile-avatar-choice${avatar === choice.id ? " is-selected" : ""}`} onClick={() => setAvatar(choice.id)} aria-label={choice.label} aria-pressed={avatar === choice.id}>
                    <PresenceAvatarGlyph avatar={choice.id} />
                  </Button>
                ))}
              </div>
            </div>

            <div className="profile-field">
              <div className="profile-color-row">
                <span className="profile-label">Cursor color</span>
                <div className="profile-color-swatches" role="radiogroup" aria-label="Choose a cursor color">
                  {presenceColors.map((choice) => (
                    <Button key={choice} type="button" size="icon" variant="ghost" className={`profile-color-swatch${color.toLowerCase() === choice.toLowerCase() ? " is-selected" : ""}`} style={{ backgroundColor: choice }} onClick={() => setColor(choice)} aria-label={choice} aria-pressed={color.toLowerCase() === choice.toLowerCase()} />
                  ))}
                  <label className="profile-custom-color">
                    Custom
                    <input type="color" value={color} onChange={(event) => setColor(event.target.value)} aria-label="Choose a custom cursor color" />
                  </label>
                </div>
              </div>
            </div>

            {error ? <p className="profile-message" role="alert">{error}</p> : null}
            {message ? <p className="profile-message" role="status">{message}</p> : null}
            <div className="profile-actions">
              <Button type="button" variant="secondary" onClick={() => void handleSignOut()}>Sign out</Button>
              <Button type="submit" variant="dark" disabled={saving}>{saving ? "Saving…" : "Save changes"}</Button>
            </div>
          </form>
        </div>
      </section>
    </main>
  );
}
