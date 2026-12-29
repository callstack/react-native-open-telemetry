import {scenario} from '../harness/scenario';

export const crashInNewSession = (name: string, kind: string) =>
  scenario(
    name,
    async ({native, backgrounded}) => {
      await backgrounded!();
      native!.crash(kind);
      await new Promise(() => {});
    },
    {runners: ['e2e'], targets: ['android'], ownTest: true},
  );

export default crashInNewSession('crash-android-next-launch', 'crash');
