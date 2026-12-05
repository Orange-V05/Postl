# 023: Meridian, tuned in place: readable on arrival, less floaty, no readout over panels
Goal: M2 "Voice first" ("every screen works at 375 px"; content that tells the truth on arrival), carried out the way COMPANY.md "Visual identity" (Meridian bullet) and the 2026-12-05 decision-log row require: keep Meridian and its look, improve it in place, compare every change before and after, revert what gets worse. Partly a fix: panels that stay blank and headings full of placeholder glyphs hide what the screen says.

> **The human's words:** "Keep the current Meridian scroll engine and its look; don't replace it or add a new library. Improve it in place: make the scrolling smoother and less floaty by tuning its existing options (smoothness, wheelMultiplier), keep 60 fps by animating only transform and opacity, and make each section's reveal finish faster so text is readable as soon as it enters the screen (the decode and stripe effects can stay, just shorter and lighter). Fix the readout overlapping the panels at narrow widths, and respect prefers-reduced-motion. Compare before and after in the browser on desktop and mobile, and if anything gets worse, revert it."

## Problem

QA findings (STATUS.md:26, STATUS.md:170, and the latest qa-user run): panels blank for 1–8 s while reveals run; headings show scramble placeholders; outlines labelled like "DIV 343×248" with corner brackets over cards; the "PX/S" readout over the Voice Match score, the voice picker and the download button at 375–620 px (spec 017 then switched the ruler off).

What the code does today (`src/lib/meridian.js`, started for every route by `src/hooks/useMeridian.ts:17-28` on `.app-layer`, so every page is affected):

1. **The options the human named do nothing yet.** `smooth: false` (`meridian.js:61`), so `smoothness: 9` and `wheelMultiplier: 1` (`:62-63`) are never read; wheel scrolling is native. The "floaty" feel comes from **silk** (`silk: 0.6`, `:66`): each element trails the scroll on its own spring by up to 70 px (`:1121-1124`), and the spring is underdamped (damping ratio 0.62, `STIFF 150`, `:1008`), so elements overshoot and wobble for roughly half a second after you stop.
2. **Not only transform and opacity are animated:**
   - Reveals use `clip-path: inset(...)` (`:426-427`). Chrome repaints this on every frame.
   - Images "develop" through `filter: saturate() brightness() hue-rotate() contrast()` (`:431-437`).
   - "Chroma" puts two `drop-shadow()` filters on every visible element while scrolling (`chroma: 0.4`, `:68`, `:449-456`). That is a full repaint of each element on every frame, during scroll, which is the most expensive path.
   - The decode splits headings into one `<span>` per character and rewrites classes and `data-g` attributes every 55 ms (`:519-582`). This is the one effect that needs DOM writes; the human keeps it, so it must be short.
3. **Reveals are slow and hide content that was already readable.**
   - Durations are 1000 ms for text, 1300 ms for cards and lines, and 1650 ms for media (`:1084`). The stagger is 70 ms per element, capped at 420 ms, or 110 ms capped at 1500 ms on the first frame (`:1079`). Headings decode at up to 48 ms per character (`:551`), about 1.2 s for 20 characters.
   - Reveals start only when an element's top passes 88% of the viewport (`threshold: 0.88`, `:65`).
   - `register()` hides every element that is not above the viewport (`:360-367`). That includes content already on screen. `useMeridian` starts 300 ms after the route renders, so the page paints, goes blank, then re-reveals. Content that loads later (Firestore lists, Dashboard tab switches) is rescanned after 300–1200 ms plus idle time (`:1161-1177`) and hidden again the same way (`register(spec, false)`, `:1176`).
   - The reveal only advances inside `requestAnimationFrame`. When the tab or browser pane is hidden, rAF stops and the hidden content stays hidden indefinitely. That explains the 5–8 s blanks.
   - Until the decode reaches a character, its glyph is transparent (`.mrd-c.mrd-h`, `:133`). That is the "scramble placeholders".
4. **Overlays read as debug output and sit on text.**
   - The autofocus reticle labels its target with the tag name and pixel size ("DIV 343×248", `labelFor`, `:841-852`). The label is drawn 7 px above the box (`:899-904`), which puts it on the content above.
   - Card and media arrivals print a 000–100 counter just above the scan beam, which is over the text already revealed (`:830-835`).
5. **The ruler readout** is right-aligned at `VW - 40` and moves left by up to 40 px with speed (`:919-943`). It needs about 92–132 px of free right gutter. Dashboard content runs to 16–64 px from the edge at 375–1280 px, so the readout lands on the panels. Spec 017 hid it with `ruler: false` (`useMeridian.ts:25-26`). The human now wants it kept, and kept off the panels.
6. **Reduced motion** (`:193-197`) turns off the effects but still hides content and fades it in over 700 ms (`kind = 'fade'`, `:355`, `:1084`).

## Change

All work stays in `src/lib/meridian.js`, `src/lib/meridian.d.ts` and `src/hooks/useMeridian.ts`, plus a measurement script. No new dependency, no replacement engine. Each numbered group below is a separate, revertible step with its own before/after measurement (see "Comparison protocol").

### Step 0: measure first (no product change)
Add `scripts/meridian-probe.js`. It is plain JS, not bundled, and pasteable into the page. It defines `window.meridianProbe` with:
- `check()`: returns `{ visible: document.visibilityState, focused: document.hasFocus(), idleHz, dpr, vw, vh }`. `idleHz` is the rAF rate measured over 1 s with no scrolling. **A run is invalid if `visible !== 'visible'` or `idleHz < 50`.** Chrome pauses rAF in hidden or background tabs and throttles timers to 1 Hz, so a hidden pane measures nothing real. qa-user brings the tab to the front (`tabs_context`, click inside the page) and re-checks. It never reports numbers from an invalid run.
- `scrollRun({ pxPerSec = 1200, ms = 4000 })`: scrolls with `window.scrollBy` inside rAF from the top down at a fixed speed, then back up. This is the same path for native and smooth modes, so it isolates the render cost of Meridian's effects. It records:
  - every rAF frame interval: median, p95, and the share above 1.5× the idle period ("dropped");
  - `PerformanceObserver('longtask')` entries: count and total ms;
  - **arrival-to-legible**, per text-bearing element (`h1–h4, p, li, label, button, [role=tab], figcaption`, plus any element whose own text is non-empty). This is the time from its top crossing the viewport bottom until it is legible. Legible means: effective opacity (the product of computed `opacity` up the tree) ≥ 0.8; computed `clip-path` is `none`; and no `.mrd-c` descendant. The probe reports median, p95, max and count.
- `settleRun()`: run after a real wheel or touch scroll that qa-user makes with the `computer` tool's scroll action (trusted input, so native and smooth modes both move). It records `scrollY` and the `top` of up to 20 on-screen elements each frame and reports:
  - **wheel-to-95%**: time from the first scroll change until 95% of the final distance is covered;
  - **motion settle**: time from when `scrollY` stops changing until every sampled element's top has moved < 0.5 px for 3 frames;
  - **overshoot**: the largest distance, in px, by which any sampled element passes its final position.
- `hiddenOnScreen({ action })`: watches every text-bearing element inside the viewport and reports the longest time any of them is not legible. qa-user triggers the actions: a route change, a Dashboard tab switch (Studio → Library → Studio), a reload.
- `rulerOverlap()`: while `scrollRun` is moving, reads the Meridian canvas (`canvas.mrd-hud`) with `getImageData` in the ruler band: right 160 px, vertical centre ± 200 px. The canvas only holds shapes and text, so it is not tainted. It reports any non-transparent pixel that falls inside the box of a visible element that has text or is a control (button, select, input, `[role=combobox]`, an element with own text), plus 4 px of padding.

**How to run the probe (Measurement).**
1. Size the window: desktop `1280 × 800`, mobile `375 × 812` (`resize_window` preset `mobile`); for the ruler also 620, 1024 and 1440. Bring the tab to the front and click inside the page.
2. Open the page (Landing `/` signed out; Studio with a draft and Voice Match; Library), wait 2 s, scroll to the top.
3. Paste the whole contents of `scripts/meridian-probe.js` into the JavaScript tool. It answers `meridianProbe ready`. Pasting again is harmless; a reload or full navigation removes it, so paste again after one.
4. Run `JSON.stringify(await meridianProbe.all())`. It takes about 15 s and returns `check`, `scroll` (frames, longTasks, arrivalToLegible, decode) and `ruler`. It starts from the top, scrolls down then up, and puts the scroll position back. If `valid` is false, read `reasons`, fix them (front tab, click in the page), and run it again. Never record numbers from an invalid run.
5. Settle: run `meridianProbe.settleRun()`, put the pointer over the page content, make one wheel notch with the `computer` scroll action (at 375 a short touch-style scroll), then run `JSON.stringify(await meridianProbe.result())`. Start mid-page (about 50% scroll) so the notch is not clamped.
6. Hidden on screen: run `meridianProbe.hiddenOnScreen({ ms: 6000, action: 'tab switch' })`, do the action (Studio → Library → Studio, or a route change) within 6 s, then `JSON.stringify(await meridianProbe.result())`. For a reload, paste the probe and start it straight after the reload; the time before the paste is not counted.
7. Do each page and width twice and keep the better run. Copy the numbers into the table below.

**qa-user needs a way to run page JS.** Its tool list (`.claude/agents/qa-user.md`) has no JavaScript tool. The main session adds the Claude Browser JavaScript tool to that list, as spec 022 had the main session update the qa wording. If that is not possible, the engineer runs the same probe in headless Electron through a small Cypress spec (`cypress/e2e/meridian-probe.cy.ts`; Cypress is already a dev dependency, and headless Electron runs rAF at full rate). qa-user then takes only the screenshots and judgements.

"Mobile" in this spec means a 375 × 812 viewport (`resize_window` preset `mobile`) on the same machine. It is not a real phone CPU, and the report says so.

**Baseline:** fill the "Before" column of the table below on the current HEAD before any change in Steps 1–4. The first measured baseline is in the next table; the before/after table copies from it when each step is compared.

**Baseline measured (coordinator, 2026-12-05, HEAD 9c7e88f plus the hero fix below; emulated stack, signed in as the seed user, pane in front, every run `valid`).** Landing was measured signed in, not signed out (the page body is the same). "Studio" is `/dashboard` as it opens (Studio tab, no draft on screen). One run each, not two. **Not measured yet:** Library, and `hiddenOnScreen` (reload, tab switch, route change); the qa-user "before" pass for Step 1 adds them. "n/m" means the probe ran but that field was not copied from its output at that width (the 620/1024/1440 runs were taken for the ruler and legibility columns); they are filled in on the next pass.

| Page, width | Frame median / p95 / max (ms), dropped | Long tasks | Arrival-to-legible median / p95 / max (ms), not legible at end | Headings still split at 300 ms | `rulerOverlap` px on text (hits) |
|---|---|---|---|---|---|
| Landing 1280 | 16.7 / 16.8 / 17.3, 0% | 0 | 260 / 701 / 3184, 1 | 3 of 4 | 36 (`li` in "How it works") |
| Landing 375 | 16.7 / 16.8 / 17.2, 0% | 0 | 268 / **1791 / 4694**, 3 (footer) | 3 of 4 | 0 |
| Landing 620 | n/m | n/m | 376 / 640 / 6678, 2 | n/m | 107 (hero Email card) |
| Landing 1024 | 16.7 / 16.8 / n/m, 0% | n/m | 242 / 724 / 3530, 1 | 4 of 4 | 345 ("How it works" `li` and `h2`, voice card `h3` and `p`) |
| Landing 1440 | 16.7 / 16.8 / n/m, 0% | n/m | 260 / 714 / 4317, 2 | 2 of 3 | 0 |
| Studio 1280 | 16.7 / 16.8 / 17.0, 0% | 0 | 129 / 545 / 627, 0 | 0 of 2 | 0 |
| Studio 375 | 16.7 / 16.8 / 17.3, 0% | 0 | 54 / 441 / 544, 0 | 0 of 1 | 0 |

Settle, Landing 1280, one wheel notch: wheel-to-95% 52.8 ms, motion settle 49.9 ms, overshoot 0.1 px. At 375 the pane's touch emulation does not deliver wheel input, so there is no settle number for mobile (phones scroll by touch, which Meridian never intercepts).

What the baseline says:
- Frame rate is not the problem where it was measured (1280 and 375 on Landing and Studio, frame medians at 1024 and 1440): 60 fps with no dropped frames and no long tasks, on this machine. The steps must keep it that way.
- Reveals are. Every page misses the p95 ≤ 300 ms target: Landing at every width (p95 up to 1.8 s at 375, max up to 6.7 s at 620, and some text never legible before the run ends), and Studio too (p95 545 ms at 1280, 441 ms at 375).
- Scrolling measured on a wheel notch is already fast (53 ms to 95%, no overshoot), so Step 3b (smooth mode) has to prove it is better than native, not only meet ≤ 200 ms.
- The canvas draws on settled text at 620, 1024 and 1280 (the arrival counter and the reticle label, Step 2). The ruler itself is off (`ruler: false`).
- Found during the baseline, fixed separately (not a Meridian change): the hero Idea card's `-translate-x-1/2` was cancelled by Framer Motion's inline `transform`, so at 375 px the page was 455 px wide and scrolled sideways (the menu button was off screen). The numbers above for 375 were taken after the fix.

**Steps 1–2 measured (coordinator, 2026-12-05): kept.** The pane's page stayed hidden (the app window was not in view), so before and after were both measured in headless Electron with `cypress/probe/meridian-probe.cy.ts`. Same machine, only `meridian.js` swapped. 1440 px runs were invalid both times (rAF below 50 Hz headless at that size), and one run is shown per cell.

| Page, width | Frame median / p95 (ms), before → after | Arrival-to-legible p95 (ms), before → after | Headings split at 300 ms | Canvas px on text, before → after |
|---|---|---|---|---|
| Landing 1280 | 17.8 / 35.8 → 17.3 / 18.3 | 1174 → 312 | 3 → 1 | 0 → 0 |
| Landing 375 | 17.8 / 18.2 → 17.4 / 18.2 | 4617 → 108 | 3 → 0 | 0 → 0 |
| Landing 620 | 17.5 / 18.2 → 17.4 / 18.3 | 768 → 117 | 3 → 0 | 37 → 0 |
| Landing 1024 | 17.3 / 18.2 → 17.3 / 18.2 | 1155 → 128 | 3 → 0 | 13 → 0 |
| Studio 1280 | 17.3 / 18.1 → 17.6 / 18.2 | 1581 → 1379 (median 151 → 31) | 0 → 0 | 0 → 0 |
| Studio 375 | 18.1 / 18.2 → 17.5 / 18.0 | 1542 → 1091 (median 101 → 13) | 0 → 0 | 101 → 0 |
| Library 375 | 17.4 / 18.1 → 17.6 / 18.2 | 2583 → 2591 (median 2064 → 32) | 0 → 0 | 0 → 0 |

Long tasks: 0 everywhere, before and after. What the probe still counts as "not legible" on Studio and Library is not Meridian's doing: the Generate button is disabled at opacity 0.5 while the prompt is empty, the model descriptions are faint by design, and Library's edit/delete icons only show on hover (spec 016). The tab-switch and route-change "hidden" times did not change (2.7 s and 1.9 s). They come from Framer Motion entrance animations (`initial={{ opacity: 0, y: 20 }}` in `GeneratePost`, `PostHistory`, `RepurposeStudio`, and the landing hero), which also hold panels blank in a hidden pane. That is outside this spec's files; it is a follow-up for spec 014.

Look kept: while scrolling Landing at 1280, the canvas draws in 87 of 250 samples (112 before), with about a third of the pixels (no counters or labels). Brackets show around single cards (QA: landing demo card, AI Engine, Brief detail). In tight grids, brackets that would land on a neighbour are skipped (Step 2.3). qa-user passed must-not-break at 1280. The 375 checks were done headless because the pane's servers stopped during a pause.

**Step 3a measured (coordinator, 2026-12-05): kept.** Headless Electron, Steps 1–2 vs Steps 1–2 + 3a, with `meridian.js` swapped between runs. Settle used one real wheel notch, sent through the browser's debugger protocol (`Input.dispatchMouseEvent`, 100 px), on the Studio:

| Studio, one wheel notch | Wheel-to-95% (ms) | Motion settle after the page stops (ms) | Overshoot (px) |
|---|---|---|---|
| 1280, before → after | 69.5 → 78.3 (native scroll; run-to-run noise) | 66.6 → 0 | 0.1 → 0 |
| 375, before → after | 59.8 → 57.6 | 66.6 → 0 | 0.1 → 0 |

- Frame times, long tasks, arrival-to-legible and canvas pixels on text are unchanged at every valid width (three alternating runs).
- Landing 1280's frame p95 is noisy for the unchanged code too: 17.0 / 33.3 / 33.3 ms, against 32.5 / 20.4 / 33.2 ms with 3a.
- Reviewer finding, fixed before commit: an Euler step with the 3a constants diverges on frames longer than about 48 ms (a slow phone or a throttled tab). The silk spring now uses the exact closed-form critically damped step. Unit tests cover 16, 40 and 50 ms frames.

**Step 4 measured (coordinator, 2026-12-05): kept.** Headless, Step 3a vs Step 4, each page run twice per load with the second (warm) run compared. The first scroll after a load or a file swap costs about 5% dropped frames on both versions; an earlier cold comparison read that as a Step 4 regression at 375, and paired runs showed it equal.
- **Frames:** identical on every page and width.
- **Ruler pixels on text:** 0 at every width, including Landing 1440.
- **Studio ruler mode:** off at 375, 620 and 1024; ticks at 1280; full at 1440.
- **qa-user in the pane, visible at 60 Hz:** the same modes and 0 px on text. The readout stays in the margin beside the Voice Match card at 1440. Must-not-break passed, including a live generation with a voice (3.5 s).
- **Fixes made during the step:**
  - The gutter is measured against the scroller's client width, so the ruler never sits under a classic scrollbar.
  - `[data-meridian-ignore]` boxes (the "Writes for" marquee) block the ruler, plus one frame of travel.
  - Meridian's own canvas is never an obstacle.
  - A one-frame jump (tab switch, route change) is not counted as speed.
- **Left for the designer (M3):** the percentage reads as a 3-digit "094", close to the removed counter.

**Step 3b measured (coordinator, 2026-12-05): reverted; POSTL keeps native scrolling.** Headless, Studio, real wheel input through the debugger protocol, native vs `smooth: true, smoothness: 16, wheelMultiplier: 1`:

| Studio | Wheel-to-95%, native → smooth (ms) | Frames in motion, native → smooth | Largest single-frame step, native → smooth (px) |
|---|---|---|---|
| 1280, 1 notch | 88 → 244 | 1 → 16 | 100 → 23 |
| 1280, 3 notches | 240 → 352 | 3 → 25 | 100 → 31 |
| 375, 1 notch | 73 → 204 | 1 → 16 | 100 → 23 |
| 375, 3 notches | 257 → 375 | 3 → 25 | 100 → 31 |

- Frames, long tasks, legibility and ruler overlap were equal.
- Smooth mode spreads a notch over more frames, but it misses the spec's own bar (wheel-to-95% ≤ 200 ms) at both widths.
- Its wheel handler also takes every wheel event, including a trackpad's stream of small deltas, and glides on top of the OS's own momentum. That makes trackpads floatier, the opposite of what was asked.
- Headless Electron jumps a native notch in one frame. A real Chrome on Windows animates native wheel scrolling itself, so the native column understates how smooth native already is.
- `useMeridian` keeps Meridian's default `smooth: false`, and its test asserts it (criterion 2).

**Step 5 checked (coordinator, 2026-12-05): kept.** `cypress/probe/meridian-reduced.cy.ts` emulates `prefers-reduced-motion: reduce` through the debugger protocol. On Landing and the Studio, at 1280 and 375, it scrolls the page and checks every frame: no `canvas.mrd-cv`, no decode spans, and no text below 0.8 opacity outside `[data-meridian-ignore]` and disabled controls. It passes with Step 5. It fails on the previous code, which hid content at opacity 0 and faded it in.

### Step 1: readable on arrival (reveals, decode, stripes)
1. **Never hide what is already on screen.** At init, and at every rescan, an element that intersects the viewport is registered as revealed (`register(spec, true)`). Only content below the viewport is hidden and waits for its reveal. As a result, tab switches, data loads and the 300 ms start delay no longer blank panels. The reveal plays for content you scroll to, which is where the look lives.
2. **A watchdog that does not depend on rAF.** On every scroll event and rescan, a `setTimeout` (500 ms) forces any still-hidden element whose box is inside the viewport to its final state. Timers run, slowly, in hidden tabs, so screenshots of a background pane never show blank panels.
3. **Start earlier, finish fast:**

| Setting | Before | After |
|---|---|---|
| `threshold` | 0.88 | 1.0 (starts as the top enters the screen) |
| Duration: text / card / line / media | 1000 / 1300 / 1300 / 1650 ms | 200 / 240 / 200 / 260 ms |
| Stagger step / cap | 70 / 420 ms (first frame 110 / 1500) | 25 / 75 ms (first frame the same) |
| Decode `msPerChar` | `clamp(1500 / n, 16, 48)` | `clamp(160 / n, 3, 10)` (about 130–190 ms per heading) |
| Decode `WINDOW` / shuffle interval | 6 chars / 55 ms | 3 chars / 60 ms (fewer DOM writes) |
| Reduction while scrolling fast (`quick`) | as today | as today |

4. **Stripes on opacity, not clip-path.** The element reveals through opacity, using the existing `op = s` path (`:428`); `canClip` is no longer used for reveals. The stripe look stays on the canvas, drawn exactly as today: the scanlines below the beam, the beam and its afterglow (`:810-829`). The hologram flicker stays; it is opacity.
5. **No filters.** The image "develop" filter (`:431-437`) is replaced by the same opacity reveal. `chroma` defaults to 0 and its `drop-shadow` path is removed, so no animation sets `filter`.
6. **Decode legibility.** The decode now completes within about 200 ms, and the watchdog also unsplits any heading still split once it is fully on screen. No `.mrd-c` remains 300 ms after a heading enters the screen.

### Step 2: overlays keep the look and stay off text
1. **Reticle:** the corner brackets and side ticks stay (the "instrument" look), drawn outside the target's box (pad 9 px, as today). **The tag and size label ("DIV 343×248") is removed.** It shows internal HTML names that mean nothing to a user, and it is drawn on the content above. Removing it also closes the QA finding.
2. **Arrival counter:** the 000–100 number on cards and media (`:830-835`) is removed for the same reason: it sits on revealed text. Arrival brackets, beam and scanlines stay.
3. Rule after this step: once an element is legible, no Meridian graphic is drawn inside its box. The only exception is the ruler, which Step 4 keeps out of boxes.

### Step 3: less floaty, smoother scrolling
Two changes, measured and kept or reverted separately:
1. **3a: silk springs.** `silk` 0.6 → 0.25 (elements trail at most about 5 px at 2000 px/s instead of about 13 px). The spring becomes critically damped: damping ratio 0.62 → 1.0, `STIFF` 150 → 300. Reason: no overshoot, and settling in about 0.2–0.3 s instead of about 0.5 s with a wobble. Target: motion settle ≤ 300 ms, overshoot ≤ 1 px.
2. **3b: smoothing on, snappier.**
   - `smooth: true`, `smoothness` 9 → 16, `wheelMultiplier` stays 1.
   - Reasoning: the glide closes `1 - e^(-smoothness·dt)` of the gap each frame. At 9 a 100 px notch takes about 330 ms to reach 95% and about 650 ms to stop, which is floaty. At 16 it takes about 190 ms to reach 95% and about 330 ms to stop, close to Chrome's own smooth wheel, but with one continuous curve that the silk and warp read cleanly. `wheelMultiplier` 1 keeps the distance per notch identical to native scrolling. Lower values make long pages feel slow; higher values overshoot targets. Smoothness does not change distance.
   - **Keep 3b only if all of these hold:** wheel-to-95% ≤ 200 ms; frame p95 no worse than 3a by more than 1 ms; the result draft box (`max-h-[55vh]`), textareas and other nested scroll areas still scroll natively (`nestedCanScroll`); keyboard scrolling (Space, arrows, Page keys) works and Space on buttons and tabs still activates them; qa-user's judgement with the `computer` scroll action at 1280 and 375 is "not laggy". Touch scrolling is not intercepted either way. If any of these fails, revert to `smooth: false` and record why in STATUS.md.
3. `warp` (a transform) and `depth` (opacity) are unchanged.

### Step 4: the ruler returns where there is room
1. `useMeridian` stops passing `ruler: false`. The spec 017 test is updated to expect the new rule.
2. Meridian computes the **right gutter** = `VW −` the largest right edge among the registered elements. It does this at init, resize and rescan, from rects it already reads, so there are no new per-frame layout reads. The ruler then draws in one of three modes:
   - **Full** (ticks, caret, percentage, PX/S): gutter ≥ 104 px. The caret's speed growth is capped at `gutter − 104` px (at most 40), so the readout never moves into content.
   - **Ticks only** (no numbers, caret 16 px fixed): 40 ≤ gutter < 104.
   - **Off**: gutter < 40, or `VW < 640` (phones and narrow windows have no gutter, and touch has no wheel to report).
   
   Expected: 375 / 620 / 1024 off; 1280 ticks only; 1440 and wider full, on the Dashboard. The landing page may differ, and that is fine as long as nothing overlaps.
3. The mode logic is a small pure function (`rulerMode(vw, gutter)` → `'full' | 'ticks' | 'off'`, plus the caret cap) exported for tests. Its form is the engineer's choice.

### Step 5: prefers-reduced-motion
With `(prefers-reduced-motion: reduce)`:
- `reveal: false`: nothing is hidden, nothing fades, there is no decode.
- `smooth: false` (native scroll), `silk`, `warp`, `chroma`, `depth` all 0, and no canvas is created (no brackets, reticle, ruler or streaks).
- The existing live listener (`:1222-1224`) still re-inits when the setting changes.
- The file header comment ("turns everything into a quiet fade", `:43-44`) is updated to say it turns the motion off.

## Comparison protocol (every step)
1. Measure on the commit before the step and on the step, same machine, front tab, valid `check()`, light theme. Do each page and width twice; use the better run of each.
2. Pages:
   - **Landing** (`/`, signed out);
   - **Studio with a draft and Voice Match** (seed user, emulated stack, 1 generation, reused for every run);
   - **Library** (seed posts).
3. Widths: **1280 × 800** (desktop), **375 × 812** (mobile); for the ruler also 620, 1024 and 1440.
4. **Revert rule.** A change is reverted, alone, if any of these happens against the previous step:
   - median frame interval worsens by > 1 ms;
   - p95 worsens by > 2 ms;
   - dropped-frame share rises by > 2 points;
   - long tasks during scroll increase;
   - arrival-to-legible or hidden-on-screen worsens;
   - qa-user judges a screenshot or the scroll feel worse.
   
   The revert and the reason go into STATUS.md, together with the table.
5. Screenshots: each page at scroll 0, 50% and 100%, taken 1 s after stopping, before and after, at 1280 and 375. Plus one mid-scroll screenshot at 1440 and 375 for the ruler.

### Before/after table (qa-user fills in; one table per page, Studio shown)

| Metric (Studio with draft) | Target | 1280 before | 1280 after | 375 before | 375 after | Pass |
|---|---|---|---|---|---|---|
| `check()` valid (visible, idleHz) | valid | | | | | |
| Median frame interval in `scrollRun` (ms) | ≤ 18.2 (≥ 55 fps); on > 60 Hz displays ≤ 1.1 × idle period | | | | | |
| p95 frame interval (ms) | ≤ 22 desktop, ≤ 28 at 375 | | | | | |
| Dropped frames (%) | ≤ 3 | | | | | |
| Long tasks during scroll (count / ms) | 0 / 0 | | | | | |
| Arrival-to-legible p95 / max (ms) | ≤ 300 / ≤ 400 | | | | | |
| Hidden-on-screen after reload / tab switch / data load (ms) | 0 / 0 / 0 (≤ 500 with a hidden pane, via the watchdog) | | | | | |
| `.mrd-c` present 300 ms after a heading enters | none | | | | | |
| Wheel-to-95% for 1 notch (ms) | ≤ 200 | | | | | |
| Motion settle / overshoot (ms / px) | ≤ 300 / ≤ 1 | | | | | |
| `rulerOverlap()` pixels on text or controls | 0 | | | | | |
| Ruler mode seen (off / ticks / full) | 375 off, 1280 ticks, 1440 full | | | | | |
| Screenshots worse? (yes/no + why) | no | | | | | |

## Out of scope
- Replacing Meridian or adding any scroll or animation library.
- Colours: the palette still comes from `--c1..--c3`. The M3 identity, the mesh and its blob animation, fonts.
- `streaks` stays off. The `warp` and `depth` values are not changed.
- Landing hero and "Writes for" sections stay `data-meridian-ignore`.
- The COMPANY.md M3 roadmap row still says "Meridian effects removed". The 2026-12-05 decision-log row supersedes it. The main session should align the row's wording; this spec does not depend on it.

## Flag
none. Instead, each step is its own commit, so a single step can be reverted. Steps 1–2 can share one commit, as can Steps 3–5, if every measurement in them passes. Nothing here needs paid AI credits, Render or Firebase.

## Acceptance criteria
1. **Unit tests** (vitest; stub `Element.prototype.animate` with a recorder and `matchMedia`, then re-import the module):
   1. Across init, a scripted sequence of frames and destroy, no keyframe passed to `animate` contains any property other than `transform`, `translate`, `scale` or `opacity`.
   2. An element inside the viewport at init, and one added inside the viewport and rescanned, never receives an opacity keyframe below its base opacity.
   3. With `requestAnimationFrame` never firing, a hidden element scrolled into the viewport reaches its final state within 600 ms of fake timers (the watchdog).
   4. Reduced motion: no `animate` calls, no `canvas.mrd-cv` in the DOM, and `instance.options` shows `reveal: false`, `smooth: false`.
   5. `rulerMode`: (375, any) → off; (620, any) → off; (1280, 64) → ticks; (1440, 144) → full with caret cap 40; (1440, 110) → full with caret cap 6; (1280, 30) → off.
   6. The reticle draws no text. Spy on the canvas context's `fillText` while a reticle is locked: no calls outside the ruler.
2. `useMeridian` test: Meridian is initialised **without** `ruler: false` and with `smooth`, `smoothness`, `wheelMultiplier` and `silk` as finally kept (3b kept: `smooth: true, smoothness: 16, wheelMultiplier: 1`; 3b reverted: `smooth` false). The test is updated from spec 017 criterion 1.
3. `node --check src/lib/meridian.js` passes (the file is full of regexes; see CLAUDE.md), and `meridian.d.ts` matches the options.
4. **Gate:** `npm run test:unit`, `npx tsc --noEmit -p .`, `npm run build`, `cd backend && npm run build`, `node backend/scripts/voice-profile.test.mjs`.
5. **qa-user, emulated stack, seed user, at most 2 generations:** fills in the before/after table for Studio, Landing and Library at 1280 and 375. Every target is met, or the step that missed it was reverted and the reason is in STATUS.md.
6. **qa-user, ruler:** screenshots mid-scroll at 375, 620, 1024, 1280 and 1440 on the Studio with a draft. `rulerOverlap()` reports 0 at every width. No readout is over the Voice Match score, the voice picker or the download button.
7. **qa-user:** no "DIV …×…" or other tag/size label, and no 000–100 counter, appears anywhere. Corner brackets still appear around a card when scrolling stops near it (the look is kept).
8. **qa-user, reduced motion:** with the OS or browser reduced-motion setting on (or via the Cypress spec with emulated media, if the pane can't set it), scroll Studio and Landing. All content is visible immediately; there are no brackets, beams, decode or ruler; scrolling is native.
9. **qa-user, hidden pane:** reload the Studio, switch tabs Studio → Library → Studio, then take a screenshot with the pane in the background. No blank panels and no glyph placeholders.

## Must not break
- Sign-in.
- Generation with and without a voice.
- Repurpose.
- History.
- Voice saving, and campaign saving with `VITE_FLAG_CAMPAIGNS=true`.
- Scrolling:
  - nested scroll areas (the result draft box, textareas, menus and dialogs) scroll natively;
  - keyboard scrolling works;
  - Space and Enter on buttons and tabs still activate them (spec 016);
  - anchor links still land under the navbar;
  - print shows full text.
- Meridian still runs on every page, with its brackets, beams, scanlines, decode, warp and ruler (where there is room). Its look is kept, not removed.
