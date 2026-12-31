import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { parse, parseAllDocuments } from 'yaml';
import { minimalLive, setValues } from './chart-support.ts';
import { TrafficMetrics } from '../src/storage/traffic.ts';

const postgres = ['storeKey.existingSecret=shared', 'highAvailability.enabled=true', 'highAvailability.cluster=demo-db'];
const canary = [
  'highAvailability.canary.enabled=true', 'highAvailability.canary.prometheus=http://metrics.example',
  'highAvailability.canary.host=review.example', 'highAvailability.canary.gateway=edge', 'highAvailability.canary.gatewayNamespace=edge'
];
function render(values: string[], database = false, rejection?: RegExp) {
  const args = database ? ['demo-db', 'ops/helm/unfold-postgres'] : ['review', 'ops/helm/unfold', ...minimalLive];
  const result = spawnSync('helm', ['template', ...args, ...setValues(values)], { encoding: 'utf8' });
  if (rejection) {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, rejection);
  } else assert.equal(result.status, 0, result.stderr);
  const items = parseAllDocuments(result.stdout).map(document => document.toJS());
  return (kind: string, name?: string) => items.find(entry => entry.kind === kind && (!name || entry.metadata.name === name));
}

test('the SQLite chart stays single-writer and cannot silently turn on a canary', () => {
  const get = render([postgres[0]!]);
  assert.equal(get('Deployment').spec.replicas, 1);
  assert.equal(get('Deployment').spec.strategy.type, 'Recreate');
  assert.ok(get('PersistentVolumeClaim'));
  assert.ok(get('Service'));
  assert.equal(get('Canary'), undefined);
  render([postgres[0]!, ...canary], false, /Canary requires/);
  render(postgres.slice(1), false, /shared store key|storeKey/);
  render([...postgres, 'extraEnv[0].name=UNFOLD_STORAGE', 'extraEnv[0].value=sqlite'], false, /HA owns/);
});

test('PostgreSQL replicas drain before shutdown, spread over nodes and leave two available during voluntary disruption', () => {
  const get = render(postgres);
  assert.equal(get('PersistentVolumeClaim'), undefined);
  assert.equal(get('PodDisruptionBudget').spec.minAvailable, 2);
  assert.equal(get('PodDisruptionBudget').spec.selector.matchLabels.app, 'review');
  assert.ok(get('Service'));
  const deployment = get('Deployment').spec;
  assert.equal(deployment.replicas, 3);
  assert.deepEqual(deployment.strategy.rollingUpdate, { maxSurge: 1, maxUnavailable: 0 });
  const pod = deployment.template.spec;
  assert.equal(pod.topologySpreadConstraints[0].minDomains, 3);
  assert.deepEqual(pod.topologySpreadConstraints[0].matchLabelKeys, ['app', 'pod-template-hash']);
  const container = pod.containers[0];
  assert.ok(pod.terminationGracePeriodSeconds > container.lifecycle.preStop.sleep.seconds + 60);
  assert.equal(container.readinessProbe.httpGet.path, '/readyz');
  assert.equal(container.readinessProbe.failureThreshold, 12);
  const env = (name: string) => container.env.find((entry: { name: string }) => entry.name === name);
  assert.equal(env('UNFOLD_STORAGE').value, 'postgres');
  assert.equal(env('PGHOST').value, 'demo-db-rw');
  assert.equal(env('UNFOLD_POSTGRES_STANDBY').value, 'demo-db-r');
  assert.equal(env('PGPASSWORD').valueFrom.secretKeyRef.name, 'demo-db-app');
  assert.equal(env('PGSSLROOTCERT').value, '/etc/postgres/ca.crt');
  assert.equal(env('UNFOLD_POSTGRES_BOOTSTRAP'), undefined);
});

test('Flagger owns routing, protects the primary and stops on a bad or empty sample', () => {
  render([...postgres, canary[0]!], false, /Prometheus|canary route host|Gateway/);
  const get = render([...postgres, ...canary]);
  assert.equal(get('Service'), undefined);
  assert.equal(get('PodDisruptionBudget', 'review').spec.selector.matchLabels.app, 'review-primary');
  assert.equal(get('PodDisruptionBudget', 'review-candidate').spec.selector.matchLabels.app, 'review');
  assert.equal(get('PodMonitor').spec.selector.matchLabels.app, 'review');
  const spec = get('Canary').spec;
  assert.equal(spec.service.hosts[0], 'review.example');
  assert.deepEqual(spec.analysis.stepWeights, [5, 25, 50, 100]);
  assert.equal(spec.analysis.threshold, 1);
  assert.deepEqual(spec.analysis.metrics.map((entry: { thresholdRange: unknown }) => entry.thresholdRange), [{ min: 1 }, { min: 100 }, { max: 0 }, { max: 0.75 }]);
  for (const [name, fallback] of Object.entries({ errors: 100, samples: 0, latency: 3600, replication: 0 })) {
    const query = get('MetricTemplate', 'review-' + name).spec.query;
    assert.ok(query.endsWith('or vector(' + fallback + ')'));
    assert.ok(query.includes('pod=~"review-[a-z0-9]+-[a-z0-9]+"'));
  }
});

test('the Envoy handoff policy limits upstream reuse only for the bridge', () => {
  const policy = parse(readFileSync('ops/cluster/envoy-migration/connection-policy.yaml', 'utf8'));
  assert.equal(policy.kind, 'BackendTrafficPolicy');
  assert.deepEqual(policy.spec.targetRefs, [{ group: 'gateway.networking.k8s.io', kind: 'HTTPRoute', name: 'unfold-migration' }]);
  assert.deepEqual(policy.spec.circuitBreaker, { maxRequestsPerConnection: 1 });
  assert.equal(policy.spec.retry, undefined);
});

test('the dedicated MCP route keeps a bearer on one replica without retrying an action', () => {
  const policy = parse(readFileSync('ops/cluster/envoy-mcp/affinity.yaml', 'utf8'));
  assert.equal(policy.kind, 'BackendTrafficPolicy');
  assert.deepEqual(policy.spec.targetRefs, [{ group: 'gateway.networking.k8s.io', kind: 'HTTPRoute', name: 'unfold-mcp' }]);
  assert.deepEqual(policy.spec.loadBalancer, {
    type: 'ConsistentHash', consistentHash: { type: 'Headers', headers: [{ name: 'Authorization' }] }
  });
  assert.equal(policy.spec.retry, undefined);
});

test('the optional operator patch keeps controllers on separate hosts with an eviction budget', () => {
  const read = (file: string) => parse(readFileSync('ops/cluster/cloudnative-pg-ha/' + file, 'utf8'));
  const controller = read('controller.patch.yaml');
  const budget = read('budget.yaml');
  const pod = controller.spec.template.spec;
  assert.equal(controller.spec.replicas, 2);
  assert.equal(controller.spec.strategy.rollingUpdate.maxUnavailable, 0);
  assert.equal(pod.containers[0].resources.limits.cpu, null);
  const rule = pod.affinity.podAntiAffinity.requiredDuringSchedulingIgnoredDuringExecution[0];
  assert.equal(rule.topologyKey, 'kubernetes.io/hostname');
  assert.deepEqual(rule.labelSelector, budget.spec.selector);
  assert.equal(budget.metadata.namespace, controller.metadata.namespace);
  assert.equal(budget.spec.minAvailable, 1);
});

test('a separate database release pins the image and waits for one of two synchronous replicas', () => {
  render([], true, /digest/);
  const get = render(['imageName=registry.example/postgres:18@sha256:' + 'a'.repeat(64), 'storageClass=local'], true);
  const cluster = get('Cluster');
  assert.equal(cluster.metadata.annotations['helm.sh/resource-policy'], 'keep');
  assert.equal(cluster.spec.instances, 3);
  assert.equal(cluster.spec.postgresql.parameters.synchronous_commit, 'remote_apply');
  assert.equal(cluster.spec.postgresql.parameters.wal_retrieve_retry_interval, '500ms');
  assert.equal(cluster.spec.affinity.podAntiAffinityType, 'required');
  assert.deepEqual(cluster.spec.postgresql.synchronous, { method: 'any', number: 1, dataDurability: 'required', failoverQuorum: true });
});

test('canary metrics count failures and cumulative request durations', () => {
  const metrics = new TrafficMetrics();
  metrics.observe(0.75, false);
  metrics.observe(3, true);
  assert.match(metrics.render(false), /unfold_replication_ready 0/);
  const result = metrics.render(true);
  assert.match(result, /unfold_replication_ready 1/);
  assert.match(result, /unfold_requests_total 2/);
  assert.match(result, /unfold_failures_total 1/);
  assert.ok(result.includes('unfold_duration_seconds_bucket{le="0.75"} 1'));
  assert.ok(result.includes('unfold_duration_seconds_bucket{le="+Inf"} 2'));
});

test('database backups require an explicit destination and credentials, and recovery uses a separate history', () => {
  const values = ['imageName=registry.example/postgres:18@sha256:' + 'b'.repeat(64), 'storageClass=local'];
  const source = ['backup.enabled=true', 'backup.destinationPath=s3://archive/primary', 'backup.credentialsSecret=archive-write'];
  const recovery = ['recovery.enabled=true', 'recovery.destinationPath=s3://archive/primary', 'recovery.credentialsSecret=archive-read',
    'recovery.serverName=primary', 'recovery.targetTime=2026-11-01T10:12:34Z'];
  const plain = render(values, true);
  assert.equal(plain('ScheduledBackup'), undefined);
  assert.equal(plain('Cluster').spec.backup, undefined);
  render([...values, 'backup.enabled=true'], true, /destinationPath/);
  render([...values, ...source.slice(0, 2)], true, /credentialsSecret/);
  render([...values, ...source, 'backup.endpointURL=http://insecure.example'], true, /HTTPS/);
  render([...values, ...source, 'backup.schedule=0 2 * * *'], true, /six-field/);
  render([...values, ...source, 'backup.retentionPolicy=0d'], true, /retention/);
  render([...values, ...recovery, 'recovery.targetTime=2026-02-31T12:00:00Z'], true, /targetTime/);
  const primary = render([...values, ...source], true);
  const scheduled = primary('ScheduledBackup');
  assert.equal(scheduled.spec.cluster.name, 'demo-db');
  assert.equal(scheduled.spec.immediate, true);
  assert.equal(scheduled.spec.method, 'barmanObjectStore');
  assert.equal(primary('Cluster').spec.backup.barmanObjectStore.s3Credentials.accessKeyId.name, 'archive-write');
  render([...values, ...recovery.slice(0, -1)], true, /targetTime/);
  render([...values, ...recovery, 'recovery.serverName=demo-db'], true, /new release/);
  render([...values, ...source, ...recovery], true, /separate archive/);
  const restored = render([...values, ...recovery, ...source, 'backup.destinationPath=s3://archive/restored'], true)('Cluster').spec;
  assert.equal(restored.bootstrap.initdb, undefined);
  assert.equal(restored.bootstrap.recovery.source, restored.externalClusters[0].name);
  assert.equal(restored.bootstrap.recovery.recoveryTarget.targetTime, '2026-11-01T10:12:34Z');
  assert.equal(restored.externalClusters[0].barmanObjectStore.serverName, 'primary');
  assert.equal(restored.externalClusters[0].barmanObjectStore.s3Credentials.secretAccessKey.name, 'archive-read');
  assert.equal(restored.backup.barmanObjectStore.destinationPath, 's3://archive/restored');
});
