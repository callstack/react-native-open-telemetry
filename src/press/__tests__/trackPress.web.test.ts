/** @jest-environment jsdom */
import {trace} from '@opentelemetry/api';
import {InMemorySpanExporter, SimpleSpanProcessor, TracerProvider} from '@opentelemetry/sdk-trace';
import PressResponder from 'react-native-web/dist/modules/usePressEvents/PressResponder';
import {trackPress} from '../trackPress.web';

jest.mock(
  'react-native-web/dist/modules/usePressEvents/PressResponder',
  () => ({
    __esModule: true,
    default: class {
      onPress?: (event: unknown) => void;
      configure(config: {onPress?: (event: unknown) => void}) {
        this.onPress = config.onPress;
      }
    },
  }),
  {virtual: true},
);

test('a key press, whose currentTarget is the document, is one span labelled by the focused element', () => {
  const exporter = new InMemorySpanExporter();
  trace.setGlobalTracerProvider(new TracerProvider({spanProcessors: [new SimpleSpanProcessor({exporter})]}));
  trackPress();
  trackPress();
  const target = document.createElement('div');
  target.setAttribute('data-testid', 'save');
  const responder = new (PressResponder as any)();
  responder.configure({onPress: () => {}});
  responder.onPress({currentTarget: document, target, timeStamp: 1});
  expect(exporter.getFinishedSpans().map(s => s.attributes)).toEqual([{'app.widget.id': 'save'}]);
});
