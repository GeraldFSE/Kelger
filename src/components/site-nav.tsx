import Link from "next/link";

import { BrandMark } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";

type SiteNavProps = {
  studio?: boolean;
};

export function SiteNav({ studio = false }: SiteNavProps) {
  return (
    <header className={`site-nav${studio ? " studio-nav" : ""}`}>
      <div className="site-nav-main">
        <Link className="brand-lockup" href={studio ? "/studio" : "/"} aria-label="Nodal home">
          <span className="brand-mark" aria-hidden="true">
            <BrandMark />
          </span>
          <span className="brand-kicker">NODAL</span>
        </Link>

        <span className="site-nav-context">{studio ? "Projects" : "Research"}</span>

        {studio ? (
          <div className="site-nav-actions studio-nav-actions">
            <Link className="nav-text-link" href="/account">
              Account
            </Link>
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

      <div className="site-nav-subnav">
        <nav aria-label={studio ? "Project navigation" : "Research navigation"}>
          {studio ? (
            <>
              <Link className="is-active" href="/studio">Projects</Link>
              <Link href="/#research">Research</Link>
            </>
          ) : (
            <>
              <a className="is-active" href="#main-content">Overview</a>
              <a href="#research">Research</a>
              <a href="#tracks">The two tracks</a>
            </>
          )}
        </nav>
        <span className="site-nav-subnav-status">{studio ? "Private by default" : "Learning through modelling"}</span>
      </div>
    </header>
  );
}
