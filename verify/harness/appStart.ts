import type {ScenarioCtx} from './scenario';

const NATIVE_FRAME_AFTER_RETURN_MS = 1_000;

type StartupTiming = {executeJavaScriptBundleEntryPointStart: number};

export function measureStart({getAppStart, markAppReady}: ScenarioCtx): void {
  const start = getAppStart?.();
  if (!start) throw new Error('getAppStart() returned nothing');
  const {executeJavaScriptBundleEntryPointStart} = (performance as unknown as {rnStartupTiming: StartupTiming}).rnStartupTiming;
  const sinceStart = Date.now() - start.startTime;
  const sinceBundle = performance.now() - executeJavaScriptBundleEntryPointStart;
  if (sinceStart <= sinceBundle) throw new Error(`the process started ${sinceStart} ms ago, but its JS ${sinceBundle} ms ago`);
  markAppReady?.();
  markAppReady?.();
}

export async function startThenReturn(ctx: ScenarioCtx): Promise<void> {
  measureStart(ctx);
  await ctx.backgrounded?.();
  if (ctx.getAppStart?.()) throw new Error('getAppStart() counts the time the app was away');
  await new Promise(resolve => setTimeout(resolve, NATIVE_FRAME_AFTER_RETURN_MS));
}
