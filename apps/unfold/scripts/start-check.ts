import { checkStart, startLogLine, type StartCheckLimits } from '../src/start-check.ts';

const verdict = await checkStart(JSON.parse(process.env.UNFOLD_START_CHECK_LIMITS ?? '{"awaited":[],"unmounted":[]}') as StartCheckLimits);
const line = JSON.stringify(startLogLine(verdict));
if (verdict.outcome === 'started') console.log(line);
else console.error(line);
process.exit(verdict.outcome === 'refused' ? 1 : 0);
