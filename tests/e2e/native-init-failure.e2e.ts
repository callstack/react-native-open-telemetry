import {expect} from 'e2e';
import {clearDeviceLog, deviceLog, expectScenario, MOBILE, platformOf, test, withLaunchOptions} from './fixtures';

test('native-init-failure', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  const platform = platformOf(target) as 'android' | 'ios';
  const {deviceId} = device.unstable_raw;
  await withLaunchOptions({device}, target, {'export-url': 'not a url'}, async launch => {
    await expectScenario('native-init-failure', target, {app, screen, collector}, {
      launch: async () => {
        await clearDeviceLog(platform, deviceId);
        await launch();
      },
    });
    const lines = () => deviceLog(platform, deviceId, 'telemetry is off');
    await expect.poll(lines, {timeout: 10_000}).not.toHaveLength(0);
    await new Promise(r => setTimeout(r, 2_000));
    expect(lines()).toHaveLength(1);
  });
});
