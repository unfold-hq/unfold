const dark = window.matchMedia('(prefers-color-scheme: dark)');

function show() {
  const theme = dark.matches ? 'dark' : 'light';
  document.querySelectorAll('[data-drawing]').forEach((frame) => {
    frame.src = `viewer/index.html?theme=${theme}#/embed/${frame.dataset.drawing}/?theme=${theme}`;
  });
}

dark.addEventListener('change', show);
show();
