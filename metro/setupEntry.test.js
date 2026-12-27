const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const METRO_DIR = path.dirname(require.resolve('metro/package.json'));
const METRO_BIN = path.join(METRO_DIR, 'src', 'cli.js');
const ASYNC_REQUIRE = require.resolve('metro-runtime/modules/asyncRequire', {paths: [METRO_DIR]});
const SETUP_MARKER = 'another context manager is already registered';

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'otel-setup-entry-')));

beforeAll(() => {
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.symlinkSync(ROOT, path.join(dir, 'node_modules', 'react-native-open-telemetry'), 'dir');
  fs.writeFileSync(path.join(dir, 'index.js'), "require('react-native-open-telemetry/setup');\n");
  fs.writeFileSync(
    path.join(dir, 'babel.config.js'),
    `module.exports = {presets: [[${JSON.stringify(require.resolve('@react-native/babel-preset'))}, {}]]};\n`,
  );
});

afterAll(() => {
  fs.rmSync(dir, {recursive: true, force: true});
});

function bundle(name, setupPath) {
  const options = setupPath === undefined ? '' : `, {setupPath: ${JSON.stringify(setupPath)}}`;
  fs.writeFileSync(
    path.join(dir, 'metro.config.js'),
    `const {withOtel} = require(${JSON.stringify(path.join(ROOT, 'metro'))});
module.exports = withOtel({
  projectRoot: __dirname,
  watchFolders: [${JSON.stringify(ROOT)}],
  transformer: {asyncRequireModulePath: ${JSON.stringify(ASYNC_REQUIRE)}},
  serializer: {getModulesRunBeforeMainModule: () => []},
}${options});\n`,
  );
  const out = path.join(dir, `${name}.js`);
  execFileSync(
    process.execPath,
    [METRO_BIN, 'build', 'index.js', '--out', out, '--platform', 'android', '--config', 'metro.config.js'],
    {cwd: dir, encoding: 'utf8', timeout: 120_000},
  );
  return fs.readFileSync(out, 'utf8');
}

function runBeforeMain(text) {
  const lines = text.trimEnd().split('\n');
  const runs = [];
  while (lines.length && /^__r\(\d+\);$/.test(lines[lines.length - 1])) {
    runs.unshift(Number(/__r\((\d+)\);/.exec(lines.pop())[1]));
  }
  return runs;
}

function setupModuleId(text) {
  const markerAt = text.indexOf(SETUP_MARKER);
  const starts = [...text.matchAll(/__d\(/g)].map(match => match.index);
  const start = starts.filter(index => index < markerAt).pop();
  const end = starts.find(index => index > markerAt) ?? text.length;
  return Number(/\),(\d+)(?:,\[[^\]]*\])?\);\s*$/.exec(text.slice(start, end))[1]);
}

test('the helper entry is the module Metro puts in the graph: one setup instance, run before the app entry', () => {
  const text = bundle('default');
  expect(text.split(SETUP_MARKER).length - 1).toBe(1);
  expect(runBeforeMain(text)).toEqual([setupModuleId(text), 0]);
}, 180_000);

test('a setup path that is not in the graph is dropped without a word, which the test above guards against', () => {
  const text = bundle('override', path.join(dir, 'not-in-the-graph.js'));
  expect(text.split(SETUP_MARKER).length - 1).toBe(1);
  expect(runBeforeMain(text)).toEqual([0]);
}, 180_000);