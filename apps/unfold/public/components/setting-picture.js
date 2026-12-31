import { escape } from '../core/dom.js';

const screen = '<span class="theme-screen"><span class="theme-rail"></span><span class="theme-canvas"><span class="theme-line"></span><span class="theme-surface"><span class="theme-line"></span><span class="theme-line short"></span><span class="theme-pill"></span></span></span></span>';

/**
 * What Unfold looks like in a theme, as a small picture beside a choice.
 * @param {'system'|'light'|'dark'} scheme
 * @returns {string}
 */
export function themePicture(scheme) {
  const halves = ['light', 'dark'].map(half => `<span class="theme-half" data-scheme="${half}">${screen}</span>`).join('');
  return `<span class="theme-picture" data-scheme="${escape(scheme)}" aria-hidden="true">${scheme === 'system' ? halves : screen}</span>`;
}

/**
 * How close the lines of a list stand, as a small picture beside a choice.
 * @param {'comfortable'|'compact'} density
 * @returns {string}
 */
export function densityPicture(density) {
  return `<span class="density-picture" data-density="${escape(density)}" aria-hidden="true">${'<span class="density-row"><span class="density-dot"></span><span class="density-line"></span></span>'.repeat(4)}</span>`;
}
