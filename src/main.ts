import { Notice, Platform, Plugin, WorkspaceLeaf, normalizePath } from 'obsidian';
import {
	SwipeNavigationSettings, DEFAULT_SETTINGS, MIN_DELTA_FOR_LOG,
	SWIPE_THRESHOLD_MULTIPLIER
} from './types';
import { SwipeNavigationSettingsTab } from './SettingsTab';
import { evaluateGestureStart } from './context';
import { GestureAxis, GestureRecognizer, SwipeDirection, SwipeRelease } from './GestureRecognizer';
import { GestureRecorder, RecordingScenario, ScenarioSuggestModal, saveTrace } from './GestureRecorder';
import { absoluteEventTime, now } from './clock';
import { ScrollEndWatcher } from './inputEvents';
import { SwipeIndicator } from './SwipeIndicator';

// === Type Declarations for Obsidian Internal API ===

interface LeafHistory {
	backHistory: unknown[];
	forwardHistory: unknown[];
	back(): Promise<void>;
	forward(): Promise<void>;
}

declare module 'obsidian' {
	interface App {
		commands: {
			executeCommandById(id: string): boolean;
		};
		setting: {
			close(): void;
		};
	}
	interface WorkspaceLeaf {
		history?: LeafHistory;
	}
}

// === Constants ===

// Fallback if a leaf does not expose its history
const NAVIGATION_COMMANDS: Record<SwipeDirection, string> = {
	back: 'app:go-back',
	forward: 'app:go-forward',
};

// === Plugin ===

// Three-finger swipes are not handled here: Obsidian's main process already
// maps the macOS BrowserWindow 'swipe' event to history.back()/forward().
export default class SwipeNavigationPlugin extends Plugin {
	settings: SwipeNavigationSettings;

	// Wheel listeners per window (main window and pop-outs)
	private windowCleanups = new Map<Window, () => void>();
	private readonly onWheel = (event: WheelEvent) => this.handleWheelEvent(event);

	// The recognizer decides axis, progress and release from the wheel events;
	// the plugin adds the context (which pane) and the visual feedback
	private recognizer = new GestureRecognizer({
		axis: axis => this.onAxisLocked(axis),
		progress: (direction, progress, ready) => this.onSwipeProgress(direction, progress, ready),
		release: release => this.onSwipeRelease(release),
		end: () => this.onGestureEnd(),
	}, DEFAULT_SETTINGS.sensitivity * SWIPE_THRESHOLD_MULTIPLIER);
	// Reports lifted fingers during a swipe (macOS)
	private scrollEnd = new ScrollEndWatcher(() => this.recognizer.tick(now()));
	private gestureTimer: { win: Window; id: number } | null = null;
	private gestureLeaf: WorkspaceLeaf | null = null; // null = rejected at gesture start
	private shownReady: boolean = false;

	private indicator: SwipeIndicator;

	// Gesture recording (debug mode only)
	private recorder = new GestureRecorder();
	private recordingStatusEl: HTMLElement | null = null;
	private recordingNotice: Notice | null = null;

	async onload() {
		await this.loadSettings();
		this.recognizer.scrollEnd = this.scrollEnd;

		this.addSettingTab(new SwipeNavigationSettingsTab(this.app, this));

		this.indicator = new SwipeIndicator();
		this.attachToWindow(window);
		this.app.workspace.onLayoutReady(() => this.attachToOpenWindows());
		this.registerEvent(this.app.workspace.on('window-open', (_workspaceWindow, win) => this.attachToWindow(win)));
		this.registerEvent(this.app.workspace.on('window-close', (_workspaceWindow, win) => this.detachFromWindow(win)));

		this.registerRecordingCommands();

		this.log('Plugin loaded');
	}

	onunload() {
		this.windowCleanups.forEach(cleanup => cleanup());
		this.windowCleanups.clear();
		this.clearGestureTimer();
		this.scrollEnd.stop();
		void this.stopRecording();
		this.indicator.destroy();
		this.log('Plugin unloaded');
	}

	// === Window Handling ===

	private attachToWindow(win: Window) {
		if (this.windowCleanups.has(win)) return;

		win.document.addEventListener('wheel', this.onWheel, { passive: true });
		this.windowCleanups.set(win, () => win.document.removeEventListener('wheel', this.onWheel));
		this.log('Wheel listener attached', { popout: win !== window });
	}

	/** Pop-outs restored with the layout or open before the plugin was enabled */
	private attachToOpenWindows() {
		this.app.workspace.iterateAllLeaves(leaf => this.attachToWindow(leaf.view.containerEl.win));
	}

	private detachFromWindow(win: Window) {
		this.windowCleanups.get(win)?.();
		this.windowCleanups.delete(win);

		// A timer of the closing window would never fire: let the main window finish the gesture
		if (this.gestureTimer?.win === win) {
			this.scheduleGestureTimer(window);
		}

		// Rescue the indicator before the pop-out's document goes away
		if (this.indicator.doc === win.document) {
			this.indicator.moveTo(document);
		}
	}

	// === Two-Finger Swipe Detection ===

	private handleWheelEvent(event: WheelEvent) {
		// Record raw input before any filtering
		this.recorder.record(event);

		if (!this.settings.enabled) {
			return;
		}

		// Negative deltaX swipes back, unless the user reversed the direction
		const dx = this.settings.invertDirection ? -event.deltaX : event.deltaX;
		// Only macOS tells momentum apart for every trackpad (F49)
		const momentum = Platform.isMacOS ? event.momentum : undefined;
		this.recognizer.feed({ t: absoluteEventTime(event), dx, dy: event.deltaY, momentum }, () => this.beginGesture(event));
		this.scheduleGestureTimer(event.win);

		// Debug logging (only when debugMode is enabled)
		if (this.settings.debugMode && (Math.abs(event.deltaX) > MIN_DELTA_FOR_LOG || Math.abs(event.deltaY) > MIN_DELTA_FOR_LOG)) {
			this.log('Wheel event:', {
				deltaX: event.deltaX.toFixed(2),
				deltaY: event.deltaY.toFixed(2),
				phase: this.recognizer.phase,
			});
		}
	}

	/**
	 * Called by the recognizer for the first event of every gesture, including
	 * vertical scrolling. Decides once whether the gesture may navigate.
	 */
	private beginGesture(event: WheelEvent): boolean {
		const start = evaluateGestureStart(this.app.workspace, event, this.settings.disabledViewTypes);
		this.gestureLeaf = start.leaf;

		const details = { accepted: start.leaf !== null, reason: start.reason, viewType: start.viewType };
		this.log('Gesture started', details);
		this.recorder.mark('gesture-start', details);
		return start.leaf !== null;
	}

	private onAxisLocked(axis: GestureAxis) {
		this.log('Axis locked', { axis });
		this.recorder.mark('axis', { axis });

		if (axis === 'horizontal' && this.gestureLeaf) {
			this.indicator.place(this.gestureLeaf.view.containerEl);
			if (Platform.isMacOS) {
				this.scrollEnd.start(this.gestureLeaf.view.containerEl.win);
			}
		}
	}

	private onSwipeProgress(direction: SwipeDirection | null, progress: number, ready: boolean) {
		const leaf = this.gestureLeaf;
		if (!leaf) return;

		// Like in Chrome, nothing to show without history in this direction
		if (direction && this.canNavigate(leaf, direction)) {
			this.indicator.show(direction, progress, ready);
		} else {
			this.indicator.hide();
		}

		if (ready !== this.shownReady) {
			this.shownReady = ready;
			this.recorder.mark('threshold', { reached: ready });
		}
	}

	/** Navigation only fires on release, matching Safari's navigate-on-release behavior. */
	private onSwipeRelease(release: SwipeRelease) {
		const details = {
			reason: release.reason,
			direction: release.direction,
			navigate: release.navigate,
			progress: round(release.progress),
			velocity: round(release.velocity),
		};
		this.log('Swipe released', details);
		this.recorder.mark('release', details);

		const leaf = this.gestureLeaf;
		if (release.navigate && release.direction && leaf && this.settings.enabled && this.canNavigate(leaf, release.direction)) {
			this.navigate(leaf, release.direction);
		}
		this.scrollEnd.stop();

		this.indicator.release(release.navigate);
		this.shownReady = false;
	}

	private onGestureEnd() {
		this.recorder.mark('gesture-end');
		this.gestureLeaf = null;
	}

	private canNavigate(leaf: WorkspaceLeaf, direction: SwipeDirection): boolean {
		const history = leaf.history;
		if (!history) {
			return true;
		}

		if (direction === 'back') {
			return history.backHistory.length > 0;
		} else {
			return history.forwardHistory.length > 0;
		}
	}

	// === Gesture Timing ===

	/**
	 * The recognizer only sees wheel events. This timer lets it notice pauses:
	 * the release fallback while swiping, and the end of other gestures. It runs
	 * on the window of the wheel events: a hidden main window throttles its
	 * timers, which could delay the release in a pop-out by about 1 s (F36).
	 */
	private scheduleGestureTimer(win: Window) {
		this.clearGestureTimer();
		const deadline = this.recognizer.deadline();
		if (deadline === null) {
			return;
		}
		const id = win.setTimeout(() => {
			this.gestureTimer = null;
			this.recognizer.tick(now());
			this.scheduleGestureTimer(win);
		}, Math.max(0, deadline - now()));
		this.gestureTimer = { win, id };
	}

	private clearGestureTimer() {
		if (this.gestureTimer !== null) {
			this.gestureTimer.win.clearTimeout(this.gestureTimer.id);
			this.gestureTimer = null;
		}
	}

	// === Navigation ===

	/** Navigate the swiped pane, which is not necessarily the focused one. */
	private navigate(leaf: WorkspaceLeaf, direction: SwipeDirection) {
		this.recorder.mark('navigate', { direction });

		const history = leaf.history;
		if (history && typeof history[direction] === 'function') {
			this.log(`Navigating ${direction.toUpperCase()}`);
			history[direction]().catch(error => this.logWarn(`Navigation ${direction} failed`, error));
			return;
		}

		// The navigation commands act on the active leaf, so focus the swiped one first
		this.app.workspace.setActiveLeaf(leaf, { focus: true });
		const command = NAVIGATION_COMMANDS[direction];
		const success = this.app.commands.executeCommandById(command);

		if (success) {
			this.log(`Navigating ${direction.toUpperCase()} (via command)`);
		} else {
			this.logWarn(`Navigation ${direction} failed - command not found`);
			new Notice(`Swipe Navigation: Could not navigate ${direction}`);
		}
	}

	// === Gesture Recording ===

	private registerRecordingCommands() {
		this.addCommand({
			id: 'start-gesture-recording',
			name: 'Start gesture recording (debug)',
			checkCallback: (checking) => {
				if (!this.settings.debugMode || this.recorder.isRecording) return false;
				if (!checking) {
					this.chooseRecording();
				}
				return true;
			},
		});

		this.addCommand({
			id: 'stop-gesture-recording',
			name: 'Stop gesture recording and save trace (debug)',
			checkCallback: (checking) => {
				if (!this.recorder.isRecording) return false;
				if (!checking) {
					void this.stopRecording();
				}
				return true;
			},
		});

		// Shows when a navigation actually took effect, relative to the input
		this.registerEvent(this.app.workspace.on('file-open', file => {
			this.recorder.mark('file-open', { path: file?.path ?? null });
		}));
	}

	get isRecording(): boolean {
		return this.recorder.isRecording;
	}

	chooseRecording() {
		new ScenarioSuggestModal(this.app, scenario => this.startRecording(scenario)).open();
	}

	private startRecording(scenario: RecordingScenario) {
		this.recorder.start(scenario);

		const statusEl = this.addStatusBarItem();
		statusEl.addClass('swipe-nav-recording', 'mod-clickable');
		statusEl.setText(`● REC ${scenario.name}`);
		statusEl.setAttr('aria-label', 'Stop gesture recording and save trace');
		statusEl.addEventListener('click', () => void this.stopRecording());
		this.recordingStatusEl = statusEl;

		// Stays until the recording ends: the status bar item is easy to miss, and
		// a recording that is never stopped is never saved
		this.recordingNotice = new Notice(createFragment(fragment => {
			fragment.createDiv({ text: `● Recording "${scenario.name}"`, cls: 'swipe-nav-recording' });
			fragment.createEl('p', { text: scenario.instructions });
			fragment.createEl('button', { text: 'Stop and save' })
				.addEventListener('click', () => void this.stopRecording());
		}), 0);
	}

	async stopRecording() {
		this.recordingStatusEl?.remove();
		this.recordingStatusEl = null;
		this.recordingNotice?.hide();
		this.recordingNotice = null;

		const trace = this.recorder.stop({ settings: { ...this.settings }, pluginVersion: this.manifest.version });
		if (!trace) return;

		try {
			const path = await saveTrace(this.app, this.pluginDir(), trace);
			new Notice(`Trace saved (${trace.events.length} wheel events):\n${path}`);
		} catch (error) {
			this.logWarn('Could not save trace', error);
			new Notice('Swipe Navigation: Could not save the trace, see the developer console');
		}
	}

	private pluginDir(): string {
		return this.manifest.dir ?? normalizePath(`${this.app.vault.configDir}/plugins/${this.manifest.id}`);
	}

	// === Utilities ===

	private log(message: string, data?: unknown) {
		if (!this.settings.debugMode) return;
		console.log('[SwipeNavigation]', message, data ?? '');
	}

	private logWarn(message: string, data?: unknown) {
		console.warn('[SwipeNavigation]', message, data ?? '');
	}

	// === Settings Management ===

	async loadSettings() {
		const saved = (await this.loadData()) ?? {};
		// Left over from the removed three-finger mode
		delete saved.swipeMode;
		this.settings = {
			...DEFAULT_SETTINGS,
			disabledViewTypes: [...DEFAULT_SETTINGS.disabledViewTypes],
			...saved,
		};
		this.recognizer.threshold = this.settings.sensitivity * SWIPE_THRESHOLD_MULTIPLIER;
	}

	async saveSettings() {
		this.recognizer.threshold = this.settings.sensitivity * SWIPE_THRESHOLD_MULTIPLIER;
		await this.saveData(this.settings);
	}
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}
