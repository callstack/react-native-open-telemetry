/** @jest-environment jsdom */
import {hrTimeToMilliseconds} from '@opentelemetry/core';
import {InMemorySpanExporter, SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import PressResponder from 'react-native-web/dist/modules/usePressEvents/PressResponder';
import {UserActionInstrumentation, type UserActionInstrumentationConfig} from '../UserActionInstrumentation.web';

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

let instrumentation: UserActionInstrumentation;
afterEach(() => {
  instrumentation.disable();
  jest.useRealTimers();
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

test('the name is the accessibility label, else the visible text, and is left out when captureWidgetName is false', () => {
  const nameOf = (label: string | null, config?: UserActionInstrumentationConfig) => {
    const {exporter, target, responder} = setUp({onPress: () => {}}, config);
    target.textContent = 'Buy';
    if (label) target.setAttribute('aria-label', label);
    responder.onPress({currentTarget: target, timeStamp: 1});
    instrumentation.disable();
    return exporter.getFinishedSpans()[0]!.attributes['app.widget.name'];
  };
  expect([nameOf(null), nameOf('Buy now'), nameOf('Buy now', {captureWidgetName: false})]).toEqual(['Buy', 'Buy now', undefined]);
});
