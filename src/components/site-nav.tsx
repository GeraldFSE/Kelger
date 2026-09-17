"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, FolderOpen, Home, LogOut, Shield, UserRound } from "lucide-react";

import { useAuth } from "@/app/providers";
import { useAdminAccess } from "@/lib/admin-access";
import { BrandMark } from "@/components/brand-mark";
import { PresenceAvatarGlyph } from "@/components/presence-avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type SiteNavProps = {
  studio?: boolean;
};

export function UserMenu() {
  const { user, signOut } = useAuth();
  const isAdmin = useAdminAccess();

  if (!user) return null;

  async function handleSignOut() {
    await signOut();
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="user-menu-trigger" aria-label={`Open account menu for ${user.name}`}>
          <span className="user-menu-avatar" style={{ backgroundColor: user.color }} aria-hidden="true">
            <PresenceAvatarGlyph avatar={user.avatar} />
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="user-menu-content" aria-label="Account menu">
        <DropdownMenuLabel className="user-menu-label">
          <strong>{user.name}</strong>
          <span>{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link href="/"><Home aria-hidden="true" size={15} strokeWidth={1.8} />Landing page</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/studio"><FolderOpen aria-hidden="true" size={15} strokeWidth={1.8} />Projects</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/account"><UserRound aria-hidden="true" size={15} strokeWidth={1.8} />Account</Link></DropdownMenuItem>
        {isAdmin ? <DropdownMenuItem asChild><Link href="/admin/analytics"><BarChart3 aria-hidden="true" size={15} strokeWidth={1.8} />Study analytics</Link></DropdownMenuItem> : null}
        {isAdmin ? <DropdownMenuItem asChild><Link href="/admin"><Shield aria-hidden="true" size={15} strokeWidth={1.8} />Admin</Link></DropdownMenuItem> : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void handleSignOut()}><LogOut aria-hidden="true" size={15} strokeWidth={1.8} />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SiteNav({ studio = false }: SiteNavProps) {
  const { user } = useAuth();
  const pathname = usePathname();

  return (
    <header className={`site-nav${studio ? " studio-nav" : ""}`}>
      <div className="site-nav-main">
        <Link className="brand-lockup" href="/" aria-label="Kelger home">
          <span className="brand-mark" aria-hidden="true">
            <BrandMark />
          </span>
          <span className="brand-kicker">KELGER</span>
        </Link>

        <nav className="site-nav-links" aria-label={studio ? "Project navigation" : "Site navigation"}>
          {studio ? (
            <>
              <Link className={pathname.startsWith("/studio") ? "is-active" : undefined} href="/studio">Projects</Link>
            </>
          ) : (
            <>
              <a className="is-active" href="#main-content">Overview</a>
              <Link href="/studio">Studio</Link>
            </>
          )}
        </nav>

        {studio ? (
          <div className="site-nav-actions studio-nav-actions">
            <UserMenu />
          </div>
        ) : user ? (
          <div className="site-nav-actions">
            <UserMenu />
          </div>
        ) : (
          <nav className="site-nav-actions" aria-label="Account navigation">
            <Link className="nav-text-link" href="/sign-in">
              Sign in
            </Link>
            <Button asChild size="sm" variant="dark">
              <Link className="nav-primary-cta" href="/studio">
                Open studio
              </Link>
            </Button>
          </nav>
        )}
      </div>

    </header>
  );
}
