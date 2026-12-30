import { ploegDemo } from '../src/ploeg-demo.ts';
import { summaryTotals } from '../src/ploeg.ts';

/** The moment the example Runs and events below are read at. */
export const now = Date.parse('2026-09-10T09:00:00Z');

export const event = (id, action = 'run.claimed', team = 'delivery', extra = {}) => ({ id: String(id), at: '2026-09-10T08:00:00Z', actor: 'ploegd:shift-engine', action, workItemId: '105', team, detail: {}, workItemTitle: 'Round half-cent totals', ...extra });

export const summary = (window = '24h', demo = false) => { const { generatedAt, teams } = ploegDemo.summary(window, ploegDemo.items); return { demo, window, generatedAt, teams, totals: summaryTotals(teams), fetchedAt: generatedAt }; };

export const run = extra => ({ id: '61', workItemId: '205', workItemTitle: 'Show the delivery window', externalRef: 'VIK-642', team: 'delivery', role: 'implementer', round: 1, writes: true, state: 'finished', outcome: 'pr_opened', verdict: '', failureReason: '', startedAt: '2026-09-10T08:00:00Z', finishedAt: '2026-09-10T08:20:00Z', durationSeconds: 1200, authorizedUsd: 1.5, settledUsd: 0.88, observedUsd: null, reservedModels: [], usage: { inputTokens: 12345, outputTokens: 678, models: ['claude-sonnet', 'claude-haiku'] }, ...extra });
