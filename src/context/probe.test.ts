import {context} from '@opentelemetry/api';
import {TracerProvider} from '@opentelemetry/sdk-trace';
import {probeAsyncContext} from './probe';
import {DEGRADED_ATTR, stampScope} from './scope';
import '../setup';

const nativeStep = new Function('context', 'return (async () => { await null; return context.active(); })')(context);

test('the probe is silent when then is patched, and marks tracers when async is native', async () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  const {instrumentationScope} = stampScope(new TracerProvider().getTracer('t')) as any;
  await probeAsyncContext();
  expect(err).not.toHaveBeenCalled();
  expect(instrumentationScope.attributes).toEqual({});

  await probeAsyncContext(nativeStep);
  expect(err).toHaveBeenCalledTimes(1);
  expect(String(err.mock.calls[0]?.[0])).toMatch(/await/);
  expect(instrumentationScope.attributes).toEqual({[DEGRADED_ATTR]: true});
});
