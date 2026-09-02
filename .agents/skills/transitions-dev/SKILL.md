---
name: transitions-dev
description: Project-local companion to transitions.dev for restrained, accessible motion in the Simfella Learning Studio.
---

# transitions.dev

Use the transitions.dev patterns for state changes that benefit from motion. The full source skill is available at `/Users/lele/.codex/skills/transitions-dev/SKILL.md`. This project-local guide records the patterns and implementation constraints that apply to this repository.

## Pattern map

| UI behavior | Pattern | Project use |
| --- | --- | --- |
| Tooltip appears | `tooltip open/close` | Toolbar, zoom, and header affordances |
| Menu opens from a trigger | `menu dropdown` | Hamburger, node, edge, and account menus |
| Modal opens or closes | `modal` | Share, clear-canvas, and help dialogs |
| Context panel appears | `panel reveal` | Inspector, Issues, and Guide |
| Toast enters/leaves | `toast open/close` | Save, import, share, and error feedback |
| Saved state changes | `success check` / `icon swap` | Saving spinner to saved checkmark |
| Text changes in place | `text states swap` | Title and node editing states |
| Loading placeholder resolves | `skeleton reveal` | Project loading states |
| Small mutually exclusive control | `tabs sliding` | View or context mode switches |
| Expandable details | `accordion expand` | Diagnostics and review details |
| Inline link points forward | `learn more hover` | Landing-page track links |

Do not animate graph edges, node positions, cursor trails, or ordinary edits. Selection and dragging prioritize pointer fidelity over decoration.

## Implementation rules

1. Use namespaced `t-*` hooks and semantic state classes or attributes such as `.is-open`, `.is-closing`, `.is-shown`, `data-state`, and `aria-expanded`.
2. Preserve the documented `prefers-reduced-motion: reduce` guard for every installed pattern.
3. Use the shared motion tokens in `src/app/globals.css` where available; do not introduce `transition: all` or unrelated animation libraries.
4. Enumerate the properties being transitioned so unrelated layout changes do not animate accidentally.
5. Keep close-state cleanup and reflow where a pattern needs them to replay reliably.
6. Match the light, monochrome product language. Motion should clarify a state change and then get out of the way.

## Review checklist

- Is there a clear state change or spatial relationship that motion explains?
- Is the lower-overhead pattern sufficient?
- Does the interaction remain understandable without motion?
- Does the animation avoid moving the modelling canvas unexpectedly?
- Are timing and easing consistent with the shared tokens?
- Does the control retain keyboard focus and an accessible state announcement?
