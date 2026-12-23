import type {NavigationRef} from 'react-native-open-telemetry/navigation';
import type {ScenarioNavigation} from '../../verify/harness/scenario';
import {navigationInstrumentation} from './instrumentations';

const SETTLE_MS = 500;

export function scenarioNavigation(ref: NavigationRef, open: () => void, back: () => void): ScenarioNavigation {
  const settled = (navigate: () => void) =>
    new Promise<void>(resolve => {
      const stop = ref.addListener('state', () => {
        stop();
        setTimeout(resolve, SETTLE_MS);
      });
      setTimeout(navigate);
    });
  return {
    track: () => void navigationInstrumentation.registerNavigationContainer(ref),
    open: () => settled(open),
    back: () => settled(back),
  };
}
