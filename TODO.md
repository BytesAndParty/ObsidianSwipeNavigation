# TODO - Swipe Navigation Plugin

## v1.1 Rework: Bugs, Handling & Feel

Started 2026-10-14 after a code review. Findings are numbered F1–F51; the phases below reference them. Overview, order and decisions: [PLAN.md](PLAN.md).

**Handover 2026-10-15 (evening):** everything is committed on `main` (not pushed). Build green, `bun test` 47 of 50 green. Phase 2 is work in progress, Phase 3 is a draft, nothing is tested on a device yet. Where things stand, what was tried and how to continue: [PLAN.md → Übergabe](PLAN.md#übergabe-stand-2026-10-15-abends).

**2026-10-16:** F35, F36, F38, F39 and F40 implemented, device test pending. First real recordings are in `test/fixtures/traces/` and analysed (F41 to F46). `bun test`: 57 green, 7 red (the 3 known unit tests plus 4 replay tests whose expectations assume one direction per trace, F45). Three-finger is parked (F46).

Legend: `[ ]` open · `[~]` implemented, waiting for a test on a real device · `[x]` done · `[-]` obsolete

**Root cause of most problems:** `wheel` events cannot tell "finger resting", "finger lifted" and "momentum" apart, so the 200 ms idle timeout is wrong in both directions (F1, F2). On top of that the plugin did not check *where* a swipe happens (F5–F9).

### Findings

#### Bugs

- [~] **F1 Momentum delays and forces navigation.** After lifting, macOS keeps sending inertial wheel events for up to ~1 s. They extend the idle timer and add to the distance: navigation fires late, short swipes still trigger, cancelling barely works. Now: the release is inferred from the shape of the speed (one speed step freezes the swipe, a second step of equal duration confirms momentum), the frozen state decides and the rest of the momentum is swallowed. See F29 and PLAN.md for the history.
- [~] **F2 Pausing mid-swipe commits.** Holding the fingers still for >200 ms counts as release; moving back afterwards starts a new gesture that may navigate the other way. Now: the idle timeout is only a 400 ms fallback.
- [x] **F3 `navigationLocked` was dead code**: set and cleared in the same function. Removed.
- [x] **F4 Three-finger mode navigated twice.** Obsidian's main process already maps the `BrowserWindow` `swipe` event to `history.back()`/`forward()`, which Obsidian routes to the active leaf's history (confirmed in `obsidian.asar`, Obsidian 1.14.4). Mode removed, settings now explain the built-in macOS option.
- [~] **F5 Horizontally scrollable content scrolled *and* navigated** (code blocks, wide tables, editor without line wrap, Kanban, zoomed PDF). Now: if the content under the pointer can still scroll in the swipe direction, the whole gesture scrolls; swiping navigates only at the edge (like Safari).
- [~] **F6 Swipes over modals, settings, menus or sidebars navigated the note in the background.** Now only panes in the main area (and pop-outs) navigate.
- [~] **F7 Split view navigated the focused pane, not the one under the pointer**; the indicator sat at the window edge. Now the pane under the pointer navigates and the indicator sits at its edges.
- [~] **F8 Shift + mouse wheel and tilt/thumb wheels navigated** (one notch = 100–120 px). Now gestures starting with a modifier key, a line/page delta or a 120-multiple `wheelDeltaX` are ignored. Heuristic: validate with Phase 0 traces.
- [~] **F9 Pop-out windows had no swipe support.** Listener and indicators now follow every window.
- [-] **F10 Three-finger indicator flash was invisible** (both states set in the same frame). Obsolete with F4.
- [~] **F11 Reversing direction left the previous indicator visible.** Now reset on direction change.
- [-] **F12 Silent fallback from three- to two-finger mode.** Obsolete with F4.
- [~] **F13 Direction swapped with natural scrolling off** (Chromium does not expose `directionInvertedFromDevice`). New setting "Reverse swipe direction".
- [~] **F26 Mouse heuristic rejects trackpad gestures.** Chromium reports a trackpad's `wheelDeltaX` as −3 × `deltaX` on macOS (40 px per 120-unit tick) and −1 × `deltaX` on Windows precision touchpads, so trackpad events with `deltaX` ±40/±80 (macOS) or ±120 (Windows) looked like mouse notches and the whole gesture was ignored. Now a 120-multiple only counts as a notch if its ratio to `deltaX` is neither 3 nor 1 (`src/input.ts`, shared with the analysis script). Still misses high-resolution mice and notches at a page zoom other than 100 %.
- [~] **F27 Reversing in one large event overshoots.** On a direction change the accumulated delta restarted at the last event's delta instead of the distance past the start point. Now: the offset counts from the gesture start, without reset.
- [ ] **F28 Swipe distance depends on Obsidian's zoom.** Chromium divides all deltas by the page zoom, so at 150 % a swipe needs 1.5 × the finger travel. Fix needs a reliable source for the zoom factor. → after the device test

#### Handling & feel

- [~] **F14 Activation needs one event with ≥25 px.** Depends on the refresh rate (120 Hz → half the delta per event); slow deliberate swipes never activate; deltas before activation are lost. Now: the swipe activates with the axis lock and counts from the first event.
- [~] **F15 No axis lock.** The 2.5:1 ratio is checked per event, so diagonal swipes flicker in and out. Now: the axis is locked after 12 px for the whole gesture.
- [ ] **F16 Weak indicator feedback.** Linear opacity (barely visible at 30 %), arrow only at 100 %, no resistance past the threshold, no hysteresis (ready state flickers), no feedback when there is no history. Hysteresis done in Phase 2; the rest is drafted in `src/SwipeIndicator.ts`, not wired yet. → Phase 3
- [ ] **F17 `animating` class stays for 250 ms**, so a gesture started right after the previous one lags behind. Drafted in `src/SwipeIndicator.ts`. → Phase 3
- [~] **F18 Cooldown silently drops a quick second swipe** although the indicator showed "ready". Now: no cooldown, a gesture navigates at most once.
- [ ] **F19 No transition after navigating**; content just swaps. → Phase 3 (optional)

#### Code & release

- [x] **F20 Deprecated `workspace.activeLeaf`.** No longer used; the pane comes from the event target.
- [ ] **F21 Inline styles and `querySelector` on every wheel event**; `width` forces layout. Use CSS variables + `transform`, batch per frame. Drafted in `src/SwipeIndicator.ts`. → Phase 3
- [x] **F22 `log()` ignored debug mode.** Now only logs with debug mode on.
- [x] **F23 `h2` heading in the settings tab** (rejected in review). Uses `setHeading()` now.
- [ ] **F24 Plugin ID contains "obsidian"**, which the community submission check rejects. → Phase 4
- [x] **F25 Stale docs.** README links the deleted `TEST.md` and `install-to-vault.sh`; `CLAUDE.md` points to a test vault that no longer exists and describes the old architecture. Updated 2026-10-15: README, DEVELOPMENT.md, DISCLAIMER.md, manifest description, `CLAUDE.md`.

#### Review of Phase 2 (2026-10-15)

Found by an independent subagent review of the first recognizer version; F29 was a blocker.

- [~] **F29 Finger deceleration taken as momentum.** The first version treated any 4 decreasing deltas after a peak as momentum. Deliberate swipes cancelled (a 220 px stroke, a steady 400 px swipe at 120 Hz), and cancels navigated twice: the reversal started a new gesture that navigated the other way. Now (v3): one speed step only freezes the swipe, a second step of equal duration confirms momentum, anything else resumes the swipe. A reversal during settling never starts a gesture (F39). 3 recognizer tests still fail, see PLAN.md.
- [~] **F30 Indicator showed "ready", the release cancelled.** Momentum events added to the offset before they were detected; the decision then used the earlier peak. Now the decision uses the frozen state, which is exactly the progress shown last (test "the decision always matches the progress shown last").
- [~] **F31 A second swipe during momentum was swallowed.** Ending the settling phase needed one event of ≥ 4 px and > 1.5 × the previous one; a smooth ramp never met that. Now two rises in a row above 1.25 × the slowest momentum + 0.05 px/ms start a new gesture, which takes along the movement since the low point. Tests at 60 and 120 Hz.
- [~] **F32 Parameters per event depended on the refresh rate.** A minimum peak of 4 px per event meant swipes slower than 0.48 px/ms at 120 Hz never counted as momentum, so momentum pushed them over the threshold. Now all parameters are in ms and px/ms. Slow swipes with integer deltas (4–5 px per event) remain noisy.
- [~] **F33 A swipe right after vertical scrolling was swallowed.** The swipe's own events kept the rejected vertical gesture alive, so a longer gap would not have helped; the old version allowed it. Now a clearly horizontal event (≥ 2 px, ≥ 2:1) starts a new gesture after a pause of ≥ 50 ms or once the vertical speed fell to ≤ 50 % of its peak. A swipe into fast vertical momentum is still swallowed until it slows down.
- [~] **F34 Double navigation after a blocked main thread.** Chromium coalesces queued wheel events; a coalesced momentum event counted as re-acceleration and started a second swipe. The gesture timer can also end a gesture before queued events are dispatched. Now a new gesture must speed up beyond 1.2 × its first event's speed (delta / time since the previous event) before it can swipe, and settling needs two rises in a row. Tests for both cases.
- [~] **F35 Context check on a vertical first event was too strict.** With `deltaX = 0` at the gesture start, horizontally scrollable content rejected the gesture in both directions. The old version accepted it at the left edge, and Chromium latches a vertical start to a vertical scroller anyway. Now the scroll-container check is skipped when `deltaX` is 0 (`canScrollHorizontally` in `src/context.ts`). Tests in `test/context.test.ts` with DOM fakes.
- [~] **F36 Gesture timer ran on the main window.** If the main window is hidden while the user works in a pop-out, background throttling can delay the release by about 1 s. Now the gesture timer (`scheduleGestureTimer` in `src/main.ts`) runs on the window of the wheel events and moves to the main window if that pop-out closes. The release timer in `SwipeIndicator` runs on the indicator's window; moving the indicator to another window ends a running release. No tests (needs Obsidian's windows).
- [~] **F37 Tests passed for the wrong reason.** Nearly all used constant speeds with instant stops and reversals. Rewritten with minimum-jerk finger strokes, geometric momentum, integer deltas with carry, speed jitter, 60/120 Hz, coalesced events, the timer path and the callback order. Real traces are still missing.
- [~] **F38 `analyze-traces` assigned markers to two rows.** The 500 ms marker tail was not capped at the next gesture, and the 150 ms split cut one recognizer gesture (a hold under 400 ms) into two rows. Now a row's markers end at the next row's first event, and while the recorded markers show a swipe (horizontal axis lock, no release yet) only a 400 ms pause splits. Without markers the 150 ms gap applies as before. Checked with a synthetic trace, real traces pending.
- [~] **F39 A reversal during settling could still start a gesture.** The speed along the momentum turned negative during a reversal; when the reversal slowed down, two rises in a row counted as re-acceleration and started a gesture in the opposite direction, which could navigate if it covered the threshold. Found while writing the handover. Now `followTrail` clamps the speed along the momentum at 0. The reversal is not carried into a following gesture either, it starts at the turning point (with the clamp alone, a short swipe back after a long reversal started "forward" and ready). Tests at 60 and 120 Hz: misdetected release followed by a 400 px reversal, and a short swipe after it.
- [~] **F40 A swipe the other way right after a swipe was swallowed (reported as "focus lost after navigation").** Robert: after the navigation the focus is no longer on the document, so the gesture cannot be done twice in a row. Focus is not the cause: wheel events go to the element under the pointer regardless of focus, all 32 recorded gesture starts were accepted, and the events after a navigation reach the document. Obsidian's `history.back()` only focuses the editor when the restored state has a cursor (editing mode), the plugin never moves focus. The traces show the cause instead: back, then forward while the momentum still runs (`back-fast` at 1739 ms, `three-finger` at 7818 ms, after 46 and 43 ms without events). In settling, movement against the momentum counts as speed 0 (F39), so the forward swipe was swallowed until the 150 ms pause; in `three-finger` it took three tries. Now movement against the momentum after a pause of at least 40 ms (`TOUCH_DOWN_PAUSE_MS` in `src/GestureRecognizer.ts`; touching the trackpad stops the momentum) starts a new gesture from rest. A reversal without such a pause still never starts one; the F39 tests reverse after 25 ms (120 Hz) and 33 ms (60 Hz), so the margin is small. The 40 ms are provisional, tune them with the traces (step 4). Tests at 60 and 120 Hz; replaying the traces, both swallowed swipes now navigate forward.

#### Findings from the first recordings (2026-10-16)

Five traces (macOS, 120 Hz, DPR 2, Obsidian 1.14.4 on Chrome 150, sensitivity 40 = threshold 120 px), analysed by a subagent. Robert often did not perform the scenarios as specified (he swiped back and forth to prepare, the history had only 2 notes, some swipes ran on Home with no back history), so intent was reconstructed from the raw data. Confirmed: `wheelDeltaX = -3 * deltaX` in 97.4 % of the events with movement, all deltas are integers, event interval median 8.3 ms.

- [ ] **F41 The v3 speed-step ratio does not separate momentum from a slowing finger.** PLAN.md assumed a ratio of 1.0 for momentum; measured is 0.8 to 0.95 (25 to 58 % of the start points fall below the 0.85 threshold). A finger that stops without momentum gives 0.27 to 0.66, but 18 to 32 % of its start points are at or above 0.85. The recognizer confirmed "momentum" five times on a slowing finger (ratios 1.01 to 1.65). Consequence: in `back-cancel` #2 (3022 to 3617 ms) the cancel navigated (ready at 3446 ms, confirmed at 1.57, then the finger moved back +116 px, swallowed in settling). That is F29 again. → step 3/4: rebuild the release detection, see PLAN.md
- [ ] **F42 Slow momentum with plateaus is not recognised, navigation comes late.** Integer deltas give plateaus (`3 x11`, `2 x12`). In `back-cancel` #3 (ready at 4846 ms) five freeze/resume cycles all ended as "too fast" (0.24 to 0.74), the timeout committed at 6025 ms, 1.18 s after ready. This was no hold: the events ran without a gap and ended with the natural momentum signature. In general the commit comes 58 to 409 ms after the speed peak (median about 150 ms, 7 of 18 above 240 ms), and the state grew by 23 to 1914 px between the first freeze and the commit (the F1 risk; no recorded case shows it just above the threshold). → step 3/4
- [ ] **F43 Basis for the new release detection: what real momentum and finger touch-down look like.**
  - Momentum is not strictly geometric: half-life 225 to 234 ms from 8 to 4 px/ms (about 0.95 per 60 Hz frame), 92 to 175 ms below 4 px/ms (0.88 to 0.94, typically 0.915). It lasts 650 to 1180 ms from the peak to the last event.
  - Natural end, identical in 6 of 6 clean cases: about 5 x 1 px at 16.7 ms spacing, then 3 x 1 px at 33 ms, then 1 px after about 67 ms.
  - Abrupt end at 2 px per event or more means the finger touched down or stopped.
  - Touch-down signature (5 cases): abrupt stop, gap of 42 to 60 ms, then a ramp starting at +-1 px. After a real pause every movement starts with +-1 to +-3 px (14 of 14).
  - No 60 Hz recording exists yet, so everything is 120 Hz only.
- [ ] **F44 `analyze-traces` counts (0,0) events.** They bridge pauses and merge gestures (one row covered 6 gestures over 5.7 s). The recognizer skips them. Fix in `splitGestures` and `decayingTailLength`. Also: the column `tail↓` in the output was misread once, the 271 to 383 values are the `zero` column.
- [ ] **F45 Replay expectations do not fit real recordings.** `test/replay.test.ts` expects one direction per scenario, so 4 of the 5 traces fail (the cause is Robert's preparation swipes, not only recognizer errors). Proposal: expectations per time window `{from, to, expect: back | forward | none, note}`, checking the recognizer's decision (`navigate` plus direction) because the replay knows no history; known errors marked `todo`. Suitable: `back-cancel` (most valuable), `back-fast`, `back-slow`, `scroll-then-swipe`. Missing recordings: hold then lift, forward, 60 Hz, a long history so no preparation swipes are needed.
- [-] **F46 Three-finger recording is unclear, parked (2026-10-16).** `three-finger.json` has 981 events with dx = dy = 0 in 17 series (only in this recording), strokes break off mid-motion, 3 short strokes back did nothing and 2 forward swipes were swallowed. Obsidian's own `swipe` navigation never fired (at least 7 times it should have). Not proven: how many fingers were used and which macOS setting was active (the recorder does not capture either). Robert decided to leave three fingers out for now. If it comes back: record `three-finger-native` (plugin off, macOS "Swipe between pages" on two or three fingers) and `three-finger-plugin` (plugin on), 5 notes in the history, and have the recorder store the macOS setting or ask for it.

#### Findings of 2026-12-30

- [~] **F47 Stacked tabs scrolled *and* navigated.** The scroll check stopped at the pane, but stacked tabs scroll in a container around the panes. Now the check walks on to the document root. Checked in Obsidian 1.15.1 with injected scroll events: scrolls inside the stack, navigates only at its edge.
- [~] **F48 A pop-out opened after the Mac slept could disable swiping in the main window.** Every window has its own `performance.timeOrigin`; after sleep a pop-out's timestamps were ahead by the sleep time, so no gesture in the main window ended until its clock caught up. Now pop-out times are converted to the main window's clock (`src/clock.ts`), and the recognizer starts over without navigating if time jumps back by more than `gestureGapMs`. Checked in Obsidian with a time origin shifted by 1 h; not checked with real sleep.
- [~] **F49 Swipes navigated before the fingers lifted.** Reported: resting past the threshold navigated after 400 ms (the release fallback). On macOS the lift now decides, from two signals that complement each other. Checked in Obsidian 1.15.1 and 1.16.2 with injected AppKit events that carry scroll phases; no real trackpad recording yet.
  - `WheelEvent.momentum`: `true` from the first momentum event, so a slowing finger is no longer taken for momentum (F41). On by default from Chromium 151 (Electron 44 has 152). Obsidian 1.15.1 has Chromium 150 and needs `--enable-blink-features=WheelEventMomentum`.
  - Electron's `webContents` `input-event` over `electron.remote`: `gestureScrollEnd` about 100 ms after a lift without momentum, nothing while the fingers rest. Works without the flag. Every event costs a message from the main process, so `ScrollEndWatcher` only listens during a horizontal swipe.
  - With both, nothing is inferred and no timer navigates. Without the flag, a lift into momentum is still inferred (v3): a finger that slows down like momentum can navigate before it lifts, and momentum can push a short swipe over the threshold.
  - With `input-event`, a swipe stays on the side where it started, as in browsers: moving back too far while cancelling no longer navigates the other way.
  - Open: feed `mom` and `inputEvents` into `test/replay.test.ts` once recordings with them exist.
- [~] **F50 Recordings were easy to lose.** Nothing was saved unless "● REC" in the status bar was clicked, and the hint disappeared after 10 s. Now the notice stays with a "Stop and save" button, the settings have a "Start recording" button, and disabling the plugin saves a running recording.
- [x] **F51 Setting rows without padding in Blue Topaz.** The theme sets `.vertical-tab-content .setting-item { padding: 8px 0 }`, from before Obsidian gave the rows a background. Obsidian's own settings are not affected because they use setting groups. Now `styles.css` restores the padding for this tab.

### Phase 0: Measure

Tune with recorded input instead of guessing.

- [x] Gesture recorder (debug mode): commands "Start gesture recording" / "Stop gesture recording", scenario picker, "● REC" in the status bar (click to stop), trace JSON saved to `<vault>/.obsidian/plugins/obsidian-swipe-navigation/traces/`
- [x] Markers on the same clock: gesture start (accepted / rejected + reason), swipe activated, threshold, gesture end, navigate, file-open
- [x] Phase 2 markers: axis lock, release (reason, decision, velocity)
- [x] `bun run analyze-traces <folder>`: one row per gesture (events, duration, Σdx/Σdy, max delta, event interval, zero-delta events, decaying tail, markers)
- [x] Analysis shows the `wheelDeltaX / deltaX` ratio per gesture and counts notches with the F26 rule (F26)
- [ ] Install the build in the test vault (`UnfilteredMe`, see PLAN.md); remove the stale `swipe-navigation` folder with the same plugin ID first
- [ ] Record each scenario on the MacBook (also on an external 60 Hz display if available):
  - [ ] Swipe back: slow
  - [ ] Swipe back: quick flick
  - [ ] Swipe back: hold, then lift
  - [ ] Swipe back: cancel
  - [ ] Swipe forward
  - [ ] Vertical scrolling
  - [ ] Scroll, then swipe back right away (gap between vertical momentum and the swipe)
  - [ ] Diagonal scrolling
  - [ ] Wide code block or table
  - [ ] Canvas panning
  - [ ] Mouse: Shift + wheel
  - [ ] Mouse: horizontal wheel
  - [ ] Three-finger swipe (expect exactly one `file-open` per swipe)
- [ ] Windows Precision Touchpad recordings (if a machine is available)
- [ ] Evaluate:
  - [x] Does Chromium send a zero-delta event when the fingers lift? macOS: no, the phase-ended event is dropped before JS (Chromium source, see PLAN.md). Windows: maybe a (0,0) event at fling begin (`zero` column in Windows traces).
  - [ ] Momentum tail: decay ratio per event and length, compared with a finger that slows down (most important: "cancel" and "hold, then lift")
  - [ ] Confirm the `wdx/dx` ratios from the Chromium source on real devices: macOS trackpad 3, Windows precision touchpad 1, mouse notches 120 per notch (validates the F8/F26 heuristic)
  - [ ] Deltas per event at 60 Hz vs. 120 Hz
- [ ] Copy representative traces to `test/fixtures/traces/` for the Phase 2 replay tests
- [ ] Tune the Phase 2 parameters with the replay tests

### Phase 1: Quick fixes (low risk)

- [x] Remove three-finger mode, explain the built-in macOS option in settings (F4, F10, F12)
- [x] Drop the legacy `swipeMode` key when loading settings
- [~] Decide once per gesture whether it may navigate; the decision holds until the gesture ends, including momentum (`src/context.ts`)
  - [~] Ignore modifier keys and mouse-wheel notches (F8)
  - [~] Only panes in the main area or pop-outs; nothing over modals, menus, sidebars (F6)
  - [~] Setting "Disabled in views", default `canvas, graph, localgraph, excalidraw`
  - [~] Scroll-container check in the swipe direction (F5)
- [~] Navigate the pane under the pointer via its own history, indicator at its edges (F7, F20)
- [~] Setting "Reverse swipe direction" (F13)
- [~] Pop-out windows: attach on `window-open`, detach on `window-close`, move the indicators into the swiped window (F9)
- [x] Remove `navigationLocked` (F3); reset the previous indicator on direction change (F11)
- [x] `log()` respects debug mode (F22); settings headings via `setHeading()` (F23)
- [~] Mouse heuristic: a 120-multiple `wheelDeltaX` only counts as a notch if it is not 3 × `deltaX` (F26)
- [ ] Device test pass:
  - [ ] Normal swipe back / forward still works
  - [ ] Split view: hovering the other pane navigates that pane, indicator at its edges
  - [ ] Wide code block / table: scrolls first, navigates only from the edge
  - [ ] Canvas: panning never navigates
  - [ ] Settings modal, command palette, sidebars: no navigation
  - [ ] Shift + mouse wheel: no navigation
  - [ ] Pop-out window: swipe works, indicator appears there
  - [ ] "Reverse swipe direction" swaps back/forward
  - [ ] Three-finger swipe (macOS setting on): exactly one step back

### Phase 2: New gesture engine (core of the feel)

Built before the recordings; all numbers are provisional until the traces are in. Current design and history: PLAN.md, Phase 2 and Übergabe.

- [~] DOM-free `GestureRecognizer` fed with `{ t, dx, dy }`, wired into `main.ts` (callbacks `axis`, `progress`, `release`, `end`; timer calls `tick()`)
- [~] States: idle → tracking → swiping (axis locked) / rejected → releasing (pending, display frozen) → commit / cancel → settling
- [~] Context decided at the first event of every gesture, a rejected gesture stays rejected until it ends (including momentum)
- [~] Axis lock after the first 12 px of total movement, horizontal if |Σdx| ≥ 2 × |Σdy| (F15)
- [~] Activation with the axis lock instead of a velocity threshold, counted from the first event (F14); a new gesture must speed up first (F34)
- [~] Offset from the gesture start, direction changes across the start point without reset (F27)
- [~] "Ready" with hysteresis: ready at 100 %, back off below 85 %
- [~] Release v3: equal speed steps (peak → 80 % → 64 %, interpolated), second step ≥ 0.85 × the first confirms momentum, otherwise resume; decision on the frozen state (F1, F29, F30)
- [~] Flick from 40 % with ≥ 1.5 px/ms, measured as the fastest velocity since the last change of direction; flicking back always cancels
- [~] Idle timeout only as a fallback: 400 ms, so a short hold mid-swipe does not commit (F2)
- [~] Settling: momentum swallowed until a 150 ms pause; two rises in a row start a new gesture with the movement since the low point; a single jump does not (F18, F31, F34); movement against the momentum after a 40 ms pause starts one too (F40)
- [~] Vertical scrolling gives way to a clearly horizontal event after a pause or once it slowed down (F33)
- [x] Remove the obsolete constants (`SWIPE_COOLDOWN`, `MIN_VELOCITY_TO_ACTIVATE`, `DIRECTION_RATIO`, `GESTURE_IDLE_TIMEOUT`)
- [x] Realistic synthetic tests (F37); replay test for `test/fixtures/traces/` that runs once traces exist
- [ ] Fix the 3 failing tests (analysis and ideas in PLAN.md → Übergabe)
- [~] Fix F35, F36, F38, F39
- [ ] Tune the parameters with recorded traces until the replay tests pass
- [ ] Second review round by an independent subagent

### Phase 3: Safari-like feedback

Drafted in `src/SwipeIndicator.ts` and `src/SwipeIndicator.draft.css`, not wired into `main.ts` yet. Steps: PLAN.md → Übergabe → Phase 3 einbauen.

- [x] Draft: round indicator with an arrow icon that slides in from the edge of the swiped pane, with rubber-band resistance (F16)
- [x] Draft: short pop + accent fill when "ready" (hysteresis from Phase 2)
- [x] Draft: greyed out with strong resistance when there is no history
- [x] Draft: `SwipeIndicator` class with CSS variables + `transform`, updates batched per animation frame, icon created once, a new swipe takes over a running release animation (F17, F21)
- [x] Draft: respect `prefers-reduced-motion`
- [ ] Wire `SwipeIndicator` into `main.ts`, replace the indicator block in `styles.css`, delete the draft CSS file
- [~] Release timer on the swiped window (F36)
- [ ] Review by an independent subagent
- [ ] Check on the device: light and dark theme, reduced motion, split view, pop-out, no history
- [ ] Optional, not in this round: content follows slightly, new note slides in after navigating (F19)

### Phase 4: Release

- [ ] New plugin ID without "obsidian", e.g. `trackpad-swipe-navigation` (F24). Needs Robert's decision: the plugin folder, settings and trace path move
- [x] README, DEVELOPMENT.md, DISCLAIMER.md, manifest description (F25)
- [x] `minAppVersion` check: 1.0.0 still fits (newest API used: `setActiveLeaf(leaf, params)`, 0.16.3)
- [ ] Bump the version to 1.1.0 in `manifest.json`, `package.json` and `versions.json`
- [ ] Test matrix: macOS 60/120 Hz, natural scrolling on/off, Magic Mouse, Windows touchpad, mouse with Shift + wheel, split view, pop-out, Canvas, code block, modal, zoom other than 100 % (F28)
- [ ] Push, GitHub release (main.js, manifest.json, styles.css), PR to obsidian-releases
- [ ] Demo GIF (optional)

---

## v1.0 (archive)

### Phase 1: Initial Setup ✅

- [x] Create project structure
- [x] Setup TypeScript configuration
- [x] Setup build system (esbuild)
- [x] Create manifest.json
- [x] Write README with compatibility info
- [x] Migrate to Bun for faster builds
- [x] Create install-to-vault.sh script

### Phase 2: Core Implementation ✅

- [x] Test basic wheel event detection
- [x] Verify navigation commands work (`app:go-back`, `app:go-forward`)
- [x] Test on macOS trackpad
- [x] Test on Windows Precision Touchpad
- [x] Fine-tune sensitivity defaults (50 works well)

### Phase 3: Settings & UI ✅

- [x] Test settings tab functionality
- [x] Verify enable/disable toggle works
- [x] Test sensitivity slider
- [x] Add debug mode toggle for developers

### Phase 4: Code Quality ✅

- [x] Code review and refactoring
- [x] Remove unused constants
- [x] DRY navigation methods
- [x] Type-safe Obsidian commands
- [x] Error handling with user notifications
- [x] BEM CSS naming convention
- [x] Obsidian CSS variables

### Phase 5: Release Preparation ✅

- [x] Write detailed documentation (README, DEVELOPMENT.md)
- [x] Add versions.json for updates
- [x] Test on Windows

### Phase 6: Publishing (moved to v1.1 Phase 4)

- [ ] Push to GitHub repository
- [ ] Create GitHub Release (tag v1.0.0) with main.js, manifest.json, styles.css
- [ ] Submit PR to obsidian-releases (community-plugins.json)
- [ ] Create demo video/GIF (optional)

### Phase 7: Visual Feedback (Safari-Style) ✅

- [x] Add swipe state tracking (accumulate deltaX, detect swipe end via timeout)
- [x] Create visual indicator elements (edge bars with arrows)
- [x] Implement progressive visual feedback during swipe
- [x] Add cancel/commit logic (navigate only if threshold reached at swipe end)
- [x] CSS styles with Obsidian variables and smooth animations

### Answered Questions

1. **Command IDs**: `app:go-back` and `app:go-forward` are correct ✅
2. **Sensitivity**: 50 is a good default ✅
3. **Cooldown**: 300ms works well ✅
4. **Passive listener**: Passive is fine, no need for preventDefault() ✅

### Future Improvements (Post-Release)

- [x] Per-view enable/disable (e.g., disable in graph view) → v1.1 setting "Disabled in views"
- [ ] if not swiped far enough, set back → v1.1 Phase 2/3

## Resources

- [Obsidian Plugin API Docs](https://docs.obsidian.md/Plugins/Getting+started/Build+a+plugin)
- [Feature Request: Two-finger swipe](https://forum.obsidian.md/t/two-finger-swipe-on-touchpad-to-go-back-go-forward-on-laptop-navigation-history/44414)
- [Feature Request: Mac navigation](https://forum.obsidian.md/t/improve-history-navigation-on-mac-os/19847)
