/** @jest-environment jsdom */
import {context, SpanStatusCode} from '@opentelemetry/api';
import {hrTimeToMilliseconds} from '@opentelemetry/core';
import {InMemorySpanExporter, SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import Pressability from 'react-native/Libraries/Pressability/Pressability';
import RefreshControl from 'react-native/Libraries/Components/RefreshControl/RefreshControl';
import {RNContextManager} from '../context/RNContextManager';
import {UserActionInstrumentation} from './UserActionInstrumentation';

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
jest.mock('react-native/Libraries/Components/RefreshControl/RefreshControl', () => {
  const React = jest.requireActual('react');
  return {
    __esModule: true,
    default: class {
      props: any;
      constructor(props: any) {
        this.props = props;
      }
      render() {
        return React.createElement('PullToRefreshView', {onRefresh: this._onRefresh, refreshing: this.props.refreshing});
      }
      _onRefresh = () => {
        this.props.onRefresh && this.props.onRefresh();
      };
    },
  };
});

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

test('a pull is a root span named app.widget.refresh, labelled by the widget, with the handler work inside it', () => {
  context.setGlobalContextManager(new RNContextManager().enable());
  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]});
  const tracer = provider.getTracer('test');
  const instrumentation = new UserActionInstrumentation();
  instrumentation.enable({tracerProvider: provider});
  const inHandler = jest.fn(() => tracer.startSpan('in_handler').end());
  const control = new (RefreshControl as any)({refreshing: false, testID: 'feed-list', accessibilityLabel: 'Feed', onRefresh: inHandler});
  control.render().props.onRefresh();
  instrumentation.disable();
  const [handler, refresh] = exporter.getFinishedSpans();
  expect(inHandler).toHaveBeenCalledTimes(1);
  expect(refresh!.name).toBe('app.widget.refresh');
  expect(refresh!.parentSpanContext).toBeUndefined();
  expect(refresh!.attributes).toEqual({'app.widget.id': 'feed-list', 'app.widget.name': 'Feed'});
  expect(handler!.name).toBe('in_handler');
  expect(handler!.parentSpanContext?.spanId).toBe(refresh!.spanContext().spanId);
  expect(handler!.parentSpanContext?.traceId).toBe(refresh!.spanContext().traceId);
});

test('a pull without an onRefresh, or without a label, is traced by its id alone', () => {
  const exporter = new InMemorySpanExporter();
  const instrumentation = new UserActionInstrumentation();
  instrumentation.enable({tracerProvider: new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]})});
  const unlabelled = new (RefreshControl as any)({refreshing: false, testID: 'feed-list', onRefresh: () => {}});
  unlabelled.render().props.onRefresh();
  const plain = new (RefreshControl as any)({refreshing: false});
  plain.render().props.onRefresh();
  instrumentation.disable();
  expect(exporter.getFinishedSpans().map(s => s.attributes)).toEqual([{'app.widget.id': 'feed-list'}]);
});

test('a pull whose handler throws has the status ERROR and rethrows', () => {
  const exporter = new InMemorySpanExporter();
  const instrumentation = new UserActionInstrumentation();
  instrumentation.enable({tracerProvider: new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]})});
  const control = new (RefreshControl as any)({refreshing: false, onRefresh: () => {
    throw new Error('refresh failed');
  }});
  expect(() => control.render().props.onRefresh()).toThrow('refresh failed');
  instrumentation.disable();
  const [refresh] = exporter.getFinishedSpans();
  expect(refresh!.status).toMatchObject({code: SpanStatusCode.ERROR, message: 'refresh failed'});
});

test('a pull after disable() runs the handler and starts no span', () => {
  const exporter = new InMemorySpanExporter();
  const instrumentation = new UserActionInstrumentation();
  instrumentation.enable({tracerProvider: new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]})});
  instrumentation.disable();
  const onRefresh = jest.fn();
  const control = new (RefreshControl as any)({refreshing: false, testID: 'feed-list', onRefresh});
  control.render().props.onRefresh();
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(exporter.getFinishedSpans()).toEqual([]);
});
