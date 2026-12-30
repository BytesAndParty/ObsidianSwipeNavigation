import type { ScrollEndSource } from './GestureRecognizer';

// === Browser-side Input Events ===
// Electron's webContents reports input events from the browser process, before
// Chromium drops what the page does not get to see. On macOS (F49):
// - fingers touching down: 'mouseWheel' without a wheel event in the page
// - fingers lifting without momentum: 'gestureScrollEnd' after 100 ms
// - fingers resting: nothing
// Lifting into momentum is not visible here, WheelEvent.momentum shows that.
//
// Every event is a message from the main process, mouse moves included, and
// reading its type is a synchronous round trip. So watch only while needed.

export interface InputEvent {
	readonly type: string;
}

type InputEventListener = (event: unknown, input: InputEvent) => void;

interface InputEventEmitter {
	on(event: 'input-event', listener: InputEventListener): void;
	removeListener(event: 'input-event', listener: InputEventListener): void;
}

declare global {
	interface Window {
		electron?: { remote?: { getCurrentWebContents(): InputEventEmitter } };
	}
	interface WheelEvent {
		readonly momentum?: boolean; // Chromium 151, behind a flag in 150
	}
}

/** Watch a window's input events. Returns a function to stop, or null if Electron is not reachable. */
export function watchInputEvents(win: Window, onEvent: (input: InputEvent) => void): (() => void) | null {
	const webContents = win.electron?.remote?.getCurrentWebContents();
	if (!webContents) {
		return null;
	}
	const listener: InputEventListener = (_event, input) => onEvent(input);
	webContents.on('input-event', listener);
	return () => webContents.removeListener('input-event', listener);
}

/**
 * Tells whether the current scroll gesture has ended. Only the latest event
 * counts: a scroll end delivered late, after the next swipe started, is
 * followed by the events of that swipe.
 */
export class ScrollEndWatcher implements ScrollEndSource {
	private latest: InputEvent | null = null;
	private stopWatching: (() => void) | null = null;

	/** onEvent runs after every input event, so a pending release can be checked */
	constructor(private readonly onEvent: () => void) {}

	start(win: Window) {
		this.stop();
		this.stopWatching = watchInputEvents(win, input => {
			this.latest = input;
			this.onEvent();
		});
	}

	stop() {
		this.stopWatching?.();
		this.stopWatching = null;
		this.latest = null;
	}

	get active(): boolean {
		return this.latest !== null;
	}

	ended(): boolean {
		return this.latest?.type === 'gestureScrollEnd';
	}
}
