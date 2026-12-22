import {anyTargetWith, expectScenario} from './harness';
import {KEEPS_TWO_TEST_TRACES} from '../scenarios/sampling-ratio';

const RUNS = [
  ['sampling-off by session', 'sampling-off', {'session-sample-ratio': '0'}],
  ['sampling-off by trace', 'sampling-off', {'trace-ratio': '0'}],
  ['sampling-ratio', 'sampling-ratio', {'trace-ratio': String(KEEPS_TWO_TEST_TRACES)}],
] as const;

for (const [title, name, options] of RUNS) {
  anyTargetWith(title, options, async ({launch, target, ...fixtures}) => {
    await expectScenario(name, target, fixtures, {launch});
  });
}
