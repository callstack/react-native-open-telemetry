/** @jest-environment jsdom */
import {hrTimeToMilliseconds} from '@opentelemetry/core';
import {InMemorySpanExporter, SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import TextInput from 'react-native/Libraries/Components/TextInput/TextInput';
import Pressability from 'react-native/Libraries/Pressability/Pressability';
import '../setup';
import {UserActionInstrumentation, type UserActionInstrumentationConfig} from './UserActionInstrumentation';

jest.mock('react-native/Libraries/Components/TextInput/TextInputState', () => ({
  __esModule: true,
  default: {isTextInput: () => false},
}));
jest.mock('react-native/Libraries/Components/TextInput/TextInput', () => ({
  __esModule: true,
  default: {render: (props: any) => props},
}));
jest.mock('react-native/Libraries/Pressability/Pressability', () => ({
  __esModule: true,
  default: class {
    configure(config: object) {
      Object.assign(this, config);
    }
  },
}));

test.each([
  [{}, 500],
  [{delayPressIn: 100}, 500],
  [{delayLongPress: 300}, 300],
  [{delayLongPress: 300, delayPressIn: 100}, 400],
])('a long press with %j starts %i ms after the touch', (delays, holdMs) => {
  jest.useFakeTimers().advanceTimersByTime(1000);
  const exporter = new InMemorySpanExporter();
  const instrumentation = new UserActionInstrumentation();
  instrumentation.enable({tracerProvider: new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]})});
  const pressability = new (Pressability as any)();
  pressability.configure({onPress: () => {}, onLongPress: () => {}, ...delays});
  const event = {nativeEvent: {timestamp: 1}};
  pressability.onPress(event);
  pressability.onLongPress(event);
  instrumentation.disable();
  const [click, longPress] = exporter.getFinishedSpans();
  expect(hrTimeToMilliseconds(longPress!.startTime) - hrTimeToMilliseconds(click!.startTime)).toBeCloseTo(holdMs);
});

const instrumentations: {disable(): void}[] = [];
afterEach(() => {
  while (instrumentations.length) instrumentations.pop()!.disable();
});

function setUpSubmit(config?: UserActionInstrumentationConfig) {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]});
  const instrumentation = new UserActionInstrumentation(config);
  instrumentations.push(instrumentation);
  instrumentation.enable({tracerProvider: provider});
  return {exporter, tracer: provider.getTracer('test'), instrumentation};
}

test('a submit is one root span, the work its handler starts is nested under it, and the typed text is nowhere', () => {
  const {exporter, tracer} = setUpSubmit();
  const event = {nativeEvent: {text: 'hunter2 secret'}};
  let seen: unknown;
  const props = (TextInput as any).render(
    {
      testID: 'login',
      accessibilityLabel: 'Sign in',
      value: 'hunter2 secret',
      children: 'hunter2 secret',
      onSubmitEditing: () => {
        seen = event;
        tracer.startSpan('in_handler').end();
        return 'submitted';
      },
    },
    null,
  );
  expect(props.onSubmitEditing(event)).toBe('submitted');
  const submit = exporter.getFinishedSpans().find(s => s.name === 'app.widget.submit')!;
  const inHandler = exporter.getFinishedSpans().find(s => s.name === 'in_handler')!;
  expect(seen).toBe(event);
  expect(submit.parentSpanContext).toBeUndefined();
  expect(inHandler.parentSpanContext?.spanId).toBe(submit.spanContext().spanId);
  expect(submit.spanContext().traceId).toBe(inHandler.spanContext().traceId);
  expect(submit.attributes).toEqual({'app.widget.id': 'login', 'app.widget.name': 'Sign in'});
  expect(JSON.stringify(exporter.getFinishedSpans().map(s => s.attributes))).not.toContain('hunter2');
});

test('captureWidgetText does not reach a submit span, and captureWidgetName: false turns its name off', () => {
  const nameOf = (config: UserActionInstrumentationConfig) => {
    const {exporter} = setUpSubmit(config);
    (TextInput as any).render({testID: 'login', accessibilityLabel: 'Sign in', children: 'hunter2 secret', onSubmitEditing: () => {}}).onSubmitEditing({});
    return exporter.getFinishedSpans()[0]!.attributes;
  };
  expect(nameOf({captureWidgetText: true})).toEqual({'app.widget.id': 'login', 'app.widget.name': 'Sign in'});
  expect(nameOf({captureWidgetName: false})).toEqual({'app.widget.id': 'login'});
});

test('a submit without an enabled instrumentation keeps the handler and the props untouched', () => {
  const {exporter, instrumentation} = setUpSubmit();
  instrumentation.disable();
  instrumentations.pop();
  const handler = jest.fn();
  const props = {testID: 'login', onSubmitEditing: handler};
  expect((TextInput as any).render(props, null)).toBe(props);
  expect(handler).not.toHaveBeenCalled();
  expect(exporter.getFinishedSpans()).toEqual([]);
});

test('a disabled instrumentation lets a rendered submit through, and a throwing handler fails its span', () => {
  const {exporter, instrumentation} = setUpSubmit();
  const props = (TextInput as any).render({testID: 'login', onSubmitEditing: () => {}}, null);
  instrumentation.disable();
  instrumentations.pop();
  expect(() => props.onSubmitEditing({})).not.toThrow();
  expect(exporter.getFinishedSpans()).toEqual([]);

  const {exporter: throwsExporter} = setUpSubmit();
  const broken = (TextInput as any).render(
    {
      onSubmitEditing: () => {
        throw new Error('bad submit');
      },
    },
    null,
  );
  expect(() => broken.onSubmitEditing({})).toThrow('bad submit');
  const span = throwsExporter.getFinishedSpans()[0]!;
  expect(span.status.code).toBe(2);
  expect(span.status.message).toBe('bad submit');
});
