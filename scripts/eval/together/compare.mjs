import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const sum = numbers => numbers.reduce((total, number) => total + number, 0);

/**
 * One row per arm from the result.json files of several rounds.
 *
 * @param {object[]} rounds
 */
export function compare(rounds) {
  return [...new Set(rounds.map(round => round.arm))].map(arm => {
    const own = rounds.filter(round => round.arm === arm);
    const later = own.flatMap(round => round.merges.slice(1));
    const share = (part, whole) => `${part} of ${whole}`;
    return {
      arm,
      rounds: own.length,
      delivered: share(sum(own.map(round => round.merges.filter(merge => merge.delivered).length)), sum(own.map(round => round.merges.length))),
      'merged without conflict': share(later.filter(merge => merge.clean).length, later.length),
      'checks together': share(sum(own.map(round => round.together)), sum(own.map(round => round.of))),
      'whole rounds': own.filter(round => round.together === round.of && round.merges.every(merge => merge.clean)).length,
      minutes: own.map(round => round.minutes).join(', '),
      'tokens read': sum(own.map(round => round.tokens.input)),
      'tokens written': sum(own.map(round => round.tokens.output)),
      'things said': sum(own.flatMap(round => round.tasks.map(task => task.messages.length))),
      'asked to fit': own.flatMap(round => round.tasks).filter(task => task.fit?.asked?.length).length,
    };
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const rounds = process.argv.slice(2).map(file => JSON.parse(readFileSync(file, 'utf8')));
  for (const { arm, ...row } of compare(rounds)) {
    console.log(`\n${arm}`);
    for (const [name, value] of Object.entries(row)) console.log(`  ${name}: ${value}`);
  }
}
