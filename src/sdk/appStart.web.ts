import {ROOT_CONTEXT} from '@opentelemetry/api';
import {recordAppReady} from './appReady';
import {isHidden} from './session';
import {recentStart, type AppStart} from './shared';

let wasHidden = isHidden();
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => (wasHidden ||= isHidden()));

export const getAppStart = (): AppStart | undefined =>
  wasHidden ? undefined : recentStart({startTime: performance.timeOrigin, context: ROOT_CONTEXT});

export const markAppReady = (): void => recordAppReady(getAppStart());
