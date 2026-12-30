(function () {
  const headers = { 'Content-Type': 'application/json', 'X-Unfold-Request': '1' };
  const answers = new Map(['/api/bootstrap', '/api/sessions', '/api/ploeg/now', '/api/now/snoozes'].map(path => [path, fetch(path, { headers, credentials: 'same-origin' })]));
  for (const answer of answers.values()) answer.catch(() => {});
  globalThis.askedEarly = answers;
})();
