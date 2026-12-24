import {anyTarget, expectScenario, platformOf} from './harness';

const attribute = (key: string, stringValue: string) => JSON.stringify({key, value: {stringValue}});
const SDK = [attribute('telemetry.sdk.name', 'opentelemetry'), attribute('telemetry.distro.name', 'react-native-open-telemetry'), '"telemetry.sdk.version"', '"telemetry.distro.version"'];
const DEVICE = ['"os.version"', '"device.model.identifier"'];

const IDENTITY = {
  android: [
    ...SDK, ...DEVICE, attribute('telemetry.sdk.language', 'java'), attribute('os.type', 'linux'), attribute('os.name', 'Android'),
    '"android.os.api_level"', '"device.manufacturer"',
  ],
  ios: [
    ...SDK, ...DEVICE, attribute('telemetry.sdk.language', 'swift'), attribute('os.type', 'darwin'), attribute('os.name', 'iOS'),
    attribute('device.manufacturer', 'Apple'),
  ],
  web: [...SDK, attribute('telemetry.sdk.language', 'webjs')],
};

anyTarget('platform-resource', async ({app, screen, collector, target}) => {
  await expectScenario('nest-after-await', target, {app, screen, collector}, {
    afterDone: async () => {
      const missing = IDENTITY[platformOf(target)].filter(text => !collector.includes(text));
      if (missing.length) throw new Error(`missing from the resource: ${missing.join(', ')}`);
    },
  });
});
