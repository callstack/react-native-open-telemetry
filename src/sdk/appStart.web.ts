import {ROOT_CONTEXT} from '@opentelemetry/api';
import {recordAppReady} from './appReady';
import {isHidden} from './session';
import {recentStart, type AppStart} from './shared';

let started = false;
let marked = false;
let wasHidden = isHidden();
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => (wasHidden ||= isHidden()));

export function attachAppStart(enabled: boolean): void {
  started = enabled;
}

export const getAppStart = (): AppStart | undefined =>
  wasHidden || !started ? undefined : recentStart({startTime: performance.timeOrigin, context: ROOT_CONTEXT});

export function markAppReady(): void {
  const start = getAppStart();
  if (!start || marked) return;
  marked = true;
  recordAppReady(start);
}
