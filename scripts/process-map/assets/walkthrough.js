const screens = [...document.querySelectorAll('[data-screen]')];
const frame = document.querySelector('[data-frame]');
const count = document.querySelector('[data-count]');
const share = document.querySelector('[data-share]');
const drawings = window.matchMedia('(min-width: 60rem)');
const dark = window.matchMedia('(prefers-color-scheme: dark)');

const currentIndex = () => Math.max(0, screens.findIndex((screen) => screen.dataset.screen === location.hash.slice(1)));

function show() {
  const index = currentIndex();
  const { view, screen, of } = screens[index].dataset;
  screens.forEach((other, position) => {
    other.hidden = position !== index;
  });
  document.querySelectorAll('[data-process]').forEach((process) => {
    process.open = process.dataset.process === of;
  });
  document.querySelectorAll('.screens li a').forEach((link) => {
    link.toggleAttribute('aria-current', link.hash === `#${screen}`);
  });
  count.textContent = `${index + 1} of ${screens.length}`;
  document.querySelector('[data-move="-1"]').disabled = index === 0;
  document.querySelector('[data-move="1"]').disabled = index === screens.length - 1;
  if (drawings.matches) {
    const theme = dark.matches ? 'dark' : 'light';
    frame.src = `viewer/index.html?theme=${theme}&screen=${screen}#/embed/${view}/?dynamic=sequence&theme=${theme}`;
  }
}

function move(distance) {
  const target = screens[currentIndex() + distance];
  if (target) {
    location.hash = target.dataset.screen;
  }
}

document.querySelectorAll('[data-move]').forEach((button) => {
  button.addEventListener('click', () => move(Number(button.dataset.move)));
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowRight') {
    move(1);
  }
  if (event.key === 'ArrowLeft') {
    move(-1);
  }
});
share.addEventListener('change', () => {
  document.body.classList.toggle('sharing', share.checked);
});
window.addEventListener('hashchange', show);
drawings.addEventListener('change', show);
dark.addEventListener('change', show);
show();
