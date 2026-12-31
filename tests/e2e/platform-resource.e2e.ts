import {expectScenario, MOBILE, platformOf, test, withLaunchOptions} from './fixtures';

const attribute = (key: string, stringValue: string) => JSON.stringify({key, value: {stringValue}});
const SDK = [attribute('telemetry.sdk.name', 'opentelemetry'), attribute('telemetry.distro.name', 'react-native-open-telemetry'), '"telemetry.sdk.version"', '"telemetry.distro.version"'];
const DEVICE = ['"os.version"', '"device.model.identifier"', attribute('service.version', '1.0')];

const IDENTITY = {
  android: [
    ...SDK, ...DEVICE, attribute('telemetry.sdk.language', 'java'), attribute('os.type', 'linux'), attribute('os.name', 'Android'),
    '"android.os.api_level"', '"device.manufacturer"',
  ],
  ios: [
    ...SDK, ...DEVICE, attribute('telemetry.sdk.language', 'swift'), attribute('os.type', 'darwin'), attribute('os.name', 'iOS'),
    attribute('device.manufacturer', 'Apple'),
  ],
  web: [
    ...SDK, attribute('telemetry.sdk.language', 'webjs'), '"user_agent.original"', '"browser.language"', '"browser.platform"', '"browser.brands"', '"browser.mobile"',
  ],
};

test('platform-resource', async ({app, screen, collector, target}) => {
  await expectScenario('nest-after-await', target, {app, screen, collector}, {
    afterDone: async () => {
      for (const text of IDENTITY[platformOf(target)])
        if (!(await collector.includes(text))) throw new Error(`missing from the resource: ${text}`);
    },
  });
});

test('detected-app', {platforms: MOBILE}, async ({app, screen, collector, device, target}) => {
  await withLaunchOptions({device}, target, {'service-name': '', 'service-version': ''}, launch => expectScenario('detected-app', target, {app, screen, collector}, {launch}));
});
