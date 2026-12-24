import {spawnSync} from 'node:child_process';
import type {Stage} from '../run';

export const INFRASTRUCTURE_FAILURE = 3;
const ONE_RUN_PER_MACHINE = process.platform === 'darwin' ? ['lockf', '-k', '/tmp/rn-otel-e2e.lock'] : [];

const stage: Stage = {
  name: 'e2e',
  order: 90,
  e2e: true,
  run() {
    const grep = process.argv.filter(arg => arg.startsWith('--grep='));
    const update = process.env.VERIFY_UPDATE;
    delete process.env.VERIFY_UPDATE;
    try {
      const cmd = [...ONE_RUN_PER_MACHINE, 'bun', 'verify/e2e/run.ts', ...grep];
      const p = spawnSync(cmd[0]!, cmd.slice(1), {stdio: 'inherit'});
      if (p.status === INFRASTRUCTURE_FAILURE) throw new Error('infrastructure failure (engine or device), not a scenario mismatch');
      if (p.status !== 0) throw new Error(`${cmd.join(' ')} exited ${p.status ?? p.signal}`);
    } finally {
      if (update !== undefined) process.env.VERIFY_UPDATE = update;
    }
  },
};

export default stage;
