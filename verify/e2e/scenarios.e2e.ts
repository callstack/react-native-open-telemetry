import {allScenarios} from '../scenarios';
import {expectScenario, test} from './harness';

const OWN_FILE = new Set([
  'collector-down',
  'native-init-failure',
  'flush-after-reload',
  'background-flush',
  'fast-refresh-idempotent',
  'export-headers',
  'metrics-off',
  'global-attributes-after-reload',
  'session-rotation',
  'lifecycle-background-foreground',
  'app-start-cold',
  'app-start-cold-ios',
  'app-start-cold-js-init',
  'sampling-off',
  'sampling-ratio',
  'network-propagation-target',
  'network-native-propagation-target',
  'js-error-uncaught',
  'js-error-render',
  'press-throws',
  'disk-offline-relaunch',
  'disk-rejected-batch',
  'disk-buffering-off',
  'disk-size-limit',
  'crash-android-next-launch',
  'crash-android-unreportable',
  'crash-android-after-js-error',
  'crash-ios-next-launch',
  'crash-ios-mach',
  'crash-ios-signal',
  'crash-ios-at-launch',
]);

for (const s of allScenarios().filter(s => s.runners.includes('e2e') && !s.pending && !OWN_FILE.has(s.name))) {
  test(s.name, async ({app, screen, collector, target}) => {
    await expectScenario(s.name, target, {app, screen, collector});
  });
}
