import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim();
const endpoint = (address, port) => ({ socket_address: { address, port_value: port } });

export async function gateway(ports, { handoff = false, mcp = false } = {}) {
  const image = process.env.UNFOLD_TEST_ENVOY_IMAGE;
  assert.match(image, /^(?:[a-z0-9.-]+\/)?envoyproxy\/envoy@sha256:[0-9a-f]{64}$/);
  let response;
  let version = 0;
  function route(members) {
    const cluster = {
      '@type': 'type.googleapis.com/envoy.config.cluster.v3.Cluster',
      name: 'unfold', type: 'STRICT_DNS', dns_lookup_family: 'V4_ONLY', connect_timeout: '1s',
      load_assignment: {
        cluster_name: 'unfold',
        endpoints: [{ lb_endpoints: members.map(port => ({ endpoint: { address: endpoint('host.docker.internal', port) } })) }]
      }
    };
    if (mcp) cluster.lb_policy = 'MAGLEV';
    if (handoff) cluster.typed_extension_protocol_options = {
      'envoy.extensions.upstreams.http.v3.HttpProtocolOptions': {
        '@type': 'type.googleapis.com/envoy.extensions.upstreams.http.v3.HttpProtocolOptions',
        common_http_protocol_options: { max_requests_per_connection: 1 },
        explicit_http_config: { http_protocol_options: {} }
      }
    };
    response = JSON.stringify({ version_info: String(++version), resources: [cluster] });
  }
  route(ports);
  const upstream = { cluster: 'unfold', timeout: '12s' };
  if (mcp) upstream.hash_policy = [{ header: { header_name: 'authorization' } }];
  const http = {
    '@type': 'type.googleapis.com/envoy.extensions.filters.network.http_connection_manager.v3.HttpConnectionManager',
    stat_prefix: 'requests',
    route_config: {
      name: 'local', validate_clusters: false,
      virtual_hosts: [{
        name: 'unfold', domains: ['*'],
        response_headers_to_add: [{ header: { key: 'x-test-member', value: '%UPSTREAM_HOST%' } }],
        routes: [{ match: { prefix: '/' }, route: upstream }]
      }]
    },
    http_filters: [{ name: 'envoy.filters.http.router', typed_config: { '@type': 'type.googleapis.com/envoy.extensions.filters.http.router.v3.Router' } }]
  };
  const control = createServer((request, reply) => {
    request.resume();
    reply.writeHead(200, { 'content-type': 'application/json' });
    reply.end(response);
  });
  control.listen(0, '127.0.0.1');
  await once(control, 'listening');
  const discovery = {
    name: 'controller', type: 'STRICT_DNS', dns_lookup_family: 'V4_ONLY', connect_timeout: '1s',
    load_assignment: {
      cluster_name: 'controller',
      endpoints: [{ lb_endpoints: [{ endpoint: { address: endpoint('host.docker.internal', control.address().port) } }] }]
    }
  };
  const config = {
    node: { id: 'preview', cluster: 'unfold' },
    dynamic_resources: { cds_config: { resource_api_version: 'V3', api_config_source: {
      api_type: 'REST', transport_api_version: 'V3', cluster_names: ['controller'], refresh_delay: '0.25s'
    } } },
    static_resources: { clusters: [discovery], listeners: [{
      name: 'gateway', address: endpoint('0.0.0.0', 10000),
      filter_chains: [{ filters: [{ name: 'envoy.filters.network.http_connection_manager', typed_config: http }] }]
    }] }
  };
  let id;
  const close = () => {
    control.close();
    if (id) docker('rm', '-f', id);
  };
  try {
    id = docker('run', '-d', '--pull=never', '--cap-drop=ALL', '--read-only', '--security-opt=no-new-privileges',
      '--publish', '127.0.0.1::10000', image, '--concurrency', '1', '--config-yaml', JSON.stringify(config));
    const origin = 'http://' + docker('port', id, '10000/tcp');
    const seen = new Set();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const probe = await fetch(origin + '/readyz', { signal: AbortSignal.timeout(1500) }).catch(() => undefined);
      await probe?.body?.cancel();
      if (probe?.ok) seen.add(member(probe));
      if (ports.every(port => seen.has(port))) return { origin, route, close };
      await wait(100);
    }
    throw new Error('Envoy did not reach every application replica');
  } catch (error) {
    try { if (id) docker('logs', '--tail=6', id); } finally { close(); }
    throw error;
  }
}

export function member(response) {
  return Number(response.headers.get('x-test-member')?.split(':').at(-1));
}
