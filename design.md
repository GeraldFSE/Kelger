# Kelger design direction

## North star

The Studio should feel like a quiet modelling tool. The graph is the work surface; everything else should help a learner create, inspect, and revise a model without competing for attention.

The product has one public landing surface and one signed-in product:

- `/` introduces UTC2704, the user-experience pilot, and what the project is testing.
- `/studio` is the modelling product. A learner creates or opens a project, builds a causal loop diagram or stock-and-flow diagram, and runs a local simulation.
- `/account/analytics` is a signed-in, local-only summary of the learner's available project activity.
- `/admin` is the single admin-only operations console for reviewing projects, creators, latest editors, accounts and activity indicators.

The product term is **project**. Use it in headings, buttons, helper text, empty states, toasts, admin copy, and documentation. Technical identifiers such as `sessionId` may remain in routes and compatibility storage keys where changing them would break existing projects.

Research framing: the editor, collaboration, validation, parameter/delay analyses, and stock-and-flow simulation are the instrument. The study investigates usability, workflow friction and satisfaction; it does not measure learning gains or compare AI-access groups. The interface must describe this as an investigation, never as a proven learning benefit.

## Design principles

1. Keep the canvas primary. Panels are temporary tools, not destinations.
2. Prefer direct manipulation. A node is renamed on the node; an arrow is edited from its own menu.
3. Make the default state plain. New projects start empty, local, and private.
4. Use words before decoration. A short label such as `Saved`, `Private`, or `Maximum zoom` is more useful than a decorative symbol.
5. Use one visual language. The product is black, white, and gray; no hue is required to understand a state.
6. Avoid generic AI-dashboard patterns. No gradients, emoji art, decorative illustrations, excessive pills, or a card around every sentence.
7. Keep feedback close to the action. Use a small toast for a completed action and a quiet inline message for a problem.

## Monochrome visual system

The interface uses only black, white, and neutral gray. Contrast and shape carry meaning; color does not.

| Token | Value | Use |
| --- | --- | --- |
| Ink | `#111111` | Headings, primary text, active controls |
| Graphite | `#4B4B4B` | Secondary text, metadata, inactive controls |
| Canvas | `#F5F5F5` | Page and modelling background |
| Panel | `#FFFFFF` | Menus, dialogs, inspector, toolbar |
| Mist | `#D8D8D8` | Borders, separators, disabled surfaces |
| Rule | `#AFAFAF` | Dots, graph lines, measurement guides |

Rules:

- Use `Ink` on `Canvas` or `Panel` for all important text.
- Use a black fill for the primary action and white text inside it.
- Use a white fill with a gray border for secondary actions.
- Use a gray fill or dashed rule for information that is not actionable.
- Use black outlines, a light-gray fill, and labels for selection; do not use hue.
- Use text plus a shape or pattern for errors, polarity, permissions, and connection state.
- Collaborator identity may still use a user-selected cursor color for discoverability, but the product chrome and default presence palette remain grayscale.

## Typography

Use a restrained three-role type system. The current implementation loads these with system fallbacks.

| Role | Typeface | Use | Weight |
| --- | --- | --- | --- |
| Display | `Sora` | Landing headline and short page titles | 600–700 |
| Interface | `DM Sans` | Body copy, controls, forms, inspector text | 400–600 |
| Utility | `IBM Plex Mono` | Project IDs, revisions, timestamps, equations | 400–600 |

Use sentence case. Avoid writing UI copy like a marketing generator. Prefer `Open project`, `Add variable`, `Check model`, and `Saved` over abstract labels.

Type tokens:

```css
--font-display: "Sora", ui-sans-serif, system-ui, sans-serif;
--font-interface: "DM Sans", ui-sans-serif, system-ui, sans-serif;
--font-utility: "IBM Plex Mono", ui-monospace, SFMono-Regular, monospace;
--text-display: clamp(2rem, 4vw, 3.75rem);
--text-title: 1.5rem;
--text-section: 1rem;
--text-body: 0.9375rem;
--text-caption: 0.75rem;
```

## Shape, spacing, and elevation

- Use a 4px spacing unit and the `4 / 8 / 12 / 16 / 24 / 32` scale.
- Use `8px` for small controls, `10px` for panels and menus, and `14px` only for a larger dashboard card.
- Keep the canvas visually open. Do not outline the entire graph as a card.
- Use one quiet shadow: `0 12px 30px rgb(0 0 0 / 8%)`.
- Prefer a thin border and whitespace over nested cards.
- Keep toolbars compact and aligned to a clear edge.

## Landing page at `/`

The landing page is a short project introduction, not a generic SaaS page.

Structure:

1. Header with the UTC2704 mark, `Research`, `User experience`, and `Open Studio`.
2. Hero with **Learn systems by making them visible**, one supporting sentence, and two clear links.
3. Programme bridge explaining why tutoring and modelling belong together.
4. Describe modelling, simulation and the UX pilot; do not advertise AI-access groups.
5. Combined vision showing the learner and model as linked ideas.
6. Research posture explaining what is being built and what will be evaluated.
7. Final `Open Studio` action.

Use a small monochrome line diagram or a few neutral outlined nodes as the only supporting artwork. The page should not imply a live product state and should not require a database read for first paint.

## Project entry at `/studio`

The entry page creates and lists projects. It should answer two questions immediately: what can I open, and how do I start?

- Primary action: `Create project`.
- Library heading: `Recent projects`.
- `Create project` opens a small named-project dialog with one required shadcn input, an 80-character limit, inline validation, and `Cancel` / `Create project` actions.
- There is no project-code or join form on the entry page. Shared project links open the editor directly.
- Each project card shows a small graph preview, title, project ID, node count, arrow count, updated time, and `Private` or `Shared` state.
- New projects have no starter nodes and use a generated project ID.
- A project can be made private or shared from the card and from the Share dialog.

The card preview is a quiet miniature of the actual graph: neutral dots, thin gray arrows, and the current nodes. It is a useful preview, not an illustration.

## Studio editor at `/studio/[sessionId]`

The editor is full viewport. The canvas should occupy most of the screen and remain usable when the inspector or simulation result opens.

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Back   Project title · Saved          people   Help  ··· Share Run  │
│                                                                      │
│                         model canvas                                  │
│                                                                      │
│                                                   minimap             │
│  zoom / zoom out / center / fullscreen                                │
│                         select · node · arrow                         │
└──────────────────────────────────────────────────────────────────────┘
```

Header:

- Back button with the tooltip `Back to dashboard`.
- Editable project title with a visible check/done action.
- Save state: `Saving` with a spinner during the debounced local write, then `Saved` with a checkmark.
- Connected people in the top-right as small circular avatars. The current user is distinguished by a subtle outline only; do not add a `You` badge unless needed for accessibility.
- The signed-in user's circular avatar is the final top-right control and opens the shared account menu with Projects, Account, Analytics, Admin, and Sign out.
- An `Issues` control with a live count sits before Help; it opens the context panel on the Issues tab. Errors, notes, and tips are distinguished by text and shape (filled `!` disc, dashed rule, dotted rule with `i`), never by hue alone.
- Help, a restrained overflow menu, Share, and the primary `Simulate` action sit immediately before the account avatar. When the assistant release switch is enabled the studio menu also offers `Export guide trace` with the current turn count; it is disabled when nothing has been recorded.
- Do not add a row of unrelated controls above the header.

Canvas:

- Use visible neutral dots rather than a square grid.
- Use a generous bounded working area. When panning or dragging reaches a boundary, highlight only the affected edges in red and keep the `Canvas edge reached` text indication. This warning is an intentional exception to the monochrome chrome; it must not rely on colour alone.
- Scrolling pans vertically; Shift + scroll pans horizontally. Command/Control + scroll zooms around the pointer, and trackpad pinch zooms. Native two-finger horizontal trackpad scrolling also pans horizontally. Space-drag and middle-mouse drag pan at any zoom level. Ordinary node dragging moves the node without panning the canvas.
- Drag on empty canvas to draw a dotted selection rectangle by default. Hold Space while dragging to pan instead. Multi-select and delete must preserve all remaining arrows.
- Simulate on each slider change turns the canvas live: a slider under each end constant (one no causal arrow points into) (value and units beneath it), a small axis-free sparkline inside each stock/variable and beside each flow’s name, instant re-runs while dragging, and the button becomes Pause until pressed again or Esc. Overlays hide while a node is being dragged.
- The studio menu (☰) has **Model settings…**, a dialog with the same Time bounds fields as Create project (`TimeBoundsFields`); saving re-seeds the Simulate panel and the live slider mode.
- The header carries three icon run buttons after Vensim’s toolbar, each with a tooltip: Simulate (dark play icon; runs once with the current time bounds), Simulate on each slider change (step-forward icon) and Simulate on sensitivity (bars icon). Slider change toggles the live slider mode described above; sensitivity runs Sensitivity2All (every constant at −10 % and +10 %, ranked in a tornado chart for a chosen variable). All three dispatch through one `startSimulationRun(kind)` handler.
- A single click on any variable, stock or flow opens its equation editor; clouds only select. Right-click on any node offers only Delete node.
- A causal arrow may end on a flow’s valve (Vensim’s information link into a rate) from any variable or stock, including the stock the flow itself changes (Inventory → Sales); only clouds cannot inform a flow. With the Link tool, click the source node then the pipe, or drag a connection onto the valve. Like a pipe, it leaves and enters on the sides that face each other and re-routes as the node and the flow move; its head stops just outside the flow’s name so it visibly points at the text. The arrow is stored with the flow’s id as its target, counts as connecting the node, closes loops through the flow’s stock, and is deleted with the flow. The flow’s Causes list every stock or variable whose arrow points into it (“points here”), then anything else the rate equation reads.
- Creating a causal arrow does not ask for polarity; the arrow appears unsigned with a slight curve (24px control-point offset), and the sign is set from its right-click menu (a missing sign is a diagnostic, not a blocker). Saved arrows retain their existing curves, including straight arrows.
- A causal arrow may also start at a flow's rate name. With Link, click the pipe or valve and then a variable, stock or another flow; dragging from the valve also works. The arrow leaves the facing side of the rate name and re-routes when the pipe moves. It cannot inform itself or a cloud. Flow → stock is informational, just like variable → stock: it never adds an inflow. Store the flow edge ID as `from`, retain curve/polarity editing, and delete outgoing information arrows with the flow. Causes includes rates as “points here”; shadows remain limited to stocks, variables and built-ins.
- Flows are drawn as Vensim pipes: a hollow double line leaving and entering on the sides that face each other, a valve (two triangles meeting at a point, pinched perpendicular to the pipe: an hourglass on a horizontal pipe, a bowtie on a vertical one) at the midpoint with the rate name beneath it, and a filled arrowhead where the pipe enters the stock or cloud. Causal arrows keep the single line and polarity label. Layering: node shapes sit below causal arrows (even when selected); every arrow line is painted in a foreground layer above shapes and pipes, model and rate names above lines (transparent background with a 4px white text halo, so only the letters cover a line), and arrowheads and polarity signs above names. All of this stays below editor panels; an invisible base edge keeps the arrow's hit area.
- Causes (the editor's **Inputs** column) are plain clickable names shown as their canonical snake_case reference; clicking one inserts that same snake_case text at the caret of the equation without committing an empty or unfinished draft first. Keyboard focus may move between the equation and its input buttons without triggering validation; leaving that editing area or pressing Enter in the equation commits it. The units field is a dropdown of the units already used in the project plus “Other…” for a new one; the connected element’s units (stock ↔ flow) are listed first. With no units in the project yet it is a plain text field. A connected input that the parsed equation does not use is shown in red with the text “Not used in equation” (never colour alone); an unparseable draft flags nothing. The equation box is labelled “Rate equation” for stocks, flows and variables alike. Clicking a causal arrow only selects it (no editor). Right-click on an arrow opens a context menu with polarity only (a flow’s sign is drawn beside the arrowhead and is an annotation). There is no connector-style setting: pipes always run straight between facing sides, and a new causal arrow has a slight bend between facing sides that can be adjusted by dragging its midpoint circle (arrow keys nudge it, 0 straightens it); the polarity sign sits beside that midpoint.
- Stocks, flows and variables are edited in one Vensim-style equation editor: Variable name and Units rows, an equation box (`= INTEG (` for stocks with the Initial Value beneath, `=` otherwise), and a Causes column listing what the equation reads (for a stock: itself, its inflows and outflows). For a variable, Causes lists every node whose causal arrow points into it (“points here”), then anything else its equation reads (hidden when there is nothing to list); each is clickable to insert into the equation. Flow units stay two fields: quantity and time unit.
- Routine edits (adding, renaming, deleting, rate/units/polarity/settings changes, undo/redo) do not raise a toast; they are confirmed only in a screen-reader live region, since the canvas shows the change. Toasts remain for errors, guidance and mode changes.
- Nodes show only their name on the diagram: no value, equation or initial level badge (those live in the equation editor). In the live slider mode a constant’s current slider value appears beneath it.
- Clouds are compact 28×14px unnamed sources/sinks, as in Vensim: no label is drawn and they cannot be renamed inline. Their stored label is used only for accessibility and simulation names.
- Snap node centers to the 24px grid.
- Add new variables, stocks, clouds, and loops near the center of the current visible canvas, using nearby free space where available. Preserve the user's pan and zoom when adding an element.
- Show thin dashed alignment and between-node measurement guides only while moving a node. Detect horizontal and vertical alignment across multiple nodes.
- Show the minimap at bottom-right while the canvas is active or moving. It is a fixed-scale overview of the whole 5200×3400 canvas (`canvas-minimap.tsx`), not React Flow's auto-fitting `MiniMap`: shapes never move or resize as you pan or zoom, only the outlined view frame does. The box is 3:2 (150×100, 120×80 on small screens) and the SVG scales to it rather than being cropped.
- A project opens centred on its model, or on the middle of the canvas when it is empty, so new nodes start there. Imports move the whole model (one grid-aligned offset) to the canvas centre and the view follows; exports save those centred positions.
- Keep the zoom controls at bottom-left with four neutral icon buttons: plus, minus, center, fullscreen.

## Graph language

The graph is a visual language, not a collection of generic cards.

- Variables are neutral rounded nodes.
- Stocks are neutral rectangular nodes.
- Flows are directional stock/cloud connections with a rate label and arrowhead; their rate equation is edited on the connection.
- Clouds are light boundary markers for a flow entering or leaving the model.
- Causal arrows are thin gray lines with an arrowhead. Polarity is shown as `+` or `−` beside the line and is also announced in text. Direct stock–flow and cloud–flow connections use direction for physical accounting and do not display a causal polarity.
- Feedback loops may use a small `R` or `B` label; the sign must also be available in the inspector.
- Default nodes use neutral gray outlines and a light gray/white fill.
- A selected node uses a black outline and a light-gray fill.
- A selected arrow uses a darker line and its own edit menu.

Node editing should feel like PowerPoint or Canva:

- Single click selects and exposes contextual options.
- Double click focuses a shadcn textarea directly inside the node and selects the existing text.
- Enter creates a new line while editing. The node width and height measure the text and expand automatically.
- Blur or the check action commits the text; Escape restores the previous text.
- Right click opens the standard dropdown menu with edit, connect, inspect, and delete actions.

Arrow creation starts from a node or flow valve, using a handle or the Link tool. Handle drags are strict: they must start on a source handle and end on a target handle, so a link is never silently reversed. Causal arrows start unsigned; set polarity from their context menu. The Flow tool connects a stock to another stock or to a cloud (and a cloud to a stock), then stores the rate equation on that connection instead of creating a separate flow node. Clicking a causal arrow selects it; right-clicking opens its polarity menu. A flow click opens its rate editor.

## Context and simulation

The inspector, Issues, and Guide panels are contextual and closed by default. The Issues panel lists live structural and equation diagnostics; selecting one selects and highlights the elements it names on the canvas, and an empty state confirms the model is clear. The inspector stays beside its selected node and moves above or below it when the nearby viewport space is tighter; opening one must not cover the whole model or move the selected target out of view.

The local SFD simulation is a small, honest result sheet:

- Validate labels, equations, initial stock values, endpoint references, and stock-flow structure first.
- Use deterministic Euler integration for a short 24-step run.
- A stock accumulates inflow and subtracts outflow; a flow equation is evaluated at every step.
- Show errors before a result and never invent a trend for an invalid model.
- Plot stock series in grayscale and provide readable labels plus a simple tabular fallback.

Support is contextual rather than a floating chatbot. A message names the model element or issue it is about, cites the evidence, and offers one next action. Integrated AI receives structured model context and can highlight validated node or link targets; it never edits the model. All users have the same eligibility. The assistant is temporarily hidden for everyone through the release switch, not assigned by study group.

The Guide panel (`src/components/studio/assistant-panel.tsx`) is a short thread, not a floating chatbot, and is composed from shadcn primitives themed to this palette: each turn is a `Card`, the thread is a `ScrollArea` whose viewport is the `role="log"` live region, loading is a `Skeleton` card, the unavailable state is an `Alert` with icon and title, highlight chips are `Badge`s, and the composer is `Label` + `Textarea` + `Button` + `Kbd`. Learner turns (a typed question, `Asked for the next step`, or `Ran a simulation`) sit on the right with a thin border; guide turns sit on the left with the black rule and a `Looking at …` line naming the highlighted elements. The panel fills the context body as a flex column: only the thread scrolls (the body itself does not), so `Next step` and the composer stay pinned below it. The live view shows twelve turns; the full transcript remains in History. Release changes must not erase saved chats. Below it: a `Next step` badge and a composer with `Send`. Enter sends and Shift+Enter inserts a newline; no shortcut hint. Loading and the neutral unavailable error render inside the log.

Highlighting is never colour-only. A highlighted node gains a black outline plus a small uppercase text tag (`Guide` or `Issue`, depending on what pointed at it); a highlighted arrow is drawn darker and thicker. The Guide panel repeats the highlighted elements as outlined chips under the thread, headed `Looking at` with two small text actions on the same line: `Focus`, which fits the viewport to those elements (instant under reduced motion), and `Clear`. Each chip carries a kind glyph — square for a stock, circle for a variable, cloud for a cloud, arrow for a link — and arrows are named by their endpoints with the sign (`Inventory → Order rate -`; a labelled flow shows its label), so the list reads without the canvas. Highlights are derived from the live model: an element deleted after the reply drops out immediately, and the highlight disappears when nothing remains. There is no pulse, glow animation, or other motion on the canvas.

## Administration at `/admin`

The admin page is a quiet study-operations table. Use `project` everywhere in the interface.

- Show projects across accounts with creator, creation date, access, latest editor and recent activity.
- Show a paginated admin-only account roster and recent project activity from existing records. Do not imply global live presence or system performance monitoring.
- Do not show task versions, recording status, or saved-edit totals in the admin interface.
- Do not show study-group selectors or assessed learning-score forms.
- Do not show assistant-access controls in the admin console for this pilot.
- Do not enable additional UX data collection until the protocol is approved.
- Avoid decorative dashboards and preserve existing project permissions.

The shared site navigation keeps the brand at left and the current user's avatar at right. The avatar menu is the single entry point for Projects, Account, Admin, and Sign out; do not add duplicate Account or Back links beside it.

## Analytics at `/account/analytics`

Analytics is intentionally operational rather than decorative. The account view summarizes projects, model elements, revisions, sharing, and element mix available on the current device. Admin activity indicators live on `/admin` alongside the project and account tables. Historical learning scores are not UX ratings.

- Use the same quiet panel, metric, bar, and list language as the rest of the product.
- Never imply cross-device or research-grade measurement while the data comes from browser storage.
- Do not add charts that cannot be explained by the underlying local model state.
- Keep analytics read-only; project-management changes remain in `/admin` and account identity changes remain in `/account`.

## Motion

Motion should explain a state change and then get out of the way. Use the transitions.dev patterns already in the project, with reduced-motion guards.

| Behaviour | Pattern | Rule |
| --- | --- | --- |
| Help tooltip | `tooltip` | Delayed open, immediate close, positioned inside the viewport |
| Panel open | `panel-reveal` | Short slide/fade without moving the graph |
| Toast | `toast` | Use Sonner defaults for saving, sharing, import, and errors |
| Save status | `success-check` | Spinner while saving, checkmark after the write completes |
| Title or node text | `text-states-swap` | Keep the committed value stable while editing |
| Selection and drag | none or a short ease | Prioritise pointer fidelity over decoration |

Do not add cursor trails, 3D card tilt, ambient loops, animated graph edges, or celebratory animation for ordinary edits.

## Accessibility

- Meet WCAG AA contrast using the monochrome palette.
- Keep a visible 2px black focus ring with a 2px offset.
- Give every button an accessible text label, even when it only shows an SVG icon.
- Add `Kbd` hints to tooltips where a shortcut exists, and keep the Help dialog as the complete shortcut reference.
- Announce connection changes, save completion, validation results, simulation completion, and accepted or rejected updates through a live region.
- Pair polarity, selection, severity, privacy, and connection state with text or shape; never rely on hue.
- Keep dialogs dismissible with Escape and do not trap focus without a visible close action.
- Respect `prefers-reduced-motion: reduce`.

## Quality bar

Chat update: the twelve-message limit applies only to the live view. A compact
History action above the thread switches to searchable local history, with dates
and incremental older-message loading. A monochrome ring beside Send shows
estimated working-context percentage; hover/focus explains the 16,000-token app
budget and 80% auto-compaction threshold. Full transcripts stay intact, while
older chat context is condensed into labelled excerpts. These controls do not
close the assistant or shift the canvas. Enter sends, Shift+Enter adds a newline;
do not show a keyboard-hint label in the composer.

Before shipping a screen, verify:

- A learner knows the next action within three seconds.
- The graph remains the visual priority.
- The interface uses project terminology consistently.
- The interface remains understandable in black and white.
- Empty, loading, offline, error, private, and shared states are actionable.
- Creating, moving, renaming, connecting, deleting, importing, exporting, and simulating work without a backend.
- Connected collaborators see model edits, presence, and cursor changes promptly.
- The same action remains usable with keyboard navigation and at 200% zoom.
