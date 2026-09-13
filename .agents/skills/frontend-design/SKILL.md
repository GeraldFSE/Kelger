---
name: frontend-design
description: Project-local companion to Anthropic's frontend-design skill for the Simfella Learning Studio.
---

# Frontend design

Use this project-local guide together with Anthropic's `frontend-design` skill when designing or reshaping the product. The source skill is available at `/Users/lele/.codex/skills/anthropic-frontend-design/SKILL.md`; this file keeps the repository-specific decisions portable for contributors and coding agents.

## Product direction

Design a quiet systems-modelling tool for learners. The graph is the work surface; interface chrome should help people create, inspect, revise, collaborate, and simulate without competing for attention. Make deliberate choices grounded in Systems Thinking rather than applying a generic SaaS dashboard template.

The product has three distinct surfaces:

- `/` is a public programme introduction.
- `/studio` is the modelling product.
- `/admin` and `/admin/analytics` are compact facilitator and research-operations tools.

## Visual system

Keep the product monochrome: black, white, and neutral gray. The only intentional color exception is a collaborator's user-selected cursor color, which is needed to distinguish people on the canvas.

- Ink: `#111111`
- Graphite: `#4B4B4B`
- Canvas: `#FFFFFF`
- Panel: `#FFFFFF`
- Mist: `#D8D8D8`
- Rule: `#AFAFAF`

Use `Sora` for restrained display titles, `DM Sans` for interface text, and `IBM Plex Mono` for IDs, timestamps, equations, and compact metadata. Use sentence case and concrete verbs such as `Create project`, `Open project`, `Run simulation`, and `Save changes`.

Prefer whitespace, thin rules, and one quiet shadow over nested cards or decoration. Do not add gradients, decorative emoji, excessive pills, ornamental illustrations, or color-coded states that lack a text or shape equivalent.

## Interaction principles

- Keep the canvas primary; panels are temporary and compact.
- Prefer direct manipulation: edit node text on the node and edit arrows from their own menu.
- Keep new projects empty, local, and private by default.
- Show feedback close to the action with concise text and Sonner toasts.
- Give every interactive element an accessible name, visible focus, and disabled/loading/error state.
- Respect `prefers-reduced-motion: reduce`.
- Do not use color as the only indication of selection, polarity, severity, privacy, or connection state.

## Studio-specific rules

- Use visible neutral dots rather than a square grid.
- Keep the graph area generous and bounded; show `Canvas edge reached` only while a user is trying to cross an edge.
- Use a compact bottom-left zoom control with plus, minus, center, and fullscreen actions.
- Keep connected collaborators as circular avatars in the top-right; distinguish the current user with a subtle outline.
- Show measurement and alignment guides only while moving nodes.
- Keep tooltips inside the viewport and place top-edge tooltips below their trigger.
- Pair every highlight with text: highlighted nodes carry a `Guide` or `Issue` tag and the Guide panel lists highlighted names; never rely on the outline alone.
- Keep the Guide panel (`src/components/studio/assistant-panel.tsx`) a short `You` / `Guide` thread with a `Looking at …` line per guide turn, not a floating chatbot; build it and similar surfaces from the themed shadcn primitives in `src/components/ui/` (Card, ScrollArea, Alert, Badge, Skeleton, Label, Textarea, Button, Kbd) rather than bespoke CSS classes; the Issues panel lists live diagnostics with `Error`/`Note` text and shape.
- Use shadcn/ui `Button`, `Input`, `Textarea`, `Dialog`, `DropdownMenu`, `Table`, and related primitives for application controls.

## Self-critique before handoff

Ask whether each element has one clear job, whether the graph remains visually primary, whether the screen still works in black and white, and whether the result feels specific to a modelling instrument instead of an AI-generated dashboard. Remove one unnecessary decorative element before shipping.
