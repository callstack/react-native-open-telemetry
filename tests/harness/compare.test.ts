import fs from 'fs';
import os from 'os';
import path from 'path';
import {assertExpected} from './compare';

const otlp = (span: any = {}) => ({
  resourceSpans: [
    {
      resource: {attributes: []},
      scopeSpans: [
        {
          scope: {name: 's'},
          spans: [{traceId: '0a01', spanId: '0a02', name: 'child', kind: 1, ...span}],
        },
      ],
    },
  ],
});

let dir: string;
let file: string;
const old = {...process.env};
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-'));
  file = path.join(dir, 'expected/sc.otlp.json');
  fs.mkdirSync(path.dirname(file));
  process.env = {...old, VERIFY_DIR: dir, VERIFY_UPDATE: ''};
});
afterEach(() => {
  process.env = old;
  fs.rmSync(dir, {recursive: true, force: true});
});
const written = () => JSON.parse(fs.readFileSync(file, 'utf8'));

test('update mode writes the file', () => {
  process.env.VERIFY_UPDATE = '1';
  assertExpected('sc', 'js', otlp());
  expect(written()).toEqual(otlp());
});

test('draft writes a missing file but still fails, and never overwrites', () => {
  expect(() => assertExpected('sc', 'js', otlp(), {draft: true})).toThrow('review it');
  expect(() => assertExpected('sc', 'js', otlp({status: {code: 1}}), {draft: true})).toThrow('strictly deep-equal');
  expect(written()).toEqual(otlp());
});

test('iOS never writes the shared file', () => {
  process.env.VERIFY_UPDATE = '1';
  expect(() => assertExpected('sc', 'ios', otlp())).toThrow('ENOENT');
  expect(() => assertExpected('sc', 'ios', otlp(), {draft: true})).toThrow('ENOENT');
});

describe('iOS known gaps', () => {
  const full = otlp({
    startTimeUnixNano: '1767225600000100000',
    flags: 257,
    traceState: 'k=v',
    links: [{traceId: '0f01', spanId: '0f02', flags: 257, traceState: 'k=v'}],
    events: [{name: 'e', timeUnixNano: '1767225600000010000'}],
  });
  (full.resourceSpans[0]!.scopeSpans[0] as any).schemaUrl = 'https://opentelemetry.io/schemas/1.40.0';
  const ios = otlp({
    startTimeUnixNano: '1767225600000099840',
    links: [{traceId: '0f01', spanId: '0f02'}],
    events: [{name: 'e', timeUnixNano: '1767225600000010160'}],
  });

  beforeEach(() => fs.writeFileSync(file, JSON.stringify(full)));

  test('times within 256 ns and the five unwritten fields pass on iOS only', () => {
    assertExpected('sc', 'ios', ios);
    expect(() => assertExpected('sc', 'android', ios)).toThrow('strictly deep-equal');
  });

  test.each([{startTimeUnixNano: '1767225600000099743'}, {name: 'other'}])('%j still fails on iOS', wrong => {
    const span = ios.resourceSpans[0]!.scopeSpans[0]!.spans[0]!;
    expect(() => assertExpected('sc', 'ios', otlp({...span, ...wrong}))).toThrow('strictly deep-equal');
  });

  test('iOS log records may carry the severityText it derives from the number', () => {
    const resource = {attributes: [] as any[]};
    const withText = (severityText?: string) => ({resourceLogs: [{resource, scopeLogs: [{scope: {name: 's'}, logRecords: [
      {severityNumber: 9, ...(severityText ? {severityText} : {}), body: {stringValue: 'saved'}},
    ]}]}]});
    fs.writeFileSync(file, JSON.stringify(withText()));
    assertExpected('sc', 'ios', withText('INFO') as any);
    expect(() => assertExpected('sc', 'android', withText('INFO') as any)).toThrow('strictly deep-equal');
  });
});
