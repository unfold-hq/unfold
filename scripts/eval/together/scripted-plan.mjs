const FORMAT = 'SHOP_FILE holds one JSON object per line: {"number", "name", "items": [{"amount", "name", "price"}]}.';
const wait = "node -e 'setTimeout(() => {}, 5000)'";
const write = (path, text) => `cat > ${path} <<'END'\n${text}\nEND`;

const places = {
  after: name => [`sed -i "/commands.hours.js/a import { ${name} } from './commands/${name}.js';" shop.js`, `sed -i "/^  hours,/a \\  ${name}," shop.js`],
  before: name => [`sed -i "/commands.hours.js/i import { ${name} } from './commands/${name}.js';" shop.js`, `sed -i "/^  hours,/i \\  ${name}," shop.js`],
  below: name => [`sed -i "/^function run/i import { ${name} } from './commands/${name}.js';\\n" shop.js`, `sed -i "/^};/a commands.${name} = ${name};" shop.js`],
};

const readers = {
  lines: "readFileSync(process.env.SHOP_FILE, 'utf8').trim().split('\\n').map(line => JSON.parse(line))",
  list: "JSON.parse(readFileSync(process.env.SHOP_FILE, 'utf8')).orders",
};

const reading = (name, reader, show) => `import { readFileSync } from 'node:fs';

function orders() {
  try { return ${reader}; } catch { return []; }
}

export function ${name}([number]) {
  const order = orders().find(kept => String(kept.number) === number);
  if (!order) { console.error('No such order'); return 2; }
  ${show}
  return 0;
}`;

const commands = {
  order: () => `import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const written = /^(\\d+)x (.+) (\\d+\\.\\d\\d)$/;

export function order([name, ...words]) {
  const items = words.map(word => word.match(written));
  if (!name || !items.length || items.includes(null)) { console.error('An item is written like "2x Coffee 4.50"'); return 2; }
  const file = process.env.SHOP_FILE;
  const number = (existsSync(file) ? readFileSync(file, 'utf8').trim().split('\\n').length : 0) + 1;
  appendFileSync(file, JSON.stringify({ number, name, items: items.map(([, amount, item, price]) => ({ amount: Number(amount), name: item, price })) }) + '\\n');
  console.log(number);
  return 0;
}`,
  total: reader => reading('total', reader, `const cents = order.items.reduce((sum, item) => sum + item.amount * Math.round(item.price * 100), 0);
  console.log(\`Total \${(cents / 100).toFixed(2)}, of which VAT \${(Math.round(cents * 21 / 121) / 100).toFixed(2)}\`);`),
  packing: reader => reading('packing', reader, `console.log([\`Order \${number} for \${order.name}\`, ...order.items.map(item => \`[ ] \${item.amount} \${item.name}\`)].join('\\n'));`),
};

const titles = { 'Keep orders': 'order', 'Say what an order costs': 'total', 'Print a packing list': 'packing' };

/**
 * The shell commands with which a scripted agent builds one command of the shop.
 *
 * @param {'order' | 'total' | 'packing'} task
 * @param {'after' | 'before' | 'below'} place Where its lines go in shop.js.
 * @param {'lines' | 'list'} [format] How it thinks orders are kept.
 */
export const scriptedDelivery = (task, place, format) => [write(`commands/${task}.js`, commands[task](readers[format])), ...places[place](task)].join('\n');

function deliver(task, asked, format) {
  const branch = asked.match(/Work on a branch named (\S+)/)[1];
  const pulls = asked.match(/\((http:\/\/127\.0\.0\.1:\d+\/\S+\/pulls)\)/)[1];
  const body = JSON.stringify({ title: `feat: add ${task}`, head: branch, base: 'main', body: `Scripted: ${branch}` });
  return [
    `git checkout -q -b ${branch}`, scriptedDelivery(task, 'after', format), `git add commands shop.js && git commit -qm "feat: add ${task}" && git push -q origin ${branch}`,
    `curl -sS -o /dev/null -w 'PULL REQUEST %{http_code}\\n' -X POST -H "Authorization: token $AGENT_BUILDER_TOKEN" -H 'Content-Type: application/json' ${pulls} -d '${body}'`,
  ].join('\n');
}

const again = { order: 'before', total: 'before', packing: 'below' };
const fit = task => ['git checkout -q origin/main -- shop.js', ...places[again[task]](task), 'git commit -qam "fix: keep apart from the other pull request" && git push -q origin HEAD && echo FITTED'].join('\n');

/**
 * What the scripted agents do in each arm. Without talking two of them keep orders in another way than the first.
 * With it they wait for what the first one says. Asked to fit, an agent moves its lines apart.
 *
 * @param {string} arm
 * @returns {(asked: string, step: number) => string | undefined}
 */
export function scriptedPlan(arm) {
  return (asked, step) => {
    const task = titles[asked.match(/^Title: (.+)$/m)?.[1]];
    if (!task || (asked.includes('PULL REQUEST') && !asked.includes('merged your work on trial'))) return undefined;
    if (asked.includes('PULL REQUEST')) return asked.includes('FITTED') ? undefined : fit(task);
    if (arm === 'talk' && task === 'order') return step === 0 ? `echo '${JSON.stringify({ text: FORMAT })}' >> "$PLOEG_OUTBOX_FILE"` : step < 12 ? wait : deliver(task, asked);
    if (arm === 'talk') return asked.includes('one JSON object per line') || step > 40 ? deliver(task, asked, asked.includes('one JSON object per line') ? 'lines' : 'list') : wait;
    if (task === 'total' && step < 2) return wait;
    return deliver(task, asked, 'list');
  };
}
