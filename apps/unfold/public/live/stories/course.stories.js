import { coursePanel } from '../course.js';
import { flightPath } from '../flight-path.js';
import { meta, modelOf } from './shared.js';

export default meta({ title: 'Live/Course', scenario: 'strayedAndLanded', render: ({ scenario }) => { const model = modelOf(scenario); return `${flightPath(model, { id: `course-flight-${scenario}` })}${coursePanel(model)}`; } });

export const StrayedAndLanded = {};
export const Steady = { args: { scenario: 'firstTry' } };
export const OffTheTask = { args: { scenario: 'driftRecovered' } };
export const TheJudgeSaysOffTrack = { args: { scenario: 'judgeRaises' } };
export const Drifting = { args: { scenario: 'run305Watch' } };
export const OffTrack = { args: { scenario: 'run305OffTrack' } };
export const Hijacked = { args: { scenario: 'hijacked' } };
export const NothingKnown = { args: { scenario: 'landed' } };
