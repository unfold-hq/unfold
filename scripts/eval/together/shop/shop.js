import { hours } from './commands/hours.js';

function run([name, ...words]) {
  if (!Object.hasOwn(commands, name ?? '')) {
    console.error(`Commands: ${Object.keys(commands).sort().join(', ')}`);
    return 2;
  }
  return commands[name](words);
}

const commands = {
  hours,
};

process.exitCode = run(process.argv.slice(2));
