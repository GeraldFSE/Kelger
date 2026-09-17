import Link from "next/link";
import { ArrowUpRight, BookOpen } from "lucide-react";

import { SiteNav } from "@/components/site-nav";
import { Button } from "@/components/ui/button";

function HeroSystemMap() {
  return (
    <div className="hero-system-map" aria-label="A shared project canvas with three collaborators editing a systems model">
      <div className="hero-canvas-toolbar" aria-hidden="true">
        <span className="hero-canvas-toolbar-title"><span className="hero-canvas-status" />Shared project</span>
        <span>3 collaborators</span>
      </div>
      <svg viewBox="0 0 560 400" role="img" aria-hidden="true">
        <defs>
          <marker id="hero-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#737373" />
          </marker>
        </defs>
        <g className="hero-graph-links">
          <path d="M179 126 C211 126 208 204 237 204" markerEnd="url(#hero-arrow)" />
          <path d="M357 204 C385 204 381 126 399 126" markerEnd="url(#hero-arrow)" />
          <path d="M456 149 C467 190 462 276 357 321" markerEnd="url(#hero-arrow)" />
          <path d="M237 321 C192 308 180 212 179 149" markerEnd="url(#hero-arrow)" />
        </g>
        <g className="hero-graph-node hero-graph-node--demand">
          <rect x="67" y="105" width="112" height="43" rx="10" />
          <text className="hero-graph-node-type" x="81" y="120">VARIABLE</text>
          <text className="hero-graph-node-label" x="81" y="137">Demand</text>
        </g>
        <g className="hero-graph-node hero-graph-node--orders">
          <rect x="237" y="182" width="120" height="43" rx="10" />
          <text className="hero-graph-node-type" x="251" y="197">FLOW</text>
          <text className="hero-graph-node-label" x="251" y="214">Order rate</text>
        </g>
        <g className="hero-graph-node hero-graph-node--inventory">
          <rect x="399" y="105" width="114" height="43" rx="10" />
          <text className="hero-graph-node-type" x="413" y="120">STOCK</text>
          <text className="hero-graph-node-label" x="413" y="137">Inventory</text>
        </g>
        <g className="hero-graph-node hero-graph-node--delay">
          <rect x="237" y="299" width="120" height="43" rx="10" />
          <text className="hero-graph-node-type" x="251" y="314">PARAMETER</text>
          <text className="hero-graph-node-label" x="251" y="331">Delivery delay</text>
        </g>
        <g className="hero-cursor hero-cursor--one" transform="translate(119 65) rotate(-7)">
          <path className="hero-cursor-pointer" d="M2 2 3 25 9 18 15 28 19 25 13 15 24 15Z" />
          <rect className="hero-cursor-tag" x="20" y="18" width="48" height="20" rx="4" />
          <text x="44" y="31" textAnchor="middle">Maya</text>
        </g>
        <g className="hero-cursor hero-cursor--two" transform="translate(337 159) rotate(5)">
          <path className="hero-cursor-pointer" d="M2 2 3 25 9 18 15 28 19 25 13 15 24 15Z" />
          <rect className="hero-cursor-tag" x="20" y="18" width="39" height="20" rx="4" />
          <text x="39.5" y="31" textAnchor="middle">You</text>
        </g>
        <g className="hero-cursor hero-cursor--three" transform="translate(430 258) rotate(-4)">
          <path className="hero-cursor-pointer" d="M2 2 3 25 9 18 15 28 19 25 13 15 24 15Z" />
          <rect className="hero-cursor-tag" x="20" y="18" width="46" height="20" rx="4" />
          <text x="43" y="31" textAnchor="middle">Sam</text>
        </g>
      </svg>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="landing-shell">
      <SiteNav />
      <main id="main-content">
        <section className="landing-hero page-section">
          <div className="hero-copy t-stagger is-shown">
            <h1 className="t-stagger-line t-stagger-line--2">Collaborative Vensim for systems thinkers.</h1>
            <p className="hero-lede t-stagger-line t-stagger-line--2">
              Build, share, and simulate System Dynamics models together in one visual workspace.
            </p>
            <div className="hero-actions t-stagger-line t-stagger-line--2">
              <Button asChild size="lg" variant="dark">
                <Link className="hero-primary-cta" href="/studio">
                  Open studio <ArrowUpRight size={17} />
                </Link>
              </Button>
            </div>
          </div>
          <HeroSystemMap />
        </section>

        <section className="studio-cta page-section">
          <div className="studio-cta-copy">
            <span className="eyebrow eyebrow-light">Collaborative modelling</span>
            <h2>Build the loop together.</h2>
            <p>Create a model, invite collaborators, and see how structure changes behaviour.</p>
          </div>
          <div className="studio-cta-action">
            <BookOpen size={30} strokeWidth={1.5} />
            <Button asChild size="lg" variant="secondary">
              <Link href="/studio">
                Enter Studio <ArrowUpRight size={17} />
              </Link>
            </Button>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <span>Kelger · Collaborative System Dynamics</span>
        <span>Build together · simulate clearly</span>
      </footer>
    </div>
  );
}
