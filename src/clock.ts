// === Clock ===
// Times in ms on the main window's clock, comparable across the main window and
// pop-outs. Every window has its own performance.timeOrigin, and those disagree
// by the sleep time once the Mac slept between opening two windows (F48).

export function now(): number {
	return performance.timeOrigin + performance.now();
}

// event.timeStamp is relative to the time origin of the window the event came from
export function absoluteEventTime(event: Event): number {
	const view = (event as UIEvent).view ?? window;
	if (view === window) {
		return performance.timeOrigin + event.timeStamp;
	}
	// The age of the event does not depend on the time origin of its window
	return now() - (view.performance.now() - event.timeStamp);
}
