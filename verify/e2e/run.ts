import {spawn} from 'node:child_process';
import {startCollector} from '../harness/collector';
import {INFRASTRUCTURE_FAILURE} from '../stages/e2e';
import config from './e2e.config';

await startCollector().catch(e => {
  console.error(e);
  process.exit(INFRASTRUCTURE_FAILURE);
});

const targets = process.env.E2E_TARGET?.split(',') ?? config.targets.map(t => t.name);
const platforms = Object.entries(Object.groupBy(targets, target => target.split('-')[0]!));

const exitCodes = platforms.map(([platform, names = []]) => {
  const args = ['e2e', 'run', '--config', 'verify/e2e/e2e.config.ts', '--target', names.join(), '--output', `.e2e/${platform}`];
  const runner = spawn('bunx', [...args, ...process.argv.slice(2)], {stdio: platforms.length > 1 ? ['ignore', 'pipe', 'pipe'] : 'inherit'});
  runner.stdout?.pipe(process.stdout);
  runner.stderr?.pipe(process.stderr);
  return new Promise<number>(done => runner.on('close', code => done(code ?? 1)));
});
process.exit(Math.max(...(await Promise.all(exitCodes))));
