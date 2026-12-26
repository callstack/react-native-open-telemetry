/** @jest-environment jsdom */
import {context, trace} from '@opentelemetry/api';
import {hrTimeToMilliseconds} from '@opentelemetry/core';
import {InMemorySpanExporter, SimpleSpanProcessor, StackContextManager, TracerProvider} from '@opentelemetry/sdk-trace';
import {RenderInstrumentation} from './RenderInstrumentation';
import {noteMount, noteRender, renderState, resetRenderState, SILENT_WARNING_DELAY_MS} from './state';

beforeEach(resetRenderState);
afterEach(resetRenderState);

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

test('an update carries only the prop keys that changed, sorted', () => {
  const {exporter, instrumentation} = setup();
  renderState.instrumentation = instrumentation;
  const items: number[] = [];
  noteRender({id: 'OrderList', name: 'OrderList', phase: 'mount', actualDuration: 20, startTime: 1, child: {props: {count: 1, items}}});
  noteRender({id: 'OrderList', name: 'OrderList', phase: 'update', actualDuration: 20, startTime: 2, child: {props: {count: 2, items, label: 'x'}}});
  const [, update] = exporter.getFinishedSpans();
  expect(attr(update, 'app.component.phase')).toBe('update');
  expect(attr(update, 'app.component.changed_props')).toBe('count label');});

test('a first update with no previous props and a mount without children record no changed props', () => {
  const {exporter, instrumentation} = setup();
  renderState.instrumentation = instrumentation;
  noteRender({id: 'A', phase: 'update', actualDuration: 20, startTime: 1, child: {props: {count: 1}}});
  noteRender({id: 'B', phase: 'mount', actualDuration: 20, startTime: 2, child: null});
  const [first, second] = exporter.getFinishedSpans();
  expect('app.component.changed_props' in (first?.attributes ?? {})).toBe(false);
  expect('app.component.changed_props' in (second?.attributes ?? {})).toBe(false);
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
  renderState.instrumentation = instrumentation;
  noteRender({id: 'A', phase: 'mount', actualDuration: 20, startTime: 1, child: {props: {}}});
  expect(exporter.getFinishedSpans()).toHaveLength(0);
});

test('mounted profilers that never report warn once about the release setup', () => {
  jest.useFakeTimers();
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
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
  noteRender({id: 'A', phase: 'mount', actualDuration: 20, startTime: 1, child: null});
  jest.advanceTimersByTime(SILENT_WARNING_DELAY_MS);
  expect(warn).not.toHaveBeenCalled();

  resetRenderState();
  noteMount();
  jest.advanceTimersByTime(SILENT_WARNING_DELAY_MS);
  expect(warn).not.toHaveBeenCalled();

  warn.mockRestore();
  jest.useRealTimers();
});