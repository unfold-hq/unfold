import { loopMark } from './motion.js';

const shortWait = 400;

/**
 * Lets the mark of the loading screen fly once loading takes longer than a moment, and until the application replaces
 * that screen. A page that is ready never waits for the flight.
 * @param {Element | null} boot
 */
export function flyWhileLoading(boot) {
  setTimeout(() => {
    if (boot?.isConnected) loopMark(boot.querySelector('.brand-ink'), boot.querySelector('.brand-fold'));
  }, shortWait);
}
