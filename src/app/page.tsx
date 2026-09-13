import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, BookOpen, ChevronRight, CircleDot, GitBranch, MessageCircle, UsersRound } from "lucide-react";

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

function TrackCard({
  icon,
  number,
  title,
  description,
  href,
}: {
  icon: ReactNode;
  number: string;
  title: string;
  description: string;
  href: string;
}) {
  return (
    <article className="track-card">
      <div className="track-card-top">
        <span className="track-number">{number}</span>
        <span className="track-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      <a className="t-learn track-link" href={href}>
        <span>View the setup</span>
        <span className="t-learn-chevron" aria-hidden="true">
          <svg viewBox="0 0 16 16" width="16" height="16">
            <path className="t-learn-arm t-learn-arm-top" d="M6 4L10 8" />
            <path className="t-learn-arm t-learn-arm-bot" d="M10 8L6 12" />
          </svg>
        </span>
      </a>
    </article>
  );
}

export default function LandingPage() {
  return (
    <div className="landing-shell">
      <SiteNav />
      <main id="main-content">
        <section className="landing-hero page-section">
          <div className="hero-copy t-stagger is-shown">
            <h1 className="t-stagger-line t-stagger-line--2">Learn systems by making them visible.</h1>
            <p className="hero-lede t-stagger-line t-stagger-line--2">
              Nodal is exploring whether integrating model-aware AI adds value during Systems Thinking and System Dynamics modelling.
            </p>
            <div className="hero-actions t-stagger-line t-stagger-line--2">
              <Button asChild size="lg" variant="dark">
                <Link className="hero-primary-cta" href="/studio">
                  Open studio <ArrowUpRight size={17} />
                </Link>
              </Button>
              <a className="text-action" href="#research">
                See the research <ChevronRight size={16} />
              </a>
            </div>
            <div className="hero-note t-stagger-line t-stagger-line--2">
              <CircleDot size={14} />
              A research prototype for learning and practising Systems Thinking
            </div>
          </div>
          <HeroSystemMap />
        </section>

        <section className="signal-strip page-section" aria-label="Project summary">
          <div>
            <span className="signal-strip-label">The question</span>
            <strong>Does AI integration add value?</strong>
          </div>
          <div>
            <span className="signal-strip-label">The medium</span>
            <strong>A CLD + SFD model canvas</strong>
          </div>
          <div>
            <span className="signal-strip-label">The comparison</span>
            <strong>Same task, three access levels</strong>
          </div>
        </section>

        <section className="research-section page-section" id="research">
          <div className="section-heading">
            <span className="eyebrow">One study</span>
            <h2>The question is how much integration helps.</h2>
            <p>
              Simfella keeps the modelling task, collaborative editor, validation, simulation, instructions, and time allowance consistent while changing how AI is available to the learner.
            </p>
            <p>
              We compare no AI, ChatGPT in a separate window, and an integrated assistant that receives structured model context and can highlight relevant nodes or links. We measure model quality, sensitivity and delay reasoning, error correction, transfer, cognitive load, and trust without claiming an outcome in advance.
            </p>
          </div>
          <div className="bridge-diagram" aria-label="The learner and model inform one another">
            <div className="bridge-circle bridge-circle-learner">
              <UsersRound size={21} />
              <span>Learner</span>
              <small>knowledge · intent · struggle</small>
            </div>
            <div className="bridge-line" aria-hidden="true">
              <span />
              <span />
            </div>
            <div className="bridge-circle bridge-circle-model">
              <GitBranch size={21} />
              <span>Model</span>
              <small>structure · behaviour · revision</small>
            </div>
          </div>
        </section>

        <section className="tracks-section page-section" id="tracks">
          <div className="section-heading compact">
            <span className="eyebrow">The three conditions</span>
            <h2>One task. Three ways to work.</h2>
          </div>
          <div className="tracks-grid">
            <TrackCard
              number="01"
              icon={<CircleDot size={22} />}
              title="No AI"
              description="The control condition: the collaborative editor, validation, and SFD simulation without AI support."
              href="#research"
            />
            <TrackCard
              number="02"
              icon={<MessageCircle size={22} />}
              title="External AI"
              description="The same Simfella task alongside ordinary ChatGPT in a separate window, without model files or screenshots in the pilot."
              href="#research"
            />
            <TrackCard
              number="03"
              icon={<GitBranch size={22} />}
              title="Integrated AI"
              description="A model-aware assistant receives live structured context, offers one guided step at a time, and highlights relevant graph elements."
              href="/studio"
            />
          </div>
        </section>

        <section className="studio-cta page-section">
          <div className="studio-cta-copy">
            <span className="eyebrow eyebrow-light">The working prototype</span>
            <h2>Build the loop yourself.</h2>
            <p>Open Studio to create a model, invite a collaborator, and experience the research instrument behind the comparison.</p>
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
        <span>Nodal · Systems Thinking education</span>
        <span>Research prototype · 2026</span>
      </footer>
    </div>
  );
}
