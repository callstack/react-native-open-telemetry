import {context, trace} from '@opentelemetry/api';
import {scenario, spanContextOf} from '../harness/scenario';

export default scenario(
  'cross-native-to-js',
  async ({tracer, at, native}) => {
    if (!native) throw new Error('cross-native-to-js needs ctx.native (TestNative)');
    const b = trace.wrapSpanContext(spanContextOf(native.doWork('', at(0), at(100))));
    context.with(trace.setSpan(context.active(), b), () =>
      tracer.startSpan('js.after_native', {startTime: at(200)}).end(at(300)),
    );
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
