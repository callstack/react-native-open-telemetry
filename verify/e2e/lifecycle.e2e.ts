import {away, expectScenario, goAwayAndBack, MOBILE, test, until} from './harness';

test('lifecycle-background-foreground', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await expectScenario('lifecycle-background-foreground', target, {app, screen, collector}, {
    afterTap: () =>
      goAwayAndBack(device, screen, target, async () => {
        await away();
        if (!(await until(() => collector.includes('"background"'), 15_000))) throw new Error('the background event was not sent within 15 s');
      }),
  });
});

for (const name of ['app-start-cold', 'app-start-cold-ios'])
  test(name, {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
    await expectScenario(name, target, {app, screen, collector}, {afterTap: () => goAwayAndBack(device, screen, target)});
  });
