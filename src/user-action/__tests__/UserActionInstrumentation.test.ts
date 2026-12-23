/** @jest-environment jsdom */
import {hrTimeToMilliseconds} from '@opentelemetry/core';
import {InMemorySpanExporter, SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import Pressability from 'react-native/Libraries/Pressability/Pressability';
import {UserActionInstrumentation} from '../UserActionInstrumentation';

jest.mock('react-native/Libraries/Components/TextInput/TextInputState', () => ({
  __esModule: true,
  default: {isTextInput: () => false},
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
