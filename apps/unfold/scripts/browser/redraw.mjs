import { readFile } from 'node:fs/promises';

const origin = 'http://redraw.test';
const publicFile = path => readFile(new URL(`../../public${path}`, import.meta.url), 'utf8');

/** An empty page that draws with the app's own `renderHtml`, read from the source, without the rest of the app. */
async function emptyPage(page) {
  const blank = await page.context().browser().newPage();
  await blank.route(`${origin}/**`, async route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Redraw</title><main id="main"><div id="app"></div></main><p id="announcement"></p>' });
    return route.fulfill({ contentType: 'text/javascript', body: await publicFile(pathname) });
  });
  await blank.goto(`${origin}/`);
  await blank.evaluate(async () => {
    const [{ renderHtml }, { state }] = await Promise.all([import('/core/dom.js'), import('/core/state.js')]);
    globalThis.draw = renderHtml;
    globalThis.visit = markup => { state.focusHeading = true; renderHtml(markup); state.focusHeading = false; };
    globalThis.one = selector => document.querySelector(selector);
  });
  return blank;
}

const cases = {
  'what stays the same is left in place, also where something beside it changed': () => {
    visit('<h1 id="page-title">Runs</h1><ul><li id="a">One</li><li id="b">Two</li></ul>');
    const [title, second] = [one('#page-title'), one('#b')];
    draw('<h1 id="page-title">Runs</h1><ul><li id="a">One, changed</li><li id="b">Two</li></ul>');
    return title === one('#page-title') && second === one('#b') && one('#a').textContent === 'One, changed';
  },
  'a route change draws every element new and puts the focus on the heading': () => {
    visit('<h1 id="page-title" tabindex="-1">Runs</h1>');
    const title = one('#page-title');
    visit('<h1 id="page-title" tabindex="-1">Runs</h1>');
    return title !== one('#page-title') && document.activeElement === one('#page-title');
  },
  'a button on one line of a list never becomes the button of the next': () => {
    visit('<ul><li><button data-action="stop" data-id="1">Stop</button></li><li><button data-action="stop" data-id="2">Stop</button></li></ul>');
    const first = one('[data-id="1"]');
    first.focus();
    draw('<ul><li><button data-action="stop" data-id="2">Stop</button></li></ul>');
    return !first.isConnected && first.dataset.id === '1' && document.activeElement !== one('[data-id="2"]');
  },
  'the focus follows a control to where it is drawn now': () => {
    visit('<ul><li><a href="#work/1">One</a></li><li><a href="#work/2">Two</a></li></ul>');
    one('[href="#work/2"]').focus();
    draw('<ul><li><a href="#work/3">Three</a></li><li><a href="#work/1">One</a></li><li><a href="#work/2">Two</a></li></ul>');
    return document.activeElement === one('[href="#work/2"]');
  },
  'a button keeps the focus when only its look and its words change': () => {
    visit('<button id="go" data-action="go">Go</button>');
    const button = one('#go');
    button.focus();
    draw('<button id="go" data-action="go" class="wide" aria-busy="true">Going</button>');
    return button === one('#go') && document.activeElement === button && button.className === 'wide' && button.textContent === 'Going';
  },
  'a field a person changed shows what the page says': () => {
    const form = '<form><input id="name" value="Ada"><textarea id="note">First</textarea><select id="team"><option>red</option><option selected>blue</option></select><input id="on" type="checkbox" checked><input id="left" name="side" type="radio" checked><input id="right" name="side" type="radio"></form>';
    visit(form);
    one('#name').value = 'Grace'; one('#note').value = 'Second'; one('#team').value = 'red'; one('#on').checked = false; one('#right').checked = true;
    draw(form);
    return one('#name').value === 'Ada' && one('#note').value === 'First' && one('#team').value === 'blue' && one('#on').checked && one('#left').checked && !one('#right').checked;
  },
  'a field nobody touched follows the page': () => {
    visit('<form><input id="name" value="Ada"><input id="on" type="checkbox"><select id="team"><option selected>red</option><option>blue</option></select></form>');
    draw('<form><input id="name" value="Grace"><input id="on" type="checkbox" checked><select id="team"><option>red</option><option selected>blue</option></select></form>');
    return one('#name').value === 'Grace' && one('#on').checked && one('#team').value === 'blue';
  },
  'keepTyped keeps typed text, the cursor in it and what Undo takes back': () => {
    visit('<p>1 Run</p><form><textarea id="note"></textarea></form>');
    const note = one('#note');
    note.focus();
    document.execCommand('insertText', false, 'Look at this');
    note.setSelectionRange(4, 6);
    draw('<p>2 Runs</p><form><textarea id="note"></textarea></form>', { keepTyped: true });
    const kept = note === one('#note') && document.activeElement === note && note.value === 'Look at this' && note.selectionStart === 4 && note.selectionEnd === 6;
    document.execCommand('undo');
    return kept && note.value === '';
  },
  'keepTyped keeps typed text in a field that is drawn differently': () => {
    visit('<form><textarea id="note"></textarea></form>');
    one('#note').focus();
    one('#note').value = 'Look at this';
    draw('<form><textarea id="note" rows="4"></textarea></form>', { keepTyped: true });
    return one('#note').rows === 4 && one('#note').value === 'Look at this' && document.activeElement === one('#note');
  },
  'an open menu stays open on the side it opened to': () => {
    const menu = '<details id="more" data-menu><summary>More</summary><button>Stop</button></details>';
    visit(menu);
    one('#more').open = true;
    one('#more').dataset.align = 'end';
    draw(`<p>News</p>${menu}`);
    return one('#more').open && one('#more').dataset.align === 'end';
  },
  'a fold follows the page, and stays as a person left it with keepFolds': () => {
    const folds = '<details id="log" open><summary>Log</summary></details><details id="facts"><summary>Facts</summary></details>';
    const leave = () => { visit(folds); one('#log').open = false; one('#facts').open = true; };
    leave(); draw(folds, { keepFolds: true });
    const kept = !one('#log').open && one('#facts').open;
    leave(); draw(folds);
    return kept && one('#log').open && !one('#facts').open;
  },
  'what a script added to the page is gone once the page is drawn again': () => {
    visit('<p id="figure" class="figure">1</p>');
    one('#figure').style.color = 'red';
    one('#figure').append(document.createElement('span'));
    draw('<p id="figure" class="figure">1</p>');
    return one('#app').innerHTML === '<p id="figure" class="figure">1</p>';
  },
};

export async function run({ page, assert }) {
  const blank = await emptyPage(page);
  try { for (const [what, holds] of Object.entries(cases)) assert.equal(await blank.evaluate(holds), true, what); }
  finally { await blank.close(); }
}
