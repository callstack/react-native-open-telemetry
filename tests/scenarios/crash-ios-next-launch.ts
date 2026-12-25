import {scenario, type Target} from '../harness/scenario';

export const crashScenario = (name: string, kind: string, target: Target = 'ios') =>
  scenario(
    name,
    async ({native}) => {
      if (!native) throw new Error(`${name} needs ctx.native (TestNative)`);
      native.crash(kind);
      await new Promise(() => {});
    },
    {runners: ['e2e'], targets: [target], ownTest: true},
  );

export default crashScenario('crash-ios-next-launch', 'exception');
