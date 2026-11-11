# Kelger user guide

> **Draft — pending team review.** This guide describes the Studio as it is built today. It has not been approved as participant material for the UX pilot: what participants read before a session can change where they get stuck, so the team (and Prof Nav, for study use) should decide whether and when to share it. See `PRD.md` §3.

Kelger is a browser tool for drawing causal loop diagrams (CLDs) and stock-and-flow diagrams (SFDs), writing their equations, and simulating them. Several people can work on the same model at once.

## 1. Sign in

1. Open Kelger and choose **Studio**. If you are not signed in you are sent to the sign-in page.
2. Sign in with your email and password, or choose **Create account**.
An account is required: projects are stored online, not in your browser.

Your **Account** page (avatar menu → Account) sets the display name, avatar and cursor colour that collaborators see on the canvas. These apply to every project you join.

## 2. Projects

The Studio home (`/studio`) lists the projects you own or that were shared with you.

- **Create project** asks for a title and the model's time bounds (INITIAL TIME, FINAL TIME, TIME STEP, units for time and how often results are saved). You can change these later in **Model settings…**.
- **Open project** opens the editor.
- The **⋯** menu on a project you own lets you delete it. Deleting removes the cloud model and its saved history for everyone and cannot be undone.

Kelger saves every change automatically. If a change cannot be saved, the header shows **Not synced**; click it for recovery options and export your model (see §8) before reloading.

## 3. The editor at a glance

- **Header** — studio menu (☰), project title (click to rename), Undo / Redo, **Issues**, the three simulate buttons, **Estimate**, keyboard shortcuts (**?**), collaborator avatars and **Share**.
- **Toolbar** — Select, Add node (variable), Add stock, Add cloud, Flow, Causal link, Add loop and Add hidden variable. Hover a button to see its name.
- **Canvas** — your model. Click an element to open its settings in the side panel.

Moving around the canvas:

| Action | How |
| --- | --- |
| Pan | Scroll (vertical), Shift + scroll (horizontal), Space + drag, or middle-mouse drag |
| Zoom | ⌘/Ctrl + scroll, trackpad pinch, or the zoom buttons |
| Select several | Drag across empty canvas to draw a selection box |
| Recentre | **Center map** button |

Press **?** at any time for the full shortcut list.

## 4. Build a causal loop diagram

1. **Add variables.** Click **Add node** (or press **N**). Double-click a variable to rename it; press ⌘/Ctrl + Enter or click away to save.
2. **Connect them.** Choose **Causal link** (or press **A**), click the cause, then the effect. You can also drag from a variable's handle to another variable.
3. **Set polarity.** New arrows have no sign. Right-click an arrow and choose **+ Positive** or **− Negative**. A missing sign appears in Issues but does not stop you.
4. **Shape arrows.** Drag the small circle in the middle of an arrow to bend it. With it focused, arrow keys nudge it and **0** straightens it.
5. **Mark loops.** **Add loop** places a loop marker; set its direction in the side panel and drag its edge to resize it.
6. **Tidy up.** Press **F** to arrange the model automatically. Select elements and press **Delete** to remove them along with their arrows.

## 5. Build a stock-and-flow diagram

1. **Add stocks.** **Add stock** places a box for something that accumulates (people, money, inventory).
2. **Add clouds** where a flow comes from or goes to outside the model.
3. **Connect with flows.** Choose **Flow**, then click a stock and another stock or cloud (or a cloud then a stock). The flow is drawn as a pipe with a valve and its name below.
4. **Inform the rate.** Draw a **Causal link** from a variable or stock onto a flow's valve to show what the rate depends on. A flow can also be the start of a causal link.
5. **Hidden variables.** **Add hidden variable** places a grey `<Name>` copy of an existing stock, variable or built-in such as `Time`, so arrows can stay short. Nothing can point into a hidden variable; draw that arrow into the original.

## 6. Equations and units

Click an element to edit it in the side panel; click a flow's pipe to edit the flow.

- **Rate equation** — what the element equals. For a **variable**, e.g. `10` or `demand * 0.2`. For a **flow**, its rate, e.g. `population * birth_fraction`. For a **stock**, leave it blank to use inflows minus outflows, or type an override.
- **Initial value** (stocks only) — the stock's level at the start.
- **Units** — pick from units already used in the project or choose **Other…**. Use `dmnl` for dimensionless values and something like `people/year` for rates.
- **Inputs** — the elements this equation can use. Click one to insert it at the cursor. Names are inserted in `snake_case` (`birth_fraction`); typing the displayed name with spaces also works. An input you connected with an arrow but have not used yet is shown in red with **Not used in equation**.

Kelger supports common Vensim-style functions such as `STEP`, `RAMP`, `PULSE`, `MIN`, `MAX`, `IF THEN ELSE`, `DELAY1`/`DELAY3`, `SMOOTH` and lookups. The full list, with the rules for time settings and units, is in [sfd-functions.md](./sfd-functions.md).

## 7. Check and simulate

- **Issues** (header) lists problems in the model — missing equations or units, unit mismatches, unsigned arrows and similar — split into errors and notes. Click an issue to jump to the element.
- **Simulate** (play icon) runs the model once with the current time settings.
  - For an SFD the panel graphs the variables you choose under **Variables to graph** (or **Stocks only**). Each run is kept, so you can compare runs after changing a value.
  - For a CLD the run is a qualitative **CLD replay** that steps through causal influence link by link. It shows direction of influence, not a forecast.
- **Simulate on each slider change** (step-forward icon) puts a slider under each constant and a small graph in each stock and variable. Drag a slider and the model re-runs instantly. Press the button again or **Esc** to stop.
- **Simulate on sensitivity** (bars icon) re-runs the model with every constant 10% lower and higher and ranks their effect on a variable you choose in a tornado chart.
- **Estimate** fits selected constants to observed data you enter or paste. Results are only applied when you confirm, and **Undo** restores the previous values. See [parameter-estimation.md](./parameter-estimation.md).

If a run cannot start, the panel says **Simulation needs a fix** and lists what to change.

## 8. Save, import and export

Changes save automatically to your account. From the studio menu (☰):

- **Export JSON** (⌘/Ctrl + E) downloads the model, including equations, units and time settings.
- **Import JSON** (⌘/Ctrl + I) replaces the current canvas with a model file and centres it.
- **Model settings…** changes INITIAL TIME, FINAL TIME and TIME STEP.
- **Clear canvas** removes every element after a confirmation.

**Undo** and **Redo** (⌘/Ctrl + Z, ⌘/Ctrl + Shift + Z) work for all model edits.

## 9. Work together

1. Click **Share**. Projects are **Private** by default; switch to **Anyone with link**.
2. **Copy link** and send it to your teammates. They sign in and open the same model.
3. Everyone's edits appear for everyone else. Each person's cursor and avatar are shown in their chosen colour; hover an avatar to see their name.

If your connection drops, the Studio shows an offline state and catches up when it reconnects.

## 10. Your account

Open the avatar menu → **Account**.

- **Account** tab — display name, avatar and cursor colour, your sign-in email, and **password reset** (Kelger emails you a secure reset link).
- **Analytics** tab — a read-only summary of your own projects. It is not a score or assessment.
