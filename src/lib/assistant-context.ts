import type { GuideRequest, GuideChatTurn } from "@/lib/guide";
import type { ChatMessage } from "@/lib/ai-provider";
import type { Diagnostic } from "@/lib/model-diagnostics";
import { buildGuideMessages } from "@/lib/guide-prompt";

// App working budget, not a claim about any provider's native context window.
export const CONTEXT_BUDGET = 16_000;
export const COMPACT_AT = 0.8;
export const REPLY_RESERVE = 512;
export const RECENT_TURNS = 6;
export const MEMORY_CHAR_LIMIT = 3_600;
export type ConversationMemory = { summary: string; compactions: number };
export type ContextUsage = { estimatedTokens: number; percent: number };
export type PreparedContext = ConversationMemory & ContextUsage & { history: GuideChatTurn[]; compacted: boolean };

/** Conservative UTF-8 heuristic; provider tokenizers differ, so always label estimated. */
export function estimateTokens(text: string) { return Math.ceil(new TextEncoder().encode(text).length / 3); }
export function messageUsage(messages: ChatMessage[]): ContextUsage {
  const estimatedTokens = REPLY_RESERVE + messages.reduce((sum, m) => sum + 6 + estimateTokens(m.content), 0);
  return { estimatedTokens, percent: Math.min(100, Math.ceil(estimatedTokens / CONTEXT_BUDGET * 100)) };
}
export function measureGuideContext(request: GuideRequest, diagnostics: Diagnostic[]) {
  return messageUsage(buildGuideMessages(request, diagnostics));
}

export async function prepareGuideContextWithStatus(request: GuideRequest, diagnostics: Diagnostic[], onCompacting: (active: boolean) => void) {
  const usage = measureGuideContext(request, diagnostics);
  const needed = (usage.estimatedTokens >= CONTEXT_BUDGET * COMPACT_AT || request.history.length >= 128) && request.history.length > RECENT_TURNS;
  if (!needed) return prepareGuideContext(request, diagnostics);
  onCompacting(true);
  try {
    // Yield so the browser can paint the status before synchronous compaction.
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    return prepareGuideContext(request, diagnostics);
  } finally { onCompacting(false); }
}

/** Extractive memory: no generated facts, model edits, hidden provider call or answer key. */
function excerptMemory(previous: string, older: GuideChatTurn[]) {
  const entries = older.map(turn => {
    const text = turn.content.replace(/\s+/g, " ").trim();
    const excerpt = text.length <= 240 ? text : `${text.slice(0, 160)} … ${text.slice(-60)}`;
    return `${turn.role === "user" ? "Learner" : "Assistant"}: ${excerpt}`;
  });
  // Retain complete recent excerpts rather than slicing a sentence at the memory boundary.
  const candidates = [...previous.split("\n").filter(Boolean), ...entries];
  const kept: string[] = [];
  let length = 0;
  for (const line of candidates.reverse()) {
    if (length + line.length + 1 > MEMORY_CHAR_LIMIT) break;
    kept.unshift(line); length += line.length + 1;
  }
  return kept.join("\n");
}

export function prepareGuideContext(request: GuideRequest, diagnostics: Diagnostic[]): { request: GuideRequest; context: PreparedContext } {
  let next = { ...request, history: [...request.history] };
  let compacted = false;
  let usage = measureGuideContext(next, diagnostics);
  if ((usage.estimatedTokens >= CONTEXT_BUDGET * COMPACT_AT || next.history.length >= 128) && next.history.length > RECENT_TURNS) {
    const candidate = { ...next, summary: excerptMemory(next.summary ?? "", next.history.slice(0, -RECENT_TURNS)), history: next.history.slice(-RECENT_TURNS), compactions: (next.compactions ?? 0) + 1 };
    const candidateUsage = measureGuideContext(candidate, diagnostics);
    if (candidateUsage.estimatedTokens < usage.estimatedTokens) {
      next = candidate; compacted = true; usage = candidateUsage;
    }
  }
  return { request: next, context: { ...usage, summary: next.summary ?? "", compactions: next.compactions ?? 0, history: next.history, compacted } };
}
