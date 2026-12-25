import {context, trace} from '@opentelemetry/api';
import {scenario, spanContextOf} from '../harness/scenario';

export default scenario(
  'sampling-parent-cross',
  async ({tracer, at, native}) => {
    if (!native) throw new Error('sampling-parent-cross needs ctx.native (TestNative)');
    const notSampled = `00-${'1'.repeat(32)}-${'1'.repeat(16)}-00`;
    const nativeChild = trace.wrapSpanContext(spanContextOf(native.doWork(notSampled, at(0), at(100))));
    context.with(trace.setSpan(context.active(), nativeChild), () =>
      tracer.startSpan('js.dropped', {startTime: at(200)}).end(at(300)),
    );
    tracer.startSpan('js.kept', {startTime: at(400)}).end(at(500));
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
