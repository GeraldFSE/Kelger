"use client";

import { ArrowRight, Circle, CircleAlert, Cloud, LoaderCircle, Sparkles, Square } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import type { GuideResponse, GuideTrigger } from "@/lib/guide";
import { cn } from "@/lib/utils";

export type GuideTurn =
  | { id: string; role: "learner"; kind: "question" | "step" | "simulation"; text: string; at: string }
  | { id: string; role: "guide"; text: string; highlightNames: string[]; source: GuideResponse["source"]; model: string; at: string };

type AssistantPanelProps = {
  thread: GuideTurn[];
  loading: boolean;
  error: string;
  onRequest: (options: { trigger: GuideTrigger; question?: string }) => void;
  /** All live nodes, used to name arrow endpoints. */
  nodes: GraphNode[];
  highlightedNodes: GraphNode[];
  highlightedEdges: GraphEdge[];
  onFocusHighlight: () => void;
  onClearHighlight: () => void;
};

/**
 * The Guide panel: a short `role="log"` thread built from shadcn primitives
 * (Card, ScrollArea, Alert, Badge, Skeleton, Label, Textarea, Button, Kbd) in
 * the monochrome palette. Learner turns sit right with a thin border; guide
 * turns sit left with the black rule and a "Looking at" line.
 */
export function AssistantPanel({ thread, loading, error, onRequest, nodes, highlightedNodes, highlightedEdges, onFocusHighlight, onClearHighlight }: AssistantPanelProps) {
  const [question, setQuestion] = useState("");
  const viewportRef = useRef<HTMLDivElement>(null);
  const hasHighlight = highlightedNodes.length > 0 || highlightedEdges.length > 0;

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollTop = viewport.scrollHeight;
  }, [thread.length, loading, error]);

  function submitQuestion() {
    const nextQuestion = question.trim();
    if (!nextQuestion || loading) return;
    onRequest({ trigger: "request", question: nextQuestion });
    setQuestion("");
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5" data-testid="assistant-panel">
      <div className="shrink-0">
        <span className="eyebrow">Integrated guide</span>
        <h2 className="mt-1.5 font-display text-[1.2rem] font-semibold leading-tight tracking-[-0.02em]">One step at a time.</h2>
      </div>

      <ScrollArea
        className="min-h-[7rem] flex-1 rounded-[10px]"
        viewportRef={viewportRef}
        viewportProps={{ role: "log", "aria-live": "polite", "aria-relevant": "additions", "aria-label": "Guide conversation", className: "pr-2" }}
      >
        <div className="flex flex-col gap-2.5">
          {!thread.length ? (
            <Card className="border-l-2 border-l-ink bg-[#f7f7f7]">
              <CardHeader className="p-3.5">
                <CardTitle className="text-[0.92rem] font-medium">Ask about a variable, arrow, feedback loop, or simulation result.</CardTitle>
                <CardDescription className="text-[0.78rem]">The guide reads the current model and gives one step at a time.</CardDescription>
                <span className="mt-1 font-utility text-[0.58rem] text-ink">Nothing is sent until you ask.</span>
              </CardHeader>
            </Card>
          ) : null}

          {thread.map((turn) => turn.role === "learner" ? (
            <Card key={turn.id} className={cn("ml-5 shadow-none", turn.kind !== "question" && "border-dashed")} data-turn="learner">
              <CardContent className="grid gap-1 p-3">
                <TurnRole>{turn.kind === "question" ? "You asked" : "You"}</TurnRole>
                <p className={cn("m-0 text-[0.82rem] leading-relaxed", turn.kind !== "question" && "text-[0.76rem] text-ink-soft")}>{turn.text}</p>
              </CardContent>
            </Card>
          ) : (
            <Card key={turn.id} className="mr-5 rounded-l-none border-l-2 border-l-ink bg-[#f7f7f7] shadow-none" data-turn="guide">
              <CardContent className="grid gap-1 p-3">
                <TurnRole><Sparkles size={11} aria-hidden="true" /> Guide</TurnRole>
                <p className="m-0 font-display text-[0.82rem] font-medium leading-relaxed tracking-[-0.02em]">{turn.text}</p>
                {turn.highlightNames.length ? <span className="font-utility text-[0.6rem] leading-snug text-ink-soft">Looking at {turn.highlightNames.join(", ")}</span> : null}
              </CardContent>
            </Card>
          ))}

          {loading ? (
            <Card className="mr-5 rounded-l-none border-l-2 border-l-ink bg-[#f7f7f7] shadow-none" role="status" aria-label="Reading the current model">
              <CardContent className="grid gap-2 p-3">
                <TurnRole><LoaderCircle className="spin-icon" size={11} aria-hidden="true" /> Reading the current model…</TurnRole>
                <Skeleton className="h-3 w-11/12" />
                <Skeleton className="h-3 w-3/4" />
              </CardContent>
            </Card>
          ) : null}

          {error ? (
            <Alert variant="destructive" className="mr-5">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>Guide unavailable</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      </ScrollArea>

      {hasHighlight ? (
        <div className="shrink-0 border-t border-mist pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-utility text-[0.6rem] uppercase tracking-[0.12em] text-ink-soft">Looking at</span>
            <div className="flex gap-0.5">
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[0.72rem]" onClick={onFocusHighlight}>Focus</Button>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[0.72rem]" onClick={onClearHighlight}>Clear</Button>
            </div>
          </div>
          <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0" aria-label="Highlighted model elements">
            {highlightedNodes.map((node) => (
              <li key={node.id}>
                <HighlightChip icon={<NodeGlyph kind={node.kind} />} kind={node.kind}>{cleanLabel(node.label)}</HighlightChip>
              </li>
            ))}
            {highlightedEdges.map((edge) => (
              <li key={edge.id}>
                <HighlightChip icon={<ArrowRight size={11} strokeWidth={1.8} aria-hidden="true" />} kind={edge.kind === "flow" ? "flow" : "link"}>{edgeName(edge, nodes)}</HighlightChip>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex shrink-0 flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => onRequest({ trigger: "request" })} disabled={loading}>{thread.length ? "Next step" : "Ask for a step"}</Button>
      </div>

      <div className="grid shrink-0 gap-1.5">
        <Label htmlFor="guide-question">Ask the guide</Label>
        <Textarea
          id="guide-question"
          rows={2}
          className="min-h-0 text-[0.78rem]"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submitQuestion(); } }}
          placeholder="What happens if the delay gets longer?"
          disabled={loading}
          aria-describedby="guide-question-hint"
        />
        <div className="flex items-center gap-2.5">
          <Button size="sm" onClick={submitQuestion} disabled={loading || !question.trim()}>Send</Button>
          <span className="text-[0.68rem] text-ink-soft" id="guide-question-hint"><Kbd className="tooltip-kbd">⌘ Enter</Kbd> to send</span>
        </div>
      </div>

      <p className="m-0 flex shrink-0 items-start gap-1.5 font-utility text-[0.57rem] leading-relaxed text-[#a3a3a3]">
        <span aria-hidden="true" className="text-ink">✦</span>
        The guide reads the current model and your recent messages, responds only when you ask or run a simulation, and never edits the model.
      </p>
    </div>
  );
}

function cleanLabel(label: string) {
  return label.replace(/\s+/g, " ").trim();
}

/** Arrows are named by their endpoints ("Inventory → Order rate", with the sign for causal links) so a chip reads without the canvas. */
export function edgeName(edge: GraphEdge, nodes: GraphNode[]) {
  const name = (id: string) => cleanLabel(nodes.find((node) => node.id === id)?.label ?? "");
  const from = name(edge.from);
  const to = name(edge.to);
  const own = edge.label?.trim();
  if (edge.kind === "flow") return own || (from && to ? `${from} → ${to}` : "a flow");
  const sign = edge.polarity ? ` ${edge.polarity}` : "";
  return from && to ? `${from} → ${to}${sign}` : own || "an arrow";
}

function NodeGlyph({ kind }: { kind: GraphNode["kind"] }) {
  const common = { size: 11, strokeWidth: 1.8, "aria-hidden": true as const };
  if (kind === "stock") return <Square {...common} />;
  if (kind === "cloud") return <Cloud {...common} />;
  return <Circle {...common} />;
}

function HighlightChip({ icon, kind, children }: { icon: ReactNode; kind: string; children: ReactNode }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-mist bg-panel py-0.5 pl-2 pr-2.5 font-interface text-[0.72rem] font-medium text-ink" data-kind={kind}>
      <span className="text-ink-soft">{icon}</span>
      <span className="truncate">{children}</span>
    </span>
  );
}

function TurnRole({ children }: { children: ReactNode }) {
  return <span className="flex items-center gap-1.5 font-utility text-[0.58rem] uppercase tracking-[0.12em] text-ink-soft">{children}</span>;
}
