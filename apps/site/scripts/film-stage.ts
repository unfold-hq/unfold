import { setTimeout as delay } from 'node:timers/promises';

import type { Locator, Page } from 'playwright-core';

const GLIDE_MS = 520;
const SETTLE_MS = 160;
const KEYSTROKE_MS = 26;

const POINTER_SCRIPT = `(() => {
  const arrow = 'polygon(0 0, 0 76%, 21% 58%, 36% 100%, 52% 93%, 37% 53%, 65% 53%)';
  const host = document.createElement('div');
  host.id = 'film-pointer';
  host.popover = 'manual';
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;inset:0 auto auto 0;margin:0;padding:0;border:0;background:none;overflow:visible;pointer-events:none;width:26px;height:26px;transform:translate(640px,420px);transition:transform ${GLIDE_MS}ms cubic-bezier(.45,.05,.2,1)';
  const part = (size, offset, colour) => {
    const element = document.createElement('div');
    element.style.cssText = 'position:absolute;width:' + size + 'px;height:' + size + 'px;left:' + offset + 'px;top:' + offset + 'px;clip-path:' + arrow + ';background:' + colour;
    return element;
  };
  const ring = document.createElement('div');
  ring.style.cssText = 'position:absolute;left:-17px;top:-17px;width:34px;height:34px;border-radius:50%;border:3px solid #d43c4c;opacity:0';
  host.append(ring, part(26, -2, '#ffffff'), part(20, 0, '#0b1416'));
  const raise = () => { if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); };
  const attach = () => { document.documentElement.append(host); raise(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', attach); else attach();
  window.filmPointer = {
    move: (x, y) => { raise(); host.getBoundingClientRect(); host.style.transform = 'translate(' + x + 'px,' + y + 'px)'; },
    press: () => ring.animate([{ opacity: 1, transform: 'scale(.35)' }, { opacity: 0, transform: 'scale(1.15)' }], { duration: 420, easing: 'ease-out' }),
  };
})()`;

declare global {
  interface Window {
    filmPointer: { move(x: number, y: number): void; press(): void };
  }
}

/** Plays a scene on the page; with `watched` off it does the same steps without the waits a viewer needs. */
export class Stage {
  readonly page: Page;
  readonly #watched: boolean;
  posterAt: number | undefined;

  constructor(page: Page, watched: boolean) {
    this.page = page;
    this.#watched = watched;
  }

  static async prepare(page: Page): Promise<void> {
    await page.addInitScript(() => {
      localStorage.setItem('unfold.help', JSON.stringify({ off: true }));
    });
    await page.addInitScript(POINTER_SCRIPT);
  }

  /** Makes the frame on screen now the picture people see before they press play. */
  poster(): void {
    this.posterAt = Date.now() / 1000;
  }

  async hold(milliseconds: number): Promise<void> {
    if (this.#watched) await delay(milliseconds);
  }

  async open(hash: string): Promise<void> {
    await this.page.evaluate((target) => {
      window.location.hash = target;
    }, hash);
    await this.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  }

  async point(target: Locator): Promise<void> {
    await target.waitFor();
    await target.evaluate((element, watched) => {
      const box = element.getBoundingClientRect();
      if (box.top < 96 || box.bottom > window.innerHeight - 48)
        element.scrollIntoView({ behavior: watched ? 'smooth' : 'instant', block: 'center' });
    }, this.#watched);
    await this.hold(420);
    const box = await target.boundingBox();
    if (!box) throw new Error(`Nothing to point at: ${String(target)}`);
    const x = box.x + Math.min(box.width * 0.62, box.width - 6);
    const y = box.y + Math.min(box.height * 0.6, 40);
    await this.page.evaluate(([left, top]) => window.filmPointer.move(left ?? 0, top ?? 0), [x, y]);
    await this.hold(GLIDE_MS);
    await this.page.mouse.move(x, y);
    await this.hold(SETTLE_MS);
  }

  async click(target: Locator): Promise<void> {
    await this.point(target);
    await this.page.evaluate(() => window.filmPointer.press());
    await target.click();
    await this.hold(SETTLE_MS);
  }

  async type(target: Locator, text: string): Promise<void> {
    await this.click(target);
    if (this.#watched) await target.pressSequentially(text, { delay: KEYSTROKE_MS });
    else await target.fill(text);
  }

  /** Scrolls until `target` stands `offset` pixels under the top of the window. */
  async scrollTo(target: Locator, offset = 84): Promise<void> {
    await target.waitFor();
    await target.evaluate(
      (element, [distance, watched]) =>
        window.scrollTo({
          top: element.getBoundingClientRect().top + window.scrollY - distance,
          behavior: watched ? 'smooth' : 'instant',
        }),
      [offset, this.#watched] as const,
    );
    await this.hold(650);
  }
}
