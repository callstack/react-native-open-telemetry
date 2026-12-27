import {createNoopLogger, createNoopMeter} from '@opentelemetry/api';
import {defaultResource, resourceFromAttributes} from '@opentelemetry/resources';
import {SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import {OTLPTraceExporter} from '@opentelemetry/exporter-trace-otlp-proto';
import {startCollector} from './harness/collector';
import {assertExpected} from './harness/compare';
import {at} from './harness/scenario';
import {sequentialIds, sequentialSessionId} from '../src/internal/testMode';
import {sessionProcessor} from '../src/sdk/session';
import {allScenarios} from './scenarios';

let server: Awaited<ReturnType<typeof startCollector>>;
beforeAll(async () => {
  server = await startCollector({port: 0});
});
afterAll(() => server.close());

for (const s of allScenarios().filter(s => s.runners.includes('jest'))) {
  if (s.pending) {
    test.todo(`${s.name} [js]`);
    continue;
  }
  test(`${s.name} [js]`, async () => {
    const provider = new TracerProvider({
      idGenerator: sequentialIds('0a'),
      resource: defaultResource().merge(resourceFromAttributes({'service.name': 'verify'})),
      spanProcessors: [
        sessionProcessor(() => ({id: sequentialSessionId(), sampled: true})),
        new SimpleSpanProcessor({exporter: new OTLPTraceExporter({url: server.url + '/v1/traces'})}),
      ],
    });
    const collector = server.js;
    collector.begin(s.name);
    let actual;
    try {
      await s.run({tracer: provider.getTracer('verify'), getTracer: (n, v, o) => provider.getTracer(n, v, o), getMeter: createNoopMeter, getLogger: createNoopLogger, at});
      await provider.forceFlush();
    } finally {
      actual = collector.end();
      await provider.shutdown();
    }
    assertExpected(s.name, 'js', actual);
  });
}
