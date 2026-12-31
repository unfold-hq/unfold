import { createServer, type Server } from 'node:http';
import { performance } from 'node:perf_hooks';

export class TrafficMetrics {
  private buckets = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 2, 5, 10, Infinity].map(limit => ({ limit, count: 0 }));
  private total = 0;
  private failures = 0;
  private seconds = 0;
  observe(elapsed: number, failed: boolean) {
    this.total++;
    if (failed) this.failures++;
    this.seconds += elapsed;
    for (const bucket of this.buckets) if (elapsed <= bucket.limit) bucket.count++;
  }
  render(replicated: boolean) {
    return [
      '# TYPE unfold_replication_ready gauge',
      'unfold_replication_ready ' + Number(replicated),
      '# TYPE unfold_requests_total counter',
      'unfold_requests_total ' + this.total,
      '# TYPE unfold_failures_total counter',
      'unfold_failures_total ' + this.failures,
      '# TYPE unfold_duration_seconds histogram',
      ...this.buckets.map(({ limit, count }) => 'unfold_duration_seconds_bucket{le="' + (Number.isFinite(limit) ? limit : '+Inf') + '"} ' + count),
      'unfold_duration_seconds_count ' + this.total,
      'unfold_duration_seconds_sum ' + this.seconds,
      '',
    ].join('\n');
  }
}

export function monitor(server: Server, replicated: () => boolean) {
  const metrics = new TrafficMetrics();
  server.prependListener('request', (request, response) => {
    if (request.url === '/readyz' || request.url === '/healthz') return;
    const start = performance.now();
    response.once('close', () => metrics.observe((performance.now() - start) / 1000, !response.writableFinished || response.statusCode >= 500));
  });
  const listener = createServer((request, response) => {
    if (request.url !== '/metrics' || request.method !== 'GET') return response.writeHead(404).end();
    response.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' }).end(metrics.render(replicated()));
  });
  listener.listen(9099, '0.0.0.0');
  server.once('close', () => listener.close());
}
