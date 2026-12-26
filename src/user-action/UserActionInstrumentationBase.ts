import {context, SpanStatusCode, trace} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';

const WIDGET_CLICK = 'app.widget.click';
const WIDGET_LONG_PRESS = 'app.widget.longpress';
const WIDGET_SUBMIT = 'app.widget.submit';
const WIDGET_ID = 'app.widget.id';
const WIDGET_NAME = 'app.widget.name';

export type UserActionInstrumentationConfig = {captureWidgetName?: boolean; captureWidgetText?: boolean};

type OnPress = (event: any) => unknown;
type Press = {startTime?: number; id?: string | null; label?: string | null; text: () => string | null | undefined};
type PressConfig = {
  onPress?: OnPress | null;
  onLongPress?: OnPress | null;
  delayLongPress?: number | null;
  delayPressIn?: number | null;
  delayPressStart?: number | null;
};

export type PressHandling = {configure(config: PressConfig): void};

export type TextInputRendering = {render?: (props: any, ref?: any) => any};

export abstract class UserActionInstrumentationBase extends InstrumentationBase<UserActionInstrumentationConfig> {
  constructor(
    private readonly handling: PressHandling,
    private readonly holdMs: (config: PressConfig) => number,
    private readonly describe: (event: any, handling: any) => Press | undefined,
    config: UserActionInstrumentationConfig = {},
    private readonly textInput?: TextInputRendering,
  ) {
    super('react-native-open-telemetry/user-action', '', config);
  }

  protected override _init(): void {
    const traced = (handling: PressHandling, name: string, handler: OnPress | null | undefined, holdMs: number) =>
      handler &&
      ((event: any) => {
        const span = this._safeExecute('failed to start a press span', () => {
          const press = this.isEnabled() && this.describe(event, handling);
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
          return handler(event);
        } catch (error) {
          span.setStatus({code: SpanStatusCode.ERROR, message: error instanceof Error ? error.message : String(error)});
          throw error;
        } finally {
          this._safeExecute('failed to end a press span', () => span.end());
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
    if (this.textInput) {
      this._wrap(this.textInput, 'render', render => (props: any, ref?: any) =>
        render!(
          this.isEnabled() && typeof props?.onSubmitEditing === 'function'
            ? {...props, onSubmitEditing: this.tracedSubmit(props)}
            : props,
          ref,
        ),
      );
    }
  }

  private tracedSubmit(props: any): OnPress {
    const handler: OnPress = props.onSubmitEditing;
    const {testID, accessibilityLabel} = props;
    return event => {
      if (!this.isEnabled()) return handler(event);
      const span = this._safeExecute('failed to start a submit span', () => {
        const {captureWidgetName = true} = this._config;
        return this.tracer.startSpan(WIDGET_SUBMIT, {
          root: true,
          attributes: {
            [WIDGET_ID]: testID ?? undefined,
            [WIDGET_NAME]: (captureWidgetName && accessibilityLabel) || undefined,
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
        this._safeExecute('failed to end a submit span', () => span.end());
      }
    };
  }
}
