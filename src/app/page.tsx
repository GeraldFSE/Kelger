import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, BookOpen, BrainCircuit, ChevronRight, CircleDot, GitBranch, UsersRound } from "lucide-react";

import { SiteNav } from "@/components/site-nav";
import { Button } from "@/components/ui/button";

function HeroSystemMap() {
  return (
    <div className="hero-system-map" aria-label="A simple systems map showing learning, modelling, and feedback">
      <div className="map-label map-label-top">learner</div>
      <div className="map-label map-label-right">model</div>
      <div className="map-label map-label-bottom">feedback</div>
      <svg viewBox="0 0 560 440" role="img" aria-hidden="true">
        <defs>
          <linearGradient id="hero-line" x1="0" x2="1">
            <stop offset="0" stopColor="#111111" />
            <stop offset="1" stopColor="#777777" />
          </linearGradient>
          <marker id="hero-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0,0 L8,4 L0,8 z" fill="#111111" />
          </marker>
        </defs>
        <path className="hero-loop" d="M170 98 C330 8, 474 82, 430 220 C395 330, 203 366, 135 242 C106 188, 116 132, 170 98" fill="none" stroke="url(#hero-line)" strokeWidth="3" markerEnd="url(#hero-arrow)" />
        <path className="hero-link" d="M192 136 L333 185" fill="none" stroke="#111111" strokeWidth="1.5" strokeDasharray="5 7" markerEnd="url(#hero-arrow)" />
        <path className="hero-link" d="M342 236 L220 298" fill="none" stroke="#111111" strokeWidth="1.5" strokeDasharray="5 7" markerEnd="url(#hero-arrow)" />
        <circle className="hero-node hero-node-one" cx="155" cy="110" r="45" />
        <circle className="hero-node hero-node-two" cx="378" cy="205" r="55" />
        <circle className="hero-node hero-node-three" cx="180" cy="325" r="38" />
        <text x="155" y="106" textAnchor="middle">ask</text>
        <text x="155" y="124" textAnchor="middle">a question</text>
        <text x="378" y="201" textAnchor="middle">make the</text>
        <text x="378" y="219" textAnchor="middle">model visible</text>
        <text x="180" y="322" textAnchor="middle">revise</text>
        <text x="180" y="340" textAnchor="middle">your thinking</text>
        <text className="hero-r-label" x="478" y="94">R</text>
        <text className="hero-r-copy" x="478" y="114">learning loop</text>
      </svg>
      <div className="map-caption">A loop worth returning to</div>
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
        <span>Explore the track</span>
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
            <div className="eyebrow t-stagger-line t-stagger-line--1">
              <span className="eyebrow-dot" />
              Systems Thinking research studio
            </div>
            <h1 className="t-stagger-line t-stagger-line--2">Learn systems by making them visible.</h1>
            <p className="hero-lede t-stagger-line t-stagger-line--2">
              Nodal is exploring whether an AI that understands a learner&apos;s model can choose better moments and better levels of support for Systems Thinking.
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
            <strong>When should an AI intervene?</strong>
          </div>
          <div>
            <span className="signal-strip-label">The medium</span>
            <strong>A CLD + SFD model canvas</strong>
          </div>
          <div>
            <span className="signal-strip-label">The posture</span>
            <strong>Support without replacing reasoning</strong>
          </div>
        </section>

        <section className="research-section page-section" id="research">
          <div className="section-heading">
            <span className="eyebrow">One programme, two lenses</span>
            <h2>Conversation and canvas belong in the same loop.</h2>
            <p>
              One project studies how an AI tutor can adapt its scaffolding to a learner. Team 2 studies how a modelling environment can use the live graph and task history to decide when a learner needs help. Together, they point toward a learning environment that understands both the person and the model.
            </p>
            <p>
              The Team 2 comparison keeps the task, editor, diagnostics, instructions, and time allowance the same while varying support: conventional, reactive after an explicit request, or autonomous context-aware intervention. We are testing model quality, Systems Thinking reasoning, independent recovery, transfer, reliance, and whether interventions were warranted—not claiming an outcome in advance.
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
            <span className="eyebrow">The two tracks</span>
            <h2>Two ways to make support more intelligent.</h2>
          </div>
          <div className="tracks-grid">
            <TrackCard
              number="01"
              icon={<BrainCircuit size={22} />}
              title="Adaptive Socratic tutor"
              description="A learner-aware tutor adjusts the amount of scaffolding as understanding develops, moving from foundational explanations toward more open questions."
              href="#research"
            />
            <TrackCard
              number="02"
              icon={<GitBranch size={22} />}
              title="Context-aware modelling"
              description="A graph-aware intervention policy reads the evolving model and project history to decide whether to observe, prompt, hint, explain, or offer a specific correction."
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
