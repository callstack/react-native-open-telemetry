import {allScenarios} from '../scenarios';
import {expectScenario, test} from './fixtures';

for (const s of allScenarios().filter(s => s.runners.includes('e2e') && !s.pending && !s.ownTest)) {
  test(s.name, async ({app, screen, collector, target}) => {
    await expectScenario(s.name, target, {app, screen, collector});
  });
}
