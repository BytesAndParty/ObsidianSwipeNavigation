import { setIcon } from 'obsidian';
import type { SwipeDirection } from './GestureRecognizer';
import { DECAY_ANIMATION_DURATION } from './types';

// Share of the way in that the disc can still move past the threshold (rubber band)
const OVERSHOOT = 0.2;

/**
 * Swipe indicator modelled on Chrome for macOS: a disc with an arrow slides in
 * from the edge of the swiped pane with the fingers. One element, moved into
 * whichever window is swiped. Updates are batched to one write per animation
 * frame and only touch a CSS variable and classes, never layout properties.
 */
export class SwipeIndicator {
	private readonly containerEl: HTMLElement;
	private pending: { direction: SwipeDirection; progress: number; ready: boolean } | null = null;
	private frame: { win: Window; id: number } | null = null;
	private releaseTimer: { win: Window; id: number } | null = null;

	constructor() {
		// The container covers the swiped pane and clips the disc to it
		this.containerEl = document.body.createDiv({ cls: 'swipe-nav-indicator' });
		const discEl = this.containerEl.createDiv({ cls: 'swipe-nav-indicator-disc' });
		setIcon(discEl.createDiv({ cls: 'swipe-nav-indicator-icon' }), 'arrow-left');
	}

	get doc(): Document {
		return this.containerEl.doc;
	}

	/** Cover the swiped pane, in its window. Called once per swipe, before show(). */
	place(paneEl: HTMLElement) {
		this.hide();
		this.moveTo(paneEl.doc);

		const rect = paneEl.getBoundingClientRect();
		this.containerEl.setCssStyles({
			top: `${rect.top}px`,
			left: `${rect.left}px`,
			width: `${rect.width}px`,
			height: `${rect.height}px`,
		});
	}

	moveTo(doc: Document) {
		if (this.containerEl.doc !== doc) {
			// Frame and release timer belong to the old window, which may be closing
			this.hide();
			doc.body.appendChild(this.containerEl);
		}
	}

	/** Follow the swipe. Batched: only the latest state per frame is drawn. */
	show(direction: SwipeDirection, progress: number, ready: boolean) {
		this.pending = { direction, progress, ready };
		if (this.frame === null) {
			const win = this.containerEl.win;
			const id = win.requestAnimationFrame(() => {
				this.frame = null;
				this.render();
			});
			this.frame = { win, id };
		}
	}

	/** Hide at once, e.g. when the swipe is back at its start point. */
	hide() {
		this.cancelFrame();
		this.clearReleaseTimer();
		this.containerEl.removeClass('is-visible', 'is-releasing', 'is-ready');
	}

	/** Animate out: a committed swipe fades away in place, a cancelled one slides back. */
	release(committed: boolean) {
		this.cancelFrame();
		if (!this.containerEl.hasClass('is-visible')) {
			return;
		}

		this.containerEl.addClass('is-releasing');
		this.containerEl.toggleClass('is-ready', committed);
		this.setProgress(committed ? 1 : 0);

		// On the indicator's window: a hidden main window throttles its timers (F36)
		this.clearReleaseTimer();
		const win = this.containerEl.win;
		this.releaseTimer = { win, id: win.setTimeout(() => this.hide(), DECAY_ANIMATION_DURATION) };
	}

	destroy() {
		this.hide();
		this.containerEl.remove();
	}

	private render() {
		if (!this.pending) {
			return;
		}
		const { direction, progress, ready } = this.pending;
		this.pending = null;

		// A new swipe takes over from a running release animation at once (F17)
		this.clearReleaseTimer();
		this.containerEl.removeClass('is-releasing');

		this.setProgress(withResistance(progress));
		this.containerEl.addClass('is-visible');
		this.containerEl.toggleClass('is-forward', direction === 'forward');
		this.containerEl.toggleClass('is-ready', ready);
	}

	private setProgress(progress: number) {
		this.containerEl.style.setProperty('--swipe-nav-progress', `${progress}`);
	}

	private clearReleaseTimer() {
		if (this.releaseTimer !== null) {
			this.releaseTimer.win.clearTimeout(this.releaseTimer.id);
			this.releaseTimer = null;
		}
	}

	private cancelFrame() {
		if (this.frame !== null) {
			this.frame.win.cancelAnimationFrame(this.frame.id);
			this.frame = null;
		}
		this.pending = null;
	}
}

/** Follows the fingers up to the threshold, then gives way less and less. */
function withResistance(progress: number): number {
	return progress <= 1 ? progress : 1 + OVERSHOOT * (1 - 1 / progress);
}
