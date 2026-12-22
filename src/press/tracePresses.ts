import {context, trace, type TimeInput} from '@opentelemetry/api';

const WIDGET_CLICK = 'app.widget.click';
const WIDGET_ID = 'app.widget.id';
const WIDGET_NAME = 'app.widget.name';

type OnPress = (event: any) => unknown;
type Press = {startTime?: TimeInput; id?: string | null; label?: string | null};

export type PressHandling = {configure(config: {onPress?: OnPress | null}): void};

let installed = false;

export function tracePresses(handling: PressHandling, describe: (event: any) => Press): void {
  if (installed) return;
  installed = true;
  const tracer = trace.getTracer('react-native-open-telemetry/press');

  const traced = (onPress: OnPress): OnPress => event => {
    const {startTime, id, label} = describe(event);
    const attributes = {[WIDGET_ID]: id ?? undefined, [WIDGET_NAME]: label ?? undefined};
    const span = tracer.startSpan(WIDGET_CLICK, {root: true, startTime, attributes});
    try {
      return context.with(trace.setSpan(context.active(), span), onPress, undefined, event);
    } finally {
      span.end();
    }
  };

  const configure = handling.configure;
  handling.configure = function (config) {
    configure.call(this, config.onPress ? {...config, onPress: traced(config.onPress)} : config);
  };
}
