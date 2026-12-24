import { html, inline } from './html.mjs';
import { stepsOf } from './model.mjs';
import { headingOf, sourceLink } from './sources.mjs';

const certaintyLabels = {
  observed: 'A test shows it',
  implemented: 'The code does it',
  documented: 'A page says so',
  assumed: 'Not confirmed',
};

const toneLabels = {
  people: 'A person',
  agents: 'An agent',
  ours: 'Unfold or Ploeg',
  others: 'Other software',
  unclear: 'Unknown, or it varies',
};

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const processFile = (process) => `processes/${process.id}.html`;
const drawing = (view) => `viewer/index.html#/view/${view}/`;

export function writePages(map) {
  const ordered = map.config.groups.flatMap((group) => group.processes.map((id) => map.processes.find((process) => process.id === id)));
  return {
    'index.html': overviewPage(map),
    'walkthrough.html': walkthroughPage(map),
    'c4.html': c4Page(map),
    'ways-in.html': waysInPage(map),
    'not-mapped.html': notMappedPage(map),
    ...Object.fromEntries(
      ordered.map((process, index) => [processFile(process), processPage(map, process, { previous: ordered[index - 1], next: ordered[index + 1] })]),
    ),
  };
}

const mainLinks = [
  ['index.html', 'Overview'],
  ['walkthrough.html', 'Walkthrough'],
  ['c4.html', 'C4 drawings'],
  ['ways-in.html', 'Every way in'],
  ['not-mapped.html', 'Not mapped yet'],
];

function page({ title, root = '', current, config, body, wide = false }) {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title === config.title ? title : `${title} · ${config.title}`}</title>
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${root}style.css">
</head>
<body>
<a class="skip" href="#content">Skip to the content</a>
<header class="top">
<a class="brand" href="${root}index.html"><picture><source srcset="${root}mark-night.svg" media="(prefers-color-scheme: dark)"><img src="${root}favicon.svg" alt="" width="28" height="28"></picture>Unfold <span>processes</span></a>
<nav aria-label="Main">${mainLinks.map(([href, label]) => html`<a href="${root}${href}"${current === href && html` aria-current="page"`}>${label}</a>`)}</nav>
</header>
<main id="content"${wide && html` class="wide"`}>
${body}
</main>
</body>
</html>
`.toString();
}

const stepLink = (id) => {
  const [process, , step] = id.split('.');
  return `processes/${process}.html#${step}`;
};

function countedFindings({ processes, actors, flags }, mainLine) {
  const steps = processes.flatMap(stepsOf);
  const onMainLine = processes.filter(({ id }) => mainLine.processes.includes(id)).flatMap(stepsOf);
  const byPeople = onMainLine.filter((step) => actors.get(step.actors[0]).tone === 'people');
  const untested = processes.filter((process) => stepsOf(process).every((step) => step.tests.length === 0));
  return [
    `A person does ${byPeople.length} of the ${onMainLine.length} steps on the main line. Unfold, Ploeg, agents and other software do the rest.`,
    `${steps.filter((step) => step.behind.some((flag) => !flags.get(flag).on)).length} steps do nothing until an administrator turns on a flag.`,
    untested.length > 0 && html`No test shows a step of ${untested.map((process, index) => html`${index > 0 && (index === untested.length - 1 ? ' or ' : ', ')}<a href="${processFile(process)}">${process.title}</a>`)}.`,
  ].filter(Boolean);
}

const legend = () =>
  html`<ul class="legend" aria-label="Colours">${Object.entries(toneLabels).map(([tone, label]) => html`<li><span class="swatch ${tone}"></span>${label}</li>`)}</ul>`;

function overviewPage(map) {
  const { processes, entries, config } = map;
  const byId = new Map(processes.map((process) => [process.id, process]));
  const steps = processes.flatMap(stepsOf);
  const count = (certainty) => steps.filter((step) => step.certainty === certainty).length;
  const [main, ...others] = config.groups;
  const card = (id, index, group) => {
    const process = byId.get(id);
    return html`<li><a class="card" href="${processFile(process)}">
${group.numbered && html`<span class="number">${index + 1}</span>`}
<strong>${process.title}</strong>
<span>${inline(process.description)}</span>
<small>${plural(process.parts.length, 'part')}, ${plural(stepsOf(process).length, 'step')}</small>
</a></li>`;
  };
  const section = (group) => html`<section><h2>${group.title}</h2>
<p>${inline(group.intro)}</p>
<ol class="cards${group.numbered && ' line'}">${group.processes.map((id, index) => card(id, index, group))}</ol></section>`;
  return page({
    title: config.title,
    current: 'index.html',
    config,
    body: html`<h1>${config.title}</h1>
<p class="lead">${inline(config.intro)}</p>
<p>Pick a process to read it, or take the <a href="walkthrough.html">walkthrough</a> to see all ${processes.reduce((sum, process) => sum + process.parts.length, 0)} drawings one by one.</p>
${section(main)}
<section><h2>What stands out</h2>
<ul class="findings">
${countedFindings(map, main).map((finding) => html`<li>${finding}</li>`)}
${config.standsOut.map(({ text, step }) => html`<li>${inline(text)} <a href="${stepLink(step)}">See the step</a></li>`)}
</ul></section>
${others.map(section)}
<section><h2>How sure we are</h2>
<dl class="numbers">
<div><dt>${steps.length}</dt><dd>steps in ${processes.length} processes</dd></div>
<div><dt>${count('observed')}</dt><dd>shown by a test</dd></div>
<div><dt>${count('implemented')}</dt><dd>shown by the code only</dd></div>
<div><dt>${count('documented')}</dt><dd>shown by a page only</dd></div>
<div><dt>${count('assumed')}</dt><dd>not confirmed</dd></div>
<div><dt>${entries.reduce((sum, { found }) => sum + found.length, 0)}</dt><dd><a href="ways-in.html">ways in</a>, all tied to a step</dd></div>
</dl>
<p>A check in every pull request reads the model again: it fails when a file, a function or a test behind a step is gone, and when a new API call, job, workflow, flag or guide belongs to no step.</p></section>`,
  });
}

function partsMap(process, actors, link) {
  let number = 0;
  return html`<ol class="map" style="--columns: ${process.parts.length}">${process.parts.map(
    (part) => html`<li class="column">
<h3>${part.title}</h3>
<ol>${part.steps.map((step) => {
      number += 1;
      const actor = actors.get(step.actors[0]);
      return html`<li><a class="chip ${actor.tone}" href="${link(step)}"><span class="number">${number}</span><span class="what">${step.title}</span><span class="who">${actor.title}</span></a></li>`;
    })}</ol>
</li>`,
  )}</ol>`;
}

function sourceLinks(sources, { repositories, files }) {
  return sources.map((source, index) => {
    const { label, detail, href } = sourceLink(source, repositories, files);
    return html`${index > 0 && ', '}<a href="${href}" title="${detail}">${label}</a>`;
  });
}

const guideLinks = (guides, { repositories, files }) =>
  html`<ul class="guides">${guides.map((guide) => html`<li><a href="${sourceLink(guide, repositories, files).href}">${headingOf(guide, files)}</a></li>`)}</ul>`;

const flagNames = (names, flags) =>
  names.map((name, index) => html`${index > 0 && (index === names.length - 1 ? ' and ' : ', ')}<code>${name}</code> (${flags.get(name).on ? 'on' : 'off'} by default)`);

const flagNotes = (step, flags) =>
  html`${step.behind.length > 0 && html`<p class="note flag"><strong>Behind a flag:</strong> ${flagNames(step.behind, flags)}</p>`}${step.changesWith.length > 0 && html`<p class="note flag"><strong>Changes with a flag:</strong> ${flagNames(step.changesWith, flags)}</p>`}`;

function stepBody(step, map) {
  const actor = map.actors.get(step.actors[0]);
  const system = step.systems[0] && map.actors.get(step.systems[0]);
  return html`<p class="where"><span class="swatch ${actor.tone}"></span>${actor.title}${system && html` <span aria-hidden="true">→</span> <span class="swatch ${system.tone}"></span>${system.title}`}</p>
${step.text.map((paragraph) => html`<p>${inline(paragraph)}</p>`)}
${flagNotes(step, map.flags)}
${step.watchOuts.map((text) => html`<p class="note watch"><strong>Watch out:</strong> ${inline(text)}</p>`)}
${step.questions.map((text) => html`<p class="note question"><strong>Question:</strong> ${inline(text)}</p>`)}
<p class="source"><span class="certainty ${step.certainty}">${certaintyLabels[step.certainty]}</span> ${sourceLinks(step.sources, map)}${step.tests.length > 0 && html`<br>Test: ${sourceLinks(step.tests, map)}`}</p>`;
}

function processPage(map, process, { previous, next }) {
  let number = 0;
  return page({
    title: process.title,
    root: '../',
    config: map.config,
    body: html`<h1>${process.title}</h1>
<p class="lead">${inline(process.description)}</p>
<dl class="facts">
<div><dt>Begins when</dt><dd>${process.begins}</dd></div>
<div><dt>Ends when</dt><dd>${process.ends}</dd></div>
<div><dt>The parts run</dt><dd>${process.flow}</dd></div>
<div><dt>Checked</dt><dd>${process.checked}</dd></div>
</dl>
${legend()}
${partsMap(process, map.actors, (step) => `#${step.anchor}`)}
${process.parts.map(
      (part) => html`<section id="part-${part.anchor}">
<h2>${part.title}</h2>
<p><a href="../walkthrough.html#${part.id}">See the drawing</a></p>
${part.steps.map((step) => {
        number += 1;
        return html`<article id="${step.anchor}"><h3><span class="number">${number}</span> ${step.title}</h3>
${stepBody(step, map)}</article>`;
      })}
</section>`,
    )}
${process.guides.length > 0 && html`<section><h2>Read more</h2>${guideLinks(process.guides, map)}</section>`}
<nav class="around" aria-label="Other processes">${previous && html`<a href="${previous.id}.html">Previous: ${previous.title}</a>`}${next && html`<a href="${next.id}.html">Next: ${next.title}</a>`}</nav>`,
  });
}

function walkthroughPage(map) {
  const { processes, actors, config } = map;
  const byId = new Map(processes.map((process) => [process.id, process]));
  const screens = config.groups.flatMap((group) => group.processes.flatMap((id) => byId.get(id).parts.map((part) => ({ process: byId.get(id), part }))));
  return page({
    title: 'Walkthrough',
    current: 'walkthrough.html',
    config,
    wide: true,
    body: html`<div class="walk">
<div class="stage">
<div class="bar">
<button type="button" data-move="-1">Previous</button>
<span data-count aria-live="polite"></span>
<button type="button" data-move="1">Next</button>
<label><input type="checkbox" data-share> Hide warnings and sources</label>
</div>
<iframe title="Drawing" data-frame></iframe>
</div>
<div class="details">${screens.map(
      ({ process, part }) => html`<section data-screen="${part.id}" data-view="${part.view}" data-of="${process.id}" hidden>
<p class="crumb"><a href="${processFile(process)}#part-${part.anchor}">${process.title}</a></p>
<h1>${part.title}</h1>
<p class="on-phone"><a href="${drawing(part.view)}?dynamic=sequence">Open the drawing</a></p>
${part.steps.map(
        (step, index) =>
          html`<details><summary><span class="number">${index + 1}</span> ${step.title} <span class="who">${actors.get(step.actors[0]).title}</span></summary>${stepBody(step, map)}</details>`,
      )}
</section>`,
    )}</div>
<nav class="screens" aria-label="Drawings">${config.groups.map(
      (group) => html`<h2>${group.title}</h2>${group.processes.map(
        (id) => html`<details data-process="${id}"><summary>${byId.get(id).title}</summary><ul>${byId.get(id).parts.map((part) => html`<li><a href="#${part.id}">${part.title}</a></li>`)}</ul></details>`,
      )}`,
    )}</nav>
</div>
<script src="walkthrough.js"></script>`,
  });
}

function c4Page({ processes, actors, config }) {
  const does = (actor, role) =>
    processes.flatMap((process) => stepsOf(process).filter((step) => step[role][0] === actor.id).map((step) => ({ process, step })));
  const rows = [...actors.values()]
    .map((actor) => ({ actor, acts: does(actor, 'actors'), used: does(actor, 'systems') }))
    .filter(({ acts, used }) => acts.length + used.length > 0);
  const stepLinks = (found) =>
    found.length > 0 &&
    html`<details><summary>${plural(found.length, 'step')}</summary>${found.map(({ process, step }, index) => html`${index > 0 && ', '}<a href="${processFile(process)}#${step.anchor}">${step.title}</a>`)}</details>`;
  return page({
    title: 'C4 drawings',
    current: 'c4.html',
    config,
    body: html`<h1>C4 drawings</h1>
<p class="lead">The same model, from far away to close by. The arrows come from the steps: an arrow that no step uses fails the check.</p>
${legend()}
${config.drawings.map(
      ({ title, view, text, tall }, index) => html`<section><h2><span class="number">${index + 1}</span> ${title}</h2>
<p>${inline(text)} <a href="${drawing(view)}">Open it large</a></p>
<iframe class="drawing${tall && ' tall'}" title="${title}" data-drawing="${view}" loading="lazy"></iframe></section>`,
    )}
<h2>Who does what</h2>
<div class="scroll"><table>
<thead><tr><th scope="col">Who or what</th><th scope="col">Does</th><th scope="col">Is used in</th></tr></thead>
<tbody>${rows.map(
      ({ actor, acts, used }) =>
        html`<tr><th scope="row"><span class="swatch ${actor.tone}"></span>${actor.title}<small>${inline(actor.description)}</small></th><td>${stepLinks(acts)}</td><td>${stepLinks(used)}</td></tr>`,
    )}</tbody>
</table></div>
<script src="drawings.js"></script>`,
  });
}

function flagRows(flags, processes) {
  const steps = processes.flatMap((process) => stepsOf(process).map((step) => ({ process, step })));
  const linked = (found) => found.map(({ process, step }, index) => html`${index > 0 && ', '}<a href="${processFile(process)}#${step.anchor}">${step.title}</a>`);
  return [...flags.values()].map(({ name, title, on }) => ({
    name,
    title,
    on,
    steps: linked(steps.filter(({ step }) => step.behind.includes(name) || step.changesWith.includes(name))),
  }));
}

function waysInPage({ processes, entries, flags, config }) {
  const placed = new Map(processes.flatMap((process) => stepsOf(process).map((step) => [step.id, { process, step }])));
  const target = (key) => {
    if (!placed.has(key)) {
      return html`<span class="quiet">In no process. ${key}.</span>`;
    }
    const { process, step } = placed.get(key);
    return html`<a href="${processFile(process)}#${step.anchor}">${step.title}</a><small>${process.title}</small>`;
  };
  const table = (heads, rows) => html`<div class="scroll"><table class="ways">
<thead><tr>${heads.map((head) => html`<th scope="col">${head}</th>`)}</tr></thead>
<tbody>${rows.map((cells) => html`<tr>${cells.map((cell) => html`<td>${cell}</td>`)}</tr>`)}</tbody>
</table></div>`;
  const kind = (title, count, intro, content) => html`<details class="kind"><summary><h2>${title}</h2> <span class="quiet">${count}</span></summary>
<p>${intro}</p>
${content}</details>`;
  const flagsOff = [...flags.values()].filter(({ on }) => !on).length;
  return page({
    title: 'Every way in',
    current: 'ways-in.html',
    config,
    body: html`<h1>Every way in</h1>
<p class="lead">Everything that sets Unfold or Ploeg in motion, and every guide, with the step it belongs to.</p>
<p>These lists come from the code. When a new API call, job, workflow, flag or guide is not on this page, the check fails.</p>
${entries.map(({ title, intro, found, rules }) => {
      const steps = Map.groupBy(rules, (rule) => rule.step ?? rule.outside);
      return kind(title, found.length, intro, table(['Step', 'Ways in'], [...steps].map(([key, same]) => [target(key), codes(same.flatMap((rule) => rule.entries))])));
    })}
${kind(
      'Features behind a flag',
      flags.size,
      `An administrator turns these on. Some of them anybody can try for themselves under Settings › Labs. ${flagsOff} of the ${flags.size} are off by default.`,
      table(
        ['Feature', 'By default', 'Steps'],
        flagRows(flags, processes).map(({ name, title, on, steps }) => [html`${title}<small><code>${name}</code></small>`, on ? 'On' : 'Off', steps]),
      ),
    )}`,
  });
}

const codes = (entries) => html`<ul class="codes">${entries.map((entry) => html`<li><code>${entry}</code></li>`)}</ul>`;

function notMappedPage({ config, processes }) {
  const questions = processes.flatMap((process) => stepsOf(process).flatMap((step) => step.questions.map((question) => ({ process, step, question }))));
  return page({
    title: 'Not mapped yet',
    current: 'not-mapped.html',
    config,
    body: html`<h1>Not mapped yet</h1>
<p class="lead">What this map leaves out, and what we could not find out.</p>
${config.notMapped.map((gap) => html`<article><h2>${gap.what}</h2><p>${inline(gap.found)}</p>${gap.question && html`<p class="note question"><strong>Question:</strong> ${inline(gap.question)}</p>`}</article>`)}
${questions.length > 0 && html`<h2>Open questions in the steps</h2><ul>${questions.map(({ process, step, question }) => html`<li><a href="${processFile(process)}#${step.anchor}">${step.title}</a>: ${inline(question)}</li>`)}</ul>`}`,
  });
}
