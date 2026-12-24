import {trace} from '@opentelemetry/api';
import type {AppStart} from './shared';

type StartupTiming = {executeJavaScriptBundleEntryPointStart?: number; endTime?: number};

export function recordAppReady({startTime, context}: AppStart): void {
  const tracer = trace.getTracer('react-native-open-telemetry/app-start');
  const total = tracer.startSpan('app.ready', {startTime}, context);
  const {executeJavaScriptBundleEntryPointStart: bundleStart, endTime: bundleEnd} =
    (performance as {rnStartupTiming?: StartupTiming}).rnStartupTiming ?? {};
  if (bundleStart && bundleEnd)
    tracer.startSpan('js.bundle', {startTime: bundleStart}, trace.setSpan(context, total)).end(bundleEnd);
  total.end();
}
