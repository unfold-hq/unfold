import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseAllDocuments, stringify } from 'yaml';

const chart = execFileSync('helm', ['template', 'review', 'ops/helm/unfold', ...[
  'ploeg.enabled=false', 'mode=live', 'config.ploeg.url=http://ploeg.example', 'config.ploeg.tokenEnv=PLOEG_OPERATOR_TOKEN',
  'storeKey.existingSecret=shared', 'highAvailability.enabled=true', 'highAvailability.cluster=demo-db',
  'highAvailability.canary.enabled=true', 'highAvailability.canary.prometheus=http://metrics.example',
  'highAvailability.canary.host=review.example', 'highAvailability.canary.gateway=edge', 'highAvailability.canary.gatewayNamespace=edge'
].flatMap(value => ['--set', value])], { encoding: 'utf8' });
const objects = parseAllDocuments(chart).map(doc => doc.toJS());
const { metrics } = objects.find(resource => resource.kind === 'Canary').spec.analysis;
const checks = metrics.map(({ templateRef: { name }, thresholdRange: { min, max } }) => {
  const { query } = objects.find(resource => resource.kind === 'MetricTemplate' && resource.metadata.name === name).spec;
  return '(' + query + ') ' + (min !== undefined ? '>= bool ' + min : '<= bool ' + max);
});
function replication(status = '1+0x12', count = 3) {
  return ['abcde', 'bcdef', 'cdefg'].slice(0, count).map((suffix, index) => ({
    series: 'unfold_replication_ready{namespace="default",pod="review-abc123-' + suffix + '"}',
    values: index ? '1+0x12' : status
  }));
}
function traffic({ pod = 'review-abc123-abcde', requests = 30, failures = 0, slow = false }) {
  const labels = 'namespace="default",pod="' + pod + '"';
  return [
    { series: 'unfold_requests_total{' + labels + '}', values: '0+' + requests + 'x12' },
    { series: 'unfold_failures_total{' + labels + '}', values: '0+' + failures + 'x12' },
    ...['0.5', '0.75', '1', '5', '+Inf'].map(limit => ({
      series: 'unfold_duration_seconds_bucket{le="' + limit + '",' + labels + '}',
      values: '0+' + (slow && Number(limit) < 5 ? 0 : requests) + 'x12'
    }))
  ];
}
function scenario(name, series, approved, health = replication()) {
  return {
    name, interval: '10s', input_series: [...traffic({ pod: 'review-primary-abc123-abcde' }), ...series, ...health],
    promql_expr_test: [{
      expr: checks.map(check => '(' + check + ')').join(' * '), eval_time: '90s',
      exp_samples: [{ labels: '{}', value: Number(approved) }]
    }]
  };
}
const directory = mkdtempSync(join(tmpdir(), 'unfold-canary-'));
try {
  const file = join(directory, 'analysis.yaml');
  writeFileSync(file, stringify({ evaluation_interval: '10s', tests: [
    scenario('healthy', traffic({}), true),
    scenario('read-only during promotion', traffic({}), false, replication('1 1 1 1 1 1 0 1 1 1 1 1 1')),
    scenario('one missing candidate', traffic({}), false, replication(undefined, 2)),
    scenario('missing replication series', traffic({}), false, []),
    scenario('stale candidate', traffic({}), false, replication('1 1 1 1 1 1 _ _ _ _ _ _ _')),
    scenario('server error', traffic({ failures: 1 }), false),
    scenario('slow', traffic({ slow: true }), false),
    scenario('too few requests', traffic({ requests: 1 }), false),
    scenario('idle', traffic({ requests: 0 }), false),
    scenario('primary only', [], false),
    scenario('missing error counter', traffic({}).filter(row => !row.series.startsWith('unfold_failures')), false),
    scenario('missing histogram', traffic({}).slice(0, 2), false)
  ] }));
  execFileSync('promtool', ['test', 'rules', file], { stdio: 'inherit' });
} finally { rmSync(directory, { recursive: true, force: true }); }
