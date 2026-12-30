import { cluster, figures, laneChart, note, segmented, stack } from '../../components/index.js';
import { duration } from '../../core/format.js';
import { agentExtent, streamExtent, streamStats, streamTicks } from '../../core/value-stream.js';

function headline(stats) {
  const figure = (label, seconds, means) => seconds === null ? null : { label, value: duration(seconds), means };
  return figures([
    figure(stats.closed ? 'Lead time' : 'Since created', stats.total, stats.closed ? 'Created to done.' : 'Still open.'),
    figure('Before the first Run', stats.beforeFirstRun, 'Waiting for an agent.'),
    figure('Agents', stats.agents, 'Run time, summed.'),
    figure('CI', stats.ci, 'Run time, summed.'),
    figure('In review', stats.review, 'Ready until merged.'),
    figure('Merge to deploy', stats.deploy, 'Summed per environment.'),
  ].filter(Boolean), { label: 'Where the time went' });
}

const opensRun = lane => ({ ...lane, bars: lane.bars.map(bar => bar.runId ? { ...bar, action: 'work-run', data: { id: bar.runId } } : bar) });

/**
 * The value stream of a Work Item: where the time went in figures, then who worked and what waited on one time axis.
 * `zoom` is `all` (the whole stream) or `agents` (from the first attempt on); the choice shows only when the agents
 * worked in less than half of the stream. '' without a moment to draw.
 * @param {{ lanes: object[], stream: object|null, now: number, zoom?: 'all'|'agents', label?: string }} options `lanes` from `streamLanes`.
 * @returns {string}
 */
export function streamChart({ lanes, stream, now, zoom = 'all', label = 'Value stream' }) {
  const whole = streamExtent(lanes, now);
  if (!whole) return '';
  const agents = agentExtent(lanes, now);
  const zoomable = agents && agents.to - agents.from < (whole.to - whole.from) / 2;
  const span = zoomable && zoom === 'agents' ? agents : whole;
  return stack([
    headline(streamStats(lanes, { stream, now })),
    zoomable ? cluster([segmented({ label: 'Time range', action: 'work-stream-zoom', items: [{ id: 'all', label: 'Whole stream', selected: span === whole }, { id: 'agents', label: 'Agent work', selected: span !== whole }] })]) : '',
    laneChart({ lanes: lanes.map(opensRun), span, ticks: streamTicks(span), now, label }),
    ...(stream?.notes ?? []).map(text => note({ text })),
  ]);
}
