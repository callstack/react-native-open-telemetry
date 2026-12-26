/** @jest-environment jsdom */
import {hrTimeToMilliseconds} from '@opentelemetry/core';
import {InMemorySpanExporter, SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import PressResponder from 'react-native-web/dist/modules/usePressEvents/PressResponder';
import TextInput from 'react-native-web/dist/exports/TextInput';
import '../setup';
import {UserActionInstrumentation, type UserActionInstrumentationConfig} from './UserActionInstrumentation.web';

jest.mock(
  'react-native-web/dist/modules/usePressEvents/PressResponder',
  () => ({
    __esModule: true,
    default: class {
      configure(config: object) {
        Object.assign(this, config);
      }
    },
  }),
  {virtual: true},
);
jest.mock(
  'react-native-web/dist/exports/TextInput',
  () => ({
    __esModule: true,
    default: {render: (props: any) => props},
  }),
  {virtual: true},
);

let instrumentation: UserActionInstrumentation;
afterEach(() => {
  instrumentation.disable();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function setUp(handlers: object, config?: UserActionInstrumentationConfig) {
  const exporter = new InMemorySpanExporter();
  instrumentation = new UserActionInstrumentation(config);
  instrumentation.enable({tracerProvider: new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]})});
  const target = document.createElement('div');
  target.setAttribute('data-testid', 'save');
  const responder = new (PressResponder as any)();
  responder.configure(handlers);
  return {exporter, target, responder};
}

test('a key press, whose currentTarget is the document, is one span labelled by the focused element until disabled', () => {
  const {exporter, target, responder} = setUp({onPress: () => {}});
  responder.onPress({currentTarget: document, target, timeStamp: 1});
  instrumentation.disable();
  responder.onPress({currentTarget: document, target, timeStamp: 2});
  expect(exporter.getFinishedSpans().map(s => s.attributes)).toEqual([{'app.widget.id': 'save'}]);
});

test('a long press starts when its hold completes', () => {
  jest.useFakeTimers().advanceTimersByTime(1000);
  const {exporter, target, responder} = setUp({onPress: () => {}, onLongPress: () => {}, delayLongPress: 300});
  responder.onPress({currentTarget: target, timeStamp: 1});
  responder.onLongPress({currentTarget: target, timeStamp: 1});
  const [click, longPress] = exporter.getFinishedSpans();
  expect(longPress!.name).toBe('app.widget.longpress');
  expect(hrTimeToMilliseconds(longPress!.startTime) - hrTimeToMilliseconds(click!.startTime)).toBeCloseTo(350);
});

test('the name is the accessibility label; visible text needs captureWidgetText, and captureWidgetName: false turns both off', () => {
  const nameOf = (label: string | null, config?: UserActionInstrumentationConfig) => {
    const {exporter, target, responder} = setUp({onPress: () => {}}, config);
    target.textContent = 'Buy';
    if (label) target.setAttribute('aria-label', label);
    responder.onPress({currentTarget: target, timeStamp: 1});
    instrumentation.disable();
    return exporter.getFinishedSpans()[0]!.attributes['app.widget.name'];
  };
  expect([nameOf(null), nameOf('Buy now')]).toEqual([undefined, 'Buy now']);
  expect([nameOf(null, {captureWidgetText: true}), nameOf('Buy now', {captureWidgetText: true})]).toEqual(['Buy', 'Buy now']);
  expect(nameOf('Buy now', {captureWidgetName: false, captureWidgetText: true})).toBeUndefined();
});

test.each(['onStart', 'onEnd'])('the handler runs once and returns when a span processor throws in %s', hook => {
  const onPress = jest.fn(() => 'pressed');
  const {exporter, target, responder} = setUp({onPress});
  jest.spyOn(SimpleSpanProcessor.prototype, hook as 'onEnd').mockImplementation(() => {
    throw new Error('broken processor');
  });
  expect(responder.onPress({currentTarget: target, timeStamp: 1})).toBe('pressed');
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(exporter.getFinishedSpans()).toEqual([]);
});

test('a submit is one root span, the work its handler starts is nested under it, and the typed text is nowhere', () => {
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]});
  instrumentation = new UserActionInstrumentation();
  instrumentation.enable({tracerProvider: provider});
  const event = {nativeEvent: {text: 'hunter2 secret'}};
  let seen: unknown;
  const props = (TextInput as any).render(
    {
      testID: 'search',
      accessibilityLabel: 'Search',
      value: 'hunter2 secret',
      children: 'hunter2 secret',
      onSubmitEditing: () => {
        seen = event;
        provider.getTracer('test').startSpan('in_handler').end();
        return 'submitted';
      },
    },
    null,
  );
  expect(props.onSubmitEditing(event)).toBe('submitted');
  instrumentation.disable();
  const submit = exporter.getFinishedSpans().find(s => s.name === 'app.widget.submit')!;
  const inHandler = exporter.getFinishedSpans().find(s => s.name === 'in_handler')!;
  expect(seen).toBe(event);
  expect(submit.parentSpanContext).toBeUndefined();
  expect(inHandler.parentSpanContext?.spanId).toBe(submit.spanContext().spanId);
  expect(submit.spanContext().traceId).toBe(inHandler.spanContext().traceId);
  expect(submit.attributes).toEqual({'app.widget.id': 'search', 'app.widget.name': 'Search'});
  expect(JSON.stringify(exporter.getFinishedSpans().map(s => s.attributes))).not.toContain('hunter2');
});

test('a submit stops when the instrumentation is disabled, and keeps the props untouched while it is', () => {
  const exporter = new InMemorySpanExporter();
  instrumentation = new UserActionInstrumentation();
  instrumentation.enable({tracerProvider: new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]})});
  const props = (TextInput as any).render({testID: 'search', onSubmitEditing: () => {}}, null);
  instrumentation.disable();
  const untouched = {testID: 'search', onSubmitEditing: () => {}};
  expect((TextInput as any).render(untouched, null)).toBe(untouched);
  expect(() => props.onSubmitEditing({})).not.toThrow();
  expect(exporter.getFinishedSpans()).toEqual([]);
});
