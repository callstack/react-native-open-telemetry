import {execFileSync} from 'node:child_process';

test('the npm package has everything an app needs and no tests', () => {
  const [{files}] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {encoding: 'utf8'}));
  const packed = files.map((f: {path: string}) => f.path).join('\n');
  for (const required of ['package.json', 'lib/module/index.js', 'lib/module/sdk/browser-instrumentation.LICENSE', 'src/', 'nitrogen/', 'metro/', 'android/', 'ios/', 'ReactNativeOpenTelemetry.podspec', 'ReactNativeOpenTelemetryCore.podspec', 'app.plugin.js', 'react-native.config.js'])
    expect(`\n${packed}`).toContain(`\n${required}`);
  expect(packed).not.toContain('.test.');
});
