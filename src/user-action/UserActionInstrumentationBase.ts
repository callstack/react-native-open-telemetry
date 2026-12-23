import {context, trace, type TimeInput} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';

const WIDGET_CLICK = 'app.widget.click';
const WIDGET_ID = 'app.widget.id';
const WIDGET_NAME = 'app.widget.name';

type OnPress = (event: any) => unknown;
type Press = {startTime?: TimeInput; id?: string | null; label?: string | null};

export type PressHandling = {configure(config: {onPress?: OnPress | null}): void};

export abstract class UserActionInstrumentationBase extends InstrumentationBase {
  constructor(
    private readonly handling: PressHandling,
    private readonly describe: (event: any) => Press,
  ) {
    super('react-native-open-telemetry/user-action', '', {});
  }

  protected override _init(): void {
    const traced = (onPress: OnPress): OnPress => event => (this.isEnabled() ? this.trace(onPress, event) : onPress(event));
    this._wrap(
      this.handling,
      'configure',
      configure =>
        function (this: PressHandling, config) {
          configure.call(this, config.onPress ? {...config, onPress: traced(config.onPress)} : config);
        },
    );
  }

  private trace(onPress: OnPress, event: any): unknown {
    const {startTime, id, label} = this.describe(event);
    const attributes = {[WIDGET_ID]: id ?? undefined, [WIDGET_NAME]: label ?? undefined};
    const span = this.tracer.startSpan(WIDGET_CLICK, {root: true, startTime, attributes});
    try {
      return context.with(trace.setSpan(context.active(), span), onPress, undefined, event);
    } finally {
      span.end();
    }
  }
}
