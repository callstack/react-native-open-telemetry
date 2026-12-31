import {context} from '@opentelemetry/api';
import {TracerProvider} from '@opentelemetry/sdk-trace';
import {probeAsyncContext} from './probe';
import {DEGRADED_ATTR, stampScope} from './scope';
import '../setup';

test('the probe is silent when context survives await, and marks tracers when it does not', async () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  const scope = () => (stampScope(new TracerProvider().getTracer('t')) as any).instrumentationScope;
  await probeAsyncContext();
  expect(err).not.toHaveBeenCalled();
  expect(scope().attributes).toEqual({});

  context.disable();
  await probeAsyncContext();
  expect(err).toHaveBeenCalledTimes(1);
  expect(scope().attributes).toEqual({[DEGRADED_ATTR]: true});
});
