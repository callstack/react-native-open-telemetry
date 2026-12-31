/** @jest-environment jsdom */
import {context, trace} from '@opentelemetry/api';
import {hrTimeToMilliseconds} from '@opentelemetry/core';
import {InMemorySpanExporter, SimpleSpanProcessor, StackContextManager, TracerProvider} from '@opentelemetry/sdk-trace';
import {act, createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {RenderInstrumentation} from './RenderInstrumentation';
import {RenderProfiler} from './RenderProfiler';
import {noteMount, noteRender, renderState, SILENT_WARNING_DELAY_MS} from './state';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const resetRenderState = () => Object.assign(renderState, {instrumentation: undefined, isWatching: false, reported: false});
beforeEach(resetRenderState);

const attr = (span: {attributes: Record<string, unknown>} | undefined, key: string) => span?.attributes[key];

function setup(config?: ConstructorParameters<typeof RenderInstrumentation>[0]) {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]});
  const instrumentation = new RenderInstrumentation(config);
  instrumentation.enable({tracerProvider: provider});
  return {exporter, provider, instrumentation};
}

test('a mount report is one app.component.render span with the render clock', () => {
  const {exporter, instrumentation} = setup();
  instrumentation.report({name: 'OrderList', phase: 'mount', actualDuration: 20, startTime: 1000});
  const [span] = exporter.getFinishedSpans();
  expect(span!.name).toBe('app.component.render');
  expect(attr(span, 'app.component.name')).toBe('OrderList');
  expect(attr(span, 'app.component.phase')).toBe('mount');
  expect('app.component.changed_props' in (span?.attributes ?? {})).toBe(false);
  expect(hrTimeToMilliseconds(span!.endTime) - hrTimeToMilliseconds(span!.startTime)).toBeCloseTo(20);
});

test('an update carries the prop keys that changed in that component, also next to one with the same name', () => {
  const {exporter} = setup({minDurationMs: 0});
  const root = createRoot(document.createElement('div'));
  const Item = (_: {id: number; count: number; label: string}) => null;
  const row = (id: number, count: number, label: string) =>
    createElement(RenderProfiler, {key: id, name: 'Row'}, createElement(Item, {id, count, label}));
  act(() => root.render([row(1, 1, 'a'), row(2, 1, 'a')]));
  act(() => root.render([row(1, 2, 'b'), row(2, 1, 'a')]));
  const changed = exporter.getFinishedSpans().map(span => [attr(span, 'app.component.phase'), attr(span, 'app.component.changed_props')]);
  expect(changed).toEqual([['mount', undefined], ['mount', undefined], ['update', 'count label'], ['update', undefined]]);
});

test('the default drops renders under one frame, minDurationMs 0 records every render', () => {
  const fast = setup();
  fast.instrumentation.report({phase: 'update', actualDuration: 5, startTime: 1});
  expect(fast.exporter.getFinishedSpans()).toHaveLength(0);
  fast.instrumentation.report({phase: 'update', actualDuration: 16, startTime: 2});
  expect(fast.exporter.getFinishedSpans()).toHaveLength(1);

  const all = setup({minDurationMs: 0});
  all.instrumentation.report({phase: 'update', actualDuration: 0.1, startTime: 1});
  expect(all.exporter.getFinishedSpans()).toHaveLength(1);
});

test('requireParent drops parentless renders and keeps them under an active span', () => {
  context.setGlobalContextManager(new StackContextManager());
  const {exporter, provider, instrumentation} = setup({requireParent: true});
  instrumentation.report({phase: 'update', actualDuration: 20, startTime: 1});
  expect(exporter.getFinishedSpans()).toHaveLength(0);
  const parent = provider.getTracer('test').startSpan('parent');
  context.with(trace.setSpan(context.active(), parent), () => {
    instrumentation.report({phase: 'update', actualDuration: 20, startTime: 2});
  });
  parent.end();
  const renders = exporter.getFinishedSpans().filter(s => s.name === 'app.component.render');
  expect(renders).toHaveLength(1);
  expect(renders[0]!.parentSpanContext?.spanId).toBe(parent.spanContext().spanId);
});

test('a render without a name records no app.component.name', () => {
  const {exporter, instrumentation} = setup();
  instrumentation.report({phase: 'mount', actualDuration: 20, startTime: 1});
  const [span] = exporter.getFinishedSpans();
  expect('app.component.name' in (span?.attributes ?? {})).toBe(false);
});

test('a disabled instrumentation records nothing', () => {
  const {exporter, instrumentation} = setup();
  instrumentation.disable();
  noteRender({phase: 'mount', actualDuration: 20, startTime: 1});
  expect(exporter.getFinishedSpans()).toHaveLength(0);
});

test('mounted profilers that never report warn once about the release setup', () => {
  jest.useFakeTimers();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  noteMount();
  setup();
  noteMount();
  jest.advanceTimersByTime(SILENT_WARNING_DELAY_MS);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]![0]).toContain('@callstack/inspector');
  noteMount();
  jest.advanceTimersByTime(SILENT_WARNING_DELAY_MS);
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
  jest.useRealTimers();
});

test('a reported render, no mount or no instrumentation never warns', () => {
  jest.useFakeTimers();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});

  setup();
  noteMount();
  noteRender({phase: 'mount', actualDuration: 20, startTime: 1});
  jest.advanceTimersByTime(SILENT_WARNING_DELAY_MS);
  expect(warn).not.toHaveBeenCalled();

  resetRenderState();
  noteMount();
  jest.advanceTimersByTime(SILENT_WARNING_DELAY_MS);
  expect(warn).not.toHaveBeenCalled();

  warn.mockRestore();
  jest.useRealTimers();
});