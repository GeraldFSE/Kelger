"use client";

import { ArrowDown, ArrowRight, ArrowUp, Circle, CircleAlert, Cloud, History, LoaderCircle, Plus, Sparkles, Square, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { MAX_ASSISTANT_TURNS } from "@/lib/assistant-history";
import { CONTEXT_BUDGET, measureGuideContext } from "@/lib/assistant-context";
import { diagnoseModel } from "@/lib/model-diagnostics";
import { useAssistanceStatus } from "@/lib/assistance-status";
import type { AssistantTurn } from "@/lib/assistant-history";
import { activeNodeMention } from "@/lib/assistant-mentions";
import type { GraphEdge, GraphNode } from "@/lib/demo-model";
import { normalizeGuideRequest, MAX_QUESTION_LENGTH, type GuideRequest, type GuideTrigger } from "@/lib/guide";

export type GuideTurn = AssistantTurn;

type AssistantPanelProps = {
  thread: GuideTurn[];
  contextRequest?: GuideRequest;
  loading: boolean;
  onDeleteChat: (id?: string) => Promise<void>;
  compacting?: boolean;
  historyReady?: boolean;
  error: string;
  onRequest: (options: { trigger: GuideTrigger; question?: string; contextNodeIds?: string[] }) => void;
  /** All live nodes, used to name arrow endpoints. */
  nodes: GraphNode[];
  highlightedNodes: GraphNode[];
  highlightedEdges: GraphEdge[];
  onFocusHighlight: () => void;
  onClearHighlight: () => void;
  onRemoveHighlight: (id: string, kind: "node" | "edge") => void;
};

/**
 * A bounded assistant conversation composed from the local shadcn primitives.
 * The thread follows the live edge only while the reader is there; older
 * messages stay put and expose a jump action when a new response arrives.
 */
export function AssistantPanel({ thread, contextRequest, loading: requestLoading, onDeleteChat, compacting = false, historyReady = true, error, onRequest, nodes, highlightedNodes, highlightedEdges, onRemoveHighlight }: AssistantPanelProps) {
  const [deletion, setDeletion] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const loading = requestLoading || deleting;
  const [deleteError, setDeleteError] = useState("");
  const deleteButton = (id: string) => <Button size="sm" variant="ghost" disabled={loading || deleting || !historyReady} aria-label="Delete message" className="text-xs text-ink-soft" onClick={() => { setDeleteError(""); setDeletion(id); }}>Delete</Button>;
  const statusText = compacting ? "Optimizing the conversation" : "Assistant is reading the model";
  const assistance = useAssistanceStatus();
  const [question, setQuestion] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [historyLimit, setHistoryLimit] = useState(50);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<ReturnType<typeof activeNodeMention>>(null);
  const [activeOption, setActiveOption] = useState(0);
  const [contextIds, setContextIds] = useState<string[]>([]);
  const contextNodes = nodes.filter((node) => contextIds.includes(node.id));
  const options = nodes.filter((node) => !contextIds.includes(node.id) && !highlightedNodes.some((highlighted) => highlighted.id === node.id) && cleanLabel(node.label).toLowerCase().includes((mention?.query ?? "").toLowerCase()));
  const optionIndex = Math.min(activeOption, Math.max(0, options.length - 1));
  const request = contextRequest ? normalizeGuideRequest({ ...contextRequest, question, contextNodeIds: contextIds }) : null;
  const usage = request ? measureGuideContext(request, diagnoseModel(request.nodes, request.edges)) : null;
  const historyMatches = thread.filter(turn => turn.text.toLowerCase().includes(historySearch.trim().toLowerCase()));
  const visibleThread = historyOpen ? historyMatches.slice(-historyLimit) : thread.slice(-MAX_ASSISTANT_TURNS);

  function updateMention(text: string, caret: number) {
    setMention(activeNodeMention(text, caret));
    setActiveOption(0);
  }

  function attachNode(node: GraphNode) {
    if (!mention || contextNodes.length >= 8) return;
    const caret = mention.start;
    setQuestion(question.slice(0, mention.start) + question.slice(mention.end));
    setContextIds([...contextNodes.map((item) => item.id), node.id]);
    setMention(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(caret, caret);
    });
  }

  function openNodePicker() {
    const input = inputRef.current;
    if (!input || loading || !assistance.enabled) return;
    const caret = input.selectionStart;
    const existing = activeNodeMention(question, caret);
    if (existing) {
      setMention(existing);
      setActiveOption(0);
      input.focus();
      return;
    }
    const prefix = question.slice(0, caret);
    const insertion = prefix && !/\s$/.test(prefix) ? " @" : "@";
    const nextQuestion = prefix + insertion + question.slice(caret);
    const nextCaret = caret + insertion.length;
    setQuestion(nextQuestion);
    updateMention(nextQuestion, nextCaret);
    requestAnimationFrame(() => {
      input.focus();
      input.setSelectionRange(nextCaret, nextCaret);
    });
  }
  const [showJump, setShowJump] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const isAtLatestRef = useRef(true);
  const previousMessageCountRef = useRef(thread.length);
  const previousLastMessageIdRef = useRef(thread.at(-1)?.id ?? "");
  const hasHighlight = highlightedNodes.length > 0 || highlightedEdges.length > 0;

  const scrollToLatest = useCallback((behavior: ScrollBehavior = "smooth") => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const nextBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : behavior;
    window.requestAnimationFrame(() => {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior: nextBehavior });
      isAtLatestRef.current = true;
      setShowJump(false);
    });
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => scrollToLatest("auto"));
    return () => window.cancelAnimationFrame(frame);
  }, [scrollToLatest]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const updatePosition = () => {
      const distanceFromLatest = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight;
      const atLatest = distanceFromLatest < 36;
      isAtLatestRef.current = atLatest;
      if (atLatest) setShowJump(false);
    };
    viewport.addEventListener("scroll", updatePosition, { passive: true });
    updatePosition();
    return () => viewport.removeEventListener("scroll", updatePosition);
  }, []);

  useEffect(() => {
    const previousCount = previousMessageCountRef.current;
    const lastMessageId = thread.at(-1)?.id ?? "";
    const messageCountChanged = thread.length !== previousCount || lastMessageId !== previousLastMessageIdRef.current;
    previousMessageCountRef.current = thread.length;
    previousLastMessageIdRef.current = lastMessageId;
    if (!messageCountChanged && !loading && !error) return;
    if (historyOpen) return;
    if (isAtLatestRef.current) {
      scrollToLatest();
    } else if (messageCountChanged && thread.length >= previousCount) {
      setShowJump(true);
    }
  }, [error, historyOpen, loading, scrollToLatest, thread]);

  function submitQuestion() {
    const nextQuestion = question.trim();
    if (!nextQuestion || loading || !historyReady || !assistance.enabled) return;
    onRequest({ trigger: "request", question: nextQuestion, contextNodeIds: contextNodes.map((node) => node.id) });
    if (historyOpen) { setHistoryOpen(false); scrollToLatest("auto"); }
    setQuestion("");
    setContextIds([]);
    setMention(null);
  }

  return (
    <div className="assistant-panel-shell" data-testid="assistant-panel">
      <Dialog open={deletion !== null} onOpenChange={open => { if (!open && !deleting) setDeletion(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{deletion === "all" ? "Clear chat?" : "Delete message?"}</DialogTitle><DialogDescription>{deletion === "all" ? "Remove all messages and the assistant’s saved context for this project on this device." : "Remove this message from chat history and reset the assistant’s saved summary."} Your model will not change. This cannot be undone.</DialogDescription></DialogHeader>
          {deleteError ? <Alert variant="destructive"><AlertDescription>{deleteError}</AlertDescription></Alert> : null}
          <DialogFooter><Button variant="secondary" disabled={deleting} onClick={() => setDeletion(null)}>Cancel</Button><Button disabled={deleting || loading} onClick={async () => {
            if (!deletion) return;
            setDeleting(true); setDeleteError("");
            try { await onDeleteChat(deletion === "all" ? undefined : deletion); setDeletion(null); }
            catch { setDeleteError("Could not delete chat. Please try again."); }
            finally { setDeleting(false); }
          }}>{deleting ? "Deleting…" : deletion === "all" ? "Clear chat" : "Delete message"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-mist px-4 py-2">
        <span className="text-xs text-ink-soft">{historyOpen ? `${historyMatches.length} saved messages` : "Current conversation"}</span>
        <Button size="sm" variant="ghost" disabled={!thread.length || loading || deleting || !historyReady} onClick={() => { setDeleteError(""); setDeletion("all"); }}>Clear chat</Button>
        <Button size="sm" variant="ghost" disabled={!historyReady} aria-pressed={historyOpen} onClick={() => { setHistoryOpen(!historyOpen); setHistoryLimit(50); if (historyOpen) scrollToLatest("auto"); }}><History size={14} aria-hidden="true" />{historyOpen ? "Back to chat" : "History"}</Button>
      </div>
      {historyOpen ? <div className="shrink-0 space-y-2 px-4 py-3"><Input aria-label="Search chat history" placeholder="Search this project's chat…" value={historySearch} onChange={e => { setHistorySearch(e.target.value); setHistoryLimit(50); }} /><p className="text-xs text-ink-soft">Saved on this device. Compaction never deletes these messages.</p></div> : null}
      <div className="assistant-thread-wrap">
        <ScrollArea
          className="assistant-thread"
          viewportRef={viewportRef}
          viewportProps={{ role: historyOpen ? "region" : "log", "aria-live": historyOpen ? "off" : "polite", "aria-relevant": "additions", "aria-label": historyOpen ? "Chat history" : "Assistant conversation", className: "assistant-thread-viewport pr-2" }}
        >
          <div className="assistant-message-list">
            {historyOpen && historyMatches.length > historyLimit ? <Button size="sm" variant="secondary" onClick={() => setHistoryLimit(historyLimit + 50)}>Load older messages</Button> : null}
            {historyOpen && !historyMatches.length && thread.length ? <p className="text-sm text-ink-soft">No messages match your search.</p> : null}
            {!thread.length ? (
              <div className="assistant-empty-state">
                <span className="assistant-empty-icon" aria-hidden="true"><Sparkles size={15} /></span>
                <strong>Ask anything about the model.</strong>
                <p>Explore a connection, understand a result, or find your next step.</p>
              </div>
            ) : null}

            {visibleThread.map((turn) => turn.role === "learner" ? (
              <div key={turn.id} className="assistant-message assistant-message--learner" data-turn="learner">
                <span className="sr-only">You</span>
                {historyOpen ? <time className="text-xs text-ink-soft" dateTime={turn.at}>{new Date(turn.at).toLocaleString()}</time> : null}
                <div className="assistant-message-bubble">{turn.text}</div>
                {deleteButton(turn.id)}
              </div>
            ) : (
              <div key={turn.id} className="assistant-message assistant-message--assistant" data-turn="guide">
                <span className="assistant-message-mark" aria-hidden="true"><Sparkles size={12} strokeWidth={1.8} /></span>
                <div className="min-w-0">
                  <div className="assistant-message-meta"><TurnRole>Assistant</TurnRole></div>
                  {historyOpen ? <time className="text-xs text-ink-soft" dateTime={turn.at}>{new Date(turn.at).toLocaleString()}</time> : null}
                  <p className="assistant-message-copy">{turn.text}</p>
                  {deleteButton(turn.id)}
                  {turn.highlightNames.length ? <span className="assistant-message-context">Looking at {turn.highlightNames.join(", ")}{turn.highlightReason ? ` — ${turn.highlightReason}` : ""}</span> : null}
                </div>
              </div>
            ))}

            {requestLoading ? (
              <div className="assistant-message assistant-message--assistant" role="status" aria-label={statusText}>
                <span className="assistant-message-mark assistant-message-mark--loading" aria-hidden="true"><LoaderCircle className="spin-icon" size={12} /></span>
                <div className="min-w-0 flex-1">
                  <div className="assistant-message-meta"><TurnRole><span className="t-shimmer" data-text={statusText} aria-hidden="true">{statusText}</span></TurnRole></div>
                  <div className="assistant-loading-lines"><Skeleton className="h-2.5 w-11/12" /><Skeleton className="h-2.5 w-3/4" /></div>
                </div>
              </div>
            ) : null}

            {error ? (
              <Alert variant="destructive" className="assistant-error">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>Assistant unavailable</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            ) : null}
          </div>
        </ScrollArea>
        {showJump && !historyOpen ? (
          <Button type="button" size="sm" variant="secondary" className="assistant-jump-button" onClick={() => scrollToLatest()}>
            <ArrowDown size={13} aria-hidden="true" /> Jump to latest
          </Button>
        ) : null}
      </div>

      <div className="assistant-composer-wrap">
        {!assistance.enabled ? <div className="mb-3 rounded-lg border border-mist p-3 text-xs text-ink-soft" role="status">
          {assistance.paused ? "AI assistance is paused by the administrator. Your chat history, model and simulations remain available." : assistance.error || "Checking assistance availability…"}
          {assistance.error ? <Button size="sm" variant="ghost" onClick={assistance.refresh}>Retry</Button> : null}
        </div> : null}
        <div className="assistant-suggestions" aria-label="Suggested actions">
          <Button type="button" size="sm" variant="secondary" className="assistant-suggestion-chip" onClick={() => { onRequest({ trigger: "request", contextNodeIds: contextNodes.map((node) => node.id) }); setContextIds([]); }} disabled={loading || !historyReady || !assistance.enabled}>
            <Sparkles size={12} aria-hidden="true" /> Next step
          </Button>
        </div>
        {contextRequest?.compactions ? <p className="px-1 pb-2 text-xs text-ink-soft" role="status">Older context compacted · Originals in History</p> : null}
        {mention && !loading ? (
          <div className="assistant-node-picker">
            <div className="assistant-node-picker-heading"><span>Add context</span><span>{contextNodes.length} / 8</span></div>
            <div id="assistant-node-options" role="listbox" aria-label="Model nodes" className="assistant-node-options">
              {contextNodes.length >= 8 ? <p>Remove a context chip to add another node.</p> : options.length ? options.map((node, index) => (
                <button key={node.id} id={`assistant-node-option-${index}`} type="button" role="option" aria-selected={index === optionIndex} tabIndex={-1}
                  ref={(element) => { if (index === optionIndex) element?.scrollIntoView({ block: "nearest" }); }}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => attachNode(node)}>
                  <span className="assistant-node-option-icon"><NodeGlyph kind={node.kind} /></span>
                  <span className="assistant-node-option-copy"><span className="assistant-node-option-name">{cleanLabel(node.label) || "Untitled node"}</span><small>{node.kind}{nodes.filter((item) => item.label === node.label && item.kind === node.kind).length > 1 ? ` · ${Math.round(node.x)}, ${Math.round(node.y)}` : ""}</small></span>
                </button>
              )) : <p>{nodes.length ? "No matching nodes." : "Add a node to the canvas first."}</p>}
            </div>
          </div>
        ) : null}
      <div className="assistant-composer">
        {contextNodes.length || hasHighlight ? (
          <ul className="m-0 flex list-none flex-wrap items-center gap-2 px-3 pt-3" aria-label="Model context">
            {[...contextNodes, ...highlightedNodes.filter((node) => !contextIds.includes(node.id))].map((node) => (
              <li key={node.id} className="flex min-w-0 max-w-full">
                <HighlightChip icon={<NodeGlyph kind={node.kind} />} kind={node.kind} label={cleanLabel(node.label)} onRemove={() => {
                  setContextIds((current) => current.filter((id) => id !== node.id));
                  onRemoveHighlight(node.id, "node");
                }}>{cleanLabel(node.label) || "Untitled node"}</HighlightChip>
              </li>
            ))}
            {highlightedEdges.map((edge) => (
              <li key={edge.id} className="flex min-w-0 max-w-full"><HighlightChip icon={<ArrowRight size={11} aria-hidden="true" />} kind={edge.kind === "flow" ? "flow" : "link"} label={edgeName(edge, nodes, request?.edges)} onRemove={() => onRemoveHighlight(edge.id, "edge")}>{edgeName(edge, nodes, request?.edges)}</HighlightChip></li>
            ))}
          </ul>
        ) : null}
        <Label htmlFor="assistant-question" className="sr-only">Ask the assistant</Label>
        <Textarea
          id="assistant-question"
          ref={inputRef}
          rows={2}
          maxLength={MAX_QUESTION_LENGTH}
          className="assistant-composer-input"
          value={question}
          onChange={(event) => { setQuestion(event.target.value); updateMention(event.target.value, event.target.selectionStart); }}
          onClick={(event) => updateMention(event.currentTarget.value, event.currentTarget.selectionStart)}
          onBlur={() => setMention(null)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (mention) {
              if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setMention(null); return; }
              if ((event.key === "ArrowDown" || event.key === "ArrowUp") && options.length) { event.preventDefault(); setActiveOption((optionIndex + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length); return; }
              if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (options[optionIndex]) attachNode(options[optionIndex]); return; }
            }
            if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); submitQuestion(); }
            if (event.key === "Enter" && event.shiftKey) setMention(null);
          }}
          aria-controls={mention ? "assistant-node-options" : undefined}
          aria-expanded={Boolean(mention)}
          aria-autocomplete="list"
          aria-activedescendant={mention && options.length && contextNodes.length < 8 ? `assistant-node-option-${optionIndex}` : undefined}
          placeholder="Ask anything, or @ to add a node…"
          disabled={loading || !assistance.enabled}
        />
        <div className="assistant-composer-actions">
          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 shrink-0 rounded-full p-0" aria-label="Add node context" aria-controls="assistant-node-options" aria-expanded={Boolean(mention)} onMouseDown={(event) => event.preventDefault()} onClick={openNodePicker} disabled={loading || !assistance.enabled || contextNodes.length >= 8}>
            <Plus size={16} aria-hidden="true" />
          </Button>
          {usage ? <span className="ml-auto mr-2 inline-flex items-center gap-1.5 text-xs text-ink-soft" tabIndex={0} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={usage.percent} aria-label="Estimated assistant working context" aria-valuetext={`Approximately ${usage.percent} percent. ${usage.estimatedTokens} estimated tokens including model, chat, question and reply reserve, out of ${CONTEXT_BUDGET}. Auto-compacts older messages at 80 percent on send.`} title={`Estimated ${usage.estimatedTokens.toLocaleString()} / ${CONTEXT_BUDGET.toLocaleString()} tokens, including model, chat, question and reply reserve. Auto-compacts at 80% on send. This is an app budget, not the provider's exact context limit.`}>
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="var(--mist, #d8d8d8)" strokeWidth="2.5" /><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" pathLength="100" strokeDasharray={`${usage.percent} 100`} transform="rotate(-90 12 12)" /></svg>
            <span>~{usage.percent}%</span>
          </span> : null}
          <Button type="button" size="icon" aria-label="Send question" onClick={submitQuestion} disabled={loading || !historyReady || !assistance.enabled || !question.trim()}>
            <ArrowUp size={15} aria-hidden="true" />
          </Button>
        </div>
      </div>
      </div>
      <p className="assistant-disclaimer">AI can make mistakes. Check important details.</p>
    </div>
  );
}

function cleanLabel(label: string) {
  return label.replace(/\s+/g, " ").trim();
}

/** Arrows are named by their endpoints ("Inventory → Order rate", with the sign for causal links). */
export function edgeName(edge: GraphEdge, nodes: GraphNode[], edges: GraphEdge[] = []) {
  const name = (id: string) => cleanLabel(nodes.find((node) => node.id === id)?.label ?? edges.find((candidate) => candidate.id === id && candidate.kind === "flow")?.label ?? "");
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

function HighlightChip({ icon, kind, children, label, onRemove }: { icon: ReactNode; kind: string; children: ReactNode; label: string; onRemove: () => void }) {
  return (
    <Badge className="h-8 max-w-full gap-2 border border-mist bg-canvas py-0 pl-2.5 pr-1 font-interface text-xs font-medium normal-case tracking-normal text-ink" data-kind={kind}>
      <span className="shrink-0 text-ink-soft">{icon}</span>
      <span className="truncate">{children}</span>
      <Button type="button" size="icon" variant="ghost" className="h-6 w-6 shrink-0 rounded-full p-0" aria-label={`Remove ${label} from focus`} onClick={onRemove}><X size={12} aria-hidden="true" /></Button>
    </Badge>
  );
}

function TurnRole({ children }: { children: ReactNode }) {
  return <span className="flex items-center gap-1.5 font-utility text-[0.58rem] uppercase tracking-[0.12em] text-ink-soft">{children}</span>;
}
