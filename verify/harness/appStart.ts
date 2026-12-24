import type {ScenarioCtx} from './scenario';

declare const __BUNDLE_START_TIME__: number;

const NATIVE_FRAME_AFTER_RETURN_MS = 1_000;

export function measureStart({getAppStart, markAppReady}: ScenarioCtx): void {
  const start = getAppStart?.();
  if (!start) throw new Error('getAppStart() returned nothing');
  const sinceStart = Date.now() - start.startTime;
  const sinceJs = performance.now() - __BUNDLE_START_TIME__;
  if (sinceStart <= sinceJs) throw new Error(`the process started ${sinceStart} ms ago, but its JS ${sinceJs} ms ago`);
  markAppReady?.();
  markAppReady?.();
}

export async function startThenReturn(ctx: ScenarioCtx): Promise<void> {
  measureStart(ctx);
  await ctx.backgrounded?.();
  if (ctx.getAppStart?.()) throw new Error('getAppStart() counts the time the app was away');
  await new Promise(resolve => setTimeout(resolve, NATIVE_FRAME_AFTER_RETURN_MS));
}
