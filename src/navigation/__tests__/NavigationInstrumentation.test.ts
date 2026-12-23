import {context, trace} from '@opentelemetry/api';
import {InMemorySpanExporter, SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import {contextManager} from '../../setup';
import {globalAttributesProcessor, setGlobalAttributes} from '../../sdk/globalAttributes';
import {NavigationInstrumentation} from '../NavigationInstrumentation';

const EPOCH = 1_767_225_600_000;
let clock: number;
let marks: {startTime: number}[];
let exporter: InMemorySpanExporter;

beforeEach(() => {
  clock = 0;
  marks = [];
  jest.spyOn(Date, 'now').mockImplementation(() => EPOCH + clock);
  jest.spyOn(performance, 'now').mockImplementation(() => clock);
  jest.spyOn(performance, 'getEntriesByName').mockImplementation(() => marks as PerformanceEntry[]);
  exporter = new InMemorySpanExporter();
  trace.disable();
  trace.setGlobalTracerProvider(
    new TracerProvider({spanProcessors: [globalAttributesProcessor, new SimpleSpanProcessor({exporter})]}),
  );
  setGlobalAttributes({'app.screen.name': null});
});
afterEach(() => jest.restoreAllMocks());

function follow(ref: ReturnType<typeof fakeRef>) {
  const instrumentation = new NavigationInstrumentation();
  instrumentation.enable();
  return instrumentation.registerNavigationContainer(ref);
}

const route = (key: string, name = key) => ({routes: [{key, name}]});

function fakeRef(state: unknown, ready = true) {
  const listeners: Record<string, Set<(e: any) => void>> = {};
  const emit = (type: string, e?: unknown) => listeners[type]?.forEach(l => l(e));
  return {
    isReady: () => ready,
    getRootState: () => state,
    addListener(type: string, l: (e: any) => void) {
      (listeners[type] ??= new Set()).add(l);
      return () => void listeners[type]!.delete(l);
    },
    dispatch(next: unknown, noop = false) {
      emit('__unsafe_action__', {data: {noop}});
      if (!noop) state = next;
    },
    commit(next = state) {
      state = next;
      emit('state');
    },
  };
}

const currentScreen = () => {
  const span = trace.getTracer('t').startSpan('probe') as any;
  return span.attributes['app.screen.name'];
};
const navigations = () =>
  exporter.getFinishedSpans().map(s => ({
    name: s.name,
    parent: s.parentSpanContext?.spanId,
    ms: s.duration[0] * 1e3 + s.duration[1] / 1e6,
    attributes: s.attributes,
  }));
const navigation = (from: string, to: string, ms: number) => ({
  name: 'navigation',
  parent: undefined,
  ms,
  attributes: {'app.screen.name': to, 'com.callstack.navigation.previous_screen': from},
});

test('the first screen sets the screen name without a navigation span', () => {
  follow(fakeRef(route('Home')));
  expect(currentScreen()).toBe('Home');
  expect(navigations()).toEqual([]);
});

test('a container that becomes ready later reports its first screen once it has one', () => {
  const ref = fakeRef(undefined, false);
  follow(ref);
  ref.commit();
  expect(currentScreen()).toBeUndefined();
  ref.commit(route('Home'));
  expect(currentScreen()).toBe('Home');
  expect(navigations()).toEqual([]);
});

test('React Navigation: one span from the action to the committed screen, under the active span', () => {
  const ref = fakeRef(route('Home'));
  follow(ref);
  const tap = trace.getTracer('t').startSpan('tap');
  contextManager.with(trace.setSpan(context.active(), tap), () => {
    ref.dispatch(route('Details'));
    clock = 40;
    ref.commit();
  });
  expect(navigations()).toEqual([{...navigation('Home', 'Details', 40), parent: tap.spanContext().spanId}]);
});

test('React Navigation: the new screen name is set before the screen renders', async () => {
  const ref = fakeRef(route('Home'));
  follow(ref);
  ref.dispatch(route('Details'));
  await Promise.resolve();
  expect(currentScreen()).toBe('Details');
});

test('Expo Router: the span starts at the action-enqueued mark', () => {
  const ref = fakeRef(route('index'));
  follow(ref);
  clock = 100;
  marks.push({startTime: 100});
  clock = 125;
  ref.commit(route('details'));
  expect(navigations()).toEqual([navigation('index', 'details', 25)]);
});

test('without a start signal, or with one already used, the span has no duration', () => {
  const ref = fakeRef(route('index'));
  follow(ref);
  clock = 10;
  ref.commit(route('a'));
  marks.push({startTime: 10});
  ref.commit(route('b'));
  clock = 500;
  ref.commit(route('c'));
  expect(navigations().map(n => n.ms)).toEqual([0, 0, 0]);
});

test('params changes and no-op actions are not navigations and do not stretch the next one', () => {
  const ref = fakeRef(route('Home'));
  follow(ref);
  ref.dispatch(route('Home'));
  ref.commit();
  clock = 50;
  ref.dispatch(undefined, true);
  clock = 100;
  ref.dispatch(route('Details'));
  clock = 107;
  ref.commit();
  expect(navigations()).toEqual([navigation('Home', 'Details', 7)]);
});

test('the same screen opened twice is two navigations', () => {
  const ref = fakeRef(route('Home'));
  follow(ref);
  ref.commit(route('d1', 'Details'));
  ref.commit(route('d2', 'Details'));
  expect(navigations().map(n => n.attributes['app.screen.name'])).toEqual(['Details', 'Details']);
});

test('the screen name is the focused path of route names, without the Expo Router root', () => {
  follow(
    fakeRef({
      index: 0,
      routes: [
        {
          key: 'r',
          name: '__root',
          state: {index: 1, routes: [{key: 'a', name: 'index'}, {key: 'b', name: 'users', state: route('c', '[id]')}]},
        },
      ],
    }),
  );
  expect(currentScreen()).toBe('users/[id]');
});

test('stops when unsubscribed', () => {
  const ref = fakeRef(route('Home'));
  follow(ref)();
  ref.commit(route('Details'));
  expect(navigations()).toEqual([]);
  expect(currentScreen()).toBe('Home');
});

test('a container registered while disabled is followed from enable() to disable()', () => {
  const ref = fakeRef(route('Home'));
  const instrumentation = new NavigationInstrumentation();
  instrumentation.registerNavigationContainer(ref);
  expect(currentScreen()).toBeUndefined();
  instrumentation.enable();
  ref.commit(route('Details'));
  instrumentation.disable();
  ref.commit(route('Settings'));
  expect(navigations()).toEqual([navigation('Home', 'Details', 0)]);
});
