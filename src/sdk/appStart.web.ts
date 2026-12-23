import {ROOT_CONTEXT} from '@opentelemetry/api';
import {isHidden} from './session';
import {recentStart, type AppStart} from './shared';

const openedHidden = isHidden();

export const getAppStart = (): AppStart | undefined =>
  openedHidden || isHidden() ? undefined : recentStart({startTime: performance.timeOrigin, context: ROOT_CONTEXT});
