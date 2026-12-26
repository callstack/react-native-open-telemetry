import {context, SpanStatusCode, trace} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';

const WIDGET_CLICK = 'app.widget.click';
const WIDGET_LONG_PRESS = 'app.widget.longpress';
const WIDGET_ID = 'app.widget.id';
const WIDGET_NAME = 'app.widget.name';

export type UserActionInstrumentationConfig = {captureWidgetName?: boolean; captureWidgetText?: boolean};

type OnPress = (event?: any) => unknown;
type Widget = {startTime?: number; id?: string | null; label?: string | null; text: () => string | null | undefined};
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
    private readonly describe: (event: any, handling: any) => Widget | undefined,
    config: UserActionInstrumentationConfig = {},
  ) {
    super('react-native-open-telemetry/user-action', '', config);
  }

  protected traced(
    name: string,
    kind: 'press' | 'refresh',
    holdMs: number,
    widget: (event: any) => Widget | undefined,
    handler: OnPress,
  ): OnPress {
    return event => {
      const span = this._safeExecute(`failed to start a ${kind} span`, () => {
        const press = this.isEnabled() && widget(event);
        if (!press) return undefined;
        const {startTime, id, label, text} = press;
        const {captureWidgetName = true, captureWidgetText} = this._config;
        return this.tracer.startSpan(name, {
          root: true,
          startTime: startTime && startTime + holdMs,
          attributes: {
            [WIDGET_ID]: id ?? undefined,
            [WIDGET_NAME]: (captureWidgetName && (label || (captureWidgetText && text()))) || undefined,
          },
        });
      });
      if (!span) return handler(event);
      try {
        return context.with(trace.setSpan(context.active(), span), handler, undefined, event);
      } catch (error) {
        span.setStatus({code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error)});
        throw error;
      } finally {
        this._safeExecute(`failed to end a ${kind} span`, () => span.end());
      }
    };
  }

  protected override _init(): void {
    const {holdMs, describe} = this;
    const traced = (handling: PressHandling, name: string, handler: OnPress | null | undefined, hold: number) =>
      handler && this.traced(name, 'press', hold, event => describe(event, handling), handler);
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