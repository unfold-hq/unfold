import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');
const listFile = 'test/integration/vscode-commands.json';
const manifest = JSON.parse(read('package.json'));
const ownCommands = new Set<string>(manifest.contributes.commands.map((command: { command: string }) => command.command));
const checkedInVsCode: { listedByGetCommands: string[]; notListedSoExecutedWith: Record<string, unknown[]> } = JSON.parse(read(listFile));
const named = [...checkedInVsCode.listedByGetCommands, ...Object.keys(checkedInVsCode.notListedSoExecutedWith)];
const sources = readdirSync(new URL('src/', root)).filter(name => name.endsWith('.ts')).map(name => ({ name, text: read(`src/${name}`) }));

function commandOf(argument: string): string | undefined {
  const literal = /^(['"])([^'"]+)\1$/.exec(argument);
  if (literal) return literal[2];
  if (!/^[A-Za-z_]\w*$/.test(argument)) return undefined;
  for (const { text } of sources) {
    const constant = new RegExp(`\\bconst ${argument} = '([^']+)'`).exec(text);
    if (constant) return constant[1];
  }
  return undefined;
}

const executions = sources.flatMap(({ name, text }) => [...text.matchAll(/\bexecuteCommand(?:<[^<>()]*>)?\(\s*([^\s,)]+)/g)].map(([, argument]) => ({ where: `src/${name}: executeCommand(${argument}`, command: commandOf(argument) })));
const executedVsCodeCommands = [...new Set(executions.flatMap(execution => execution.command && !ownCommands.has(execution.command) ? [execution.command] : []))].sort();

test('every command the extension executes is one this scan can read: a string or a constant holding one', () => {
  assert.ok(executions.length > 0, 'the scan finds the executeCommand calls in src/');
  assert.deepEqual(executions.filter(execution => !execution.command).map(execution => execution.where), []);
});

test('every VS Code command the extension executes is named in the list the integration suite checks in a running VS Code, and the list names no other', () => {
  assert.deepEqual(executedVsCodeCommands.filter(command => !named.includes(command)), [], `src/ executes these commands that the extension does not contribute, and ${listFile} does not name them`);
  assert.deepEqual(named.filter(command => !executedVsCodeCommands.includes(command)), [], `${listFile} names these commands, and none is a VS Code command that src/ executes`);
  assert.equal(new Set(named).size, named.length, `${listFile} names each command once`);
});

test('the integration suite takes the VS Code commands it checks from that list', () => {
  assert.match(read('test/integration/suite/extension.test.cjs'), /require\('\.\.\/vscode-commands\.json'\)/);
});
