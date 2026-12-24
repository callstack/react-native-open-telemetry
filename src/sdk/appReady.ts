import {trace} from '@opentelemetry/api';
import type {AppStart} from './shared';

type StartupTiming = {executeJavaScriptBundleEntryPointStart: number; endTime: number};

let marked = false;

export function recordAppReady(start: AppStart | undefined): void {
  if (marked || !start) return;
  marked = true;
  const tracer = trace.getTracer('react-native-open-telemetry/app-start');
  const total = tracer.startSpan('app.ready', {startTime: start.startTime}, start.context);
  const bundle = (performance as {rnStartupTiming?: StartupTiming}).rnStartupTiming;
  if (bundle)
    tracer
      .startSpan('js.bundle', {startTime: bundle.executeJavaScriptBundleEntryPointStart}, trace.setSpan(start.context, total))
      .end(bundle.endTime);
  total.end();
}
