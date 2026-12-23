import {APP_START} from './normalize';
import type {ScenarioCtx} from './scenario';

const NATIVE_FRAME_AFTER_RETURN_MS = 1_000;

type StartupTiming = {executeJavaScriptBundleEntryPointStart: number; endTime: number};

export function measureStart({getTracer, getAppStart}: ScenarioCtx): void {
  const start = getAppStart?.();
  if (!start) throw new Error('getAppStart() returned nothing');
  const {executeJavaScriptBundleEntryPointStart, endTime} = (performance as unknown as {rnStartupTiming: StartupTiming}).rnStartupTiming;
  const sinceStart = Date.now() - start.startTime;
  const sinceBundle = performance.now() - executeJavaScriptBundleEntryPointStart;
  if (sinceStart <= sinceBundle) throw new Error(`the process started ${sinceStart} ms ago, but its JS ${sinceBundle} ms ago`);
  const tracer = getTracer(APP_START);
  tracer.startSpan('home.first_layout', {startTime: start.startTime}, start.context).end();
  tracer.startSpan('js.bundle', {startTime: executeJavaScriptBundleEntryPointStart}, start.context).end(endTime);
}

export async function startThenReturn(ctx: ScenarioCtx): Promise<void> {
  measureStart(ctx);
  await ctx.backgrounded?.();
  await new Promise(resolve => setTimeout(resolve, NATIVE_FRAME_AFTER_RETURN_MS));
}
