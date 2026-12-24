import {scenario} from '../harness/scenario';

export default scenario(
  'crash-android-after-js-error',
  async ({native}) => {
    (globalThis as any).appHandlesErrors = true;
    (globalThis as any).ErrorUtils.reportFatalError(new Error('handled by the app'));
    native!.crash('crash');
    await new Promise(() => {});
  },
  {runners: ['e2e'], targets: ['android'], ownTest: true},
);
