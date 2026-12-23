import {context, trace} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';

const WIDGET_CLICK = 'app.widget.click';
const WIDGET_LONG_PRESS = 'app.widget.longpress';
const WIDGET_ID = 'app.widget.id';
const WIDGET_NAME = 'app.widget.name';

export type UserActionInstrumentationConfig = {captureWidgetName?: boolean};

type OnPress = (event: any) => unknown;
type Press = {startTime?: number; id?: string | null; label: () => string | null | undefined};
type PressConfig = {
  onPress?: OnPress | null;
  onLongPress?: OnPress | null;
  delayLongPress?: number | null;
  delayPressIn?: number | null;
  delayPressStart?: number | null;
};

export type PressHandling = {configure(config: PressConfig): void};

export abstract class UserActionInstrumentationBase extends InstrumentationBase<UserActionInstrumentationConfig> {
  constructor(
    private readonly handling: PressHandling,
    private readonly holdMs: (config: PressConfig) => number,
    private readonly describe: (event: any, handling: any) => Press | undefined,
    config: UserActionInstrumentationConfig = {},
  ) {
    super('react-native-open-telemetry/user-action', '', config);
  }

  protected override _init(): void {
    const traced = (handling: PressHandling, name: string, handler: OnPress | null | undefined, holdMs: number) =>
      handler &&
      ((event: any) => {
        const press = this.isEnabled() && this.describe(event, handling);
        if (!press) return handler(event);
        const {startTime, id, label} = press;
        const span = this.tracer.startSpan(name, {
          root: true,
          startTime: startTime && startTime + holdMs,
          attributes: {
            [WIDGET_ID]: id ?? undefined,
            [WIDGET_NAME]: (this._config.captureWidgetName !== false && label()) || undefined,
          },
        });
        try {
          return context.with(trace.setSpan(context.active(), span), handler, undefined, event);
        } finally {
          span.end();
        }
      });
    const {holdMs} = this;
    this._wrap(
      this.handling,
      'configure',
      configure =>
        function (this: PressHandling, config) {
          configure.call(this, {
            ...config,
            onPress: traced(this, WIDGET_CLICK, config.onPress, 0),
            onLongPress: traced(this, WIDGET_LONG_PRESS, config.onLongPress, holdMs(config)),
          });
        },
    );
  }
}
