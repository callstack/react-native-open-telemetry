import {context, trace} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';
import {renderState, type RenderReport} from './state';

const COMPONENT_RENDER = 'app.component.render';
const COMPONENT_NAME = 'app.component.name';
const COMPONENT_PHASE = 'app.component.phase';
const COMPONENT_CHANGED_PROPS = 'app.component.changed_props';

export type RenderInstrumentationConfig = {
  minDurationMs?: number;
  requireParent?: boolean;
};

export class RenderInstrumentation extends InstrumentationBase<RenderInstrumentationConfig> {
  constructor(config: RenderInstrumentationConfig = {}) {
    super('react-native-open-telemetry/render', '', config);
  }

  protected override _onEnable(): void {
    renderState.instrumentation = this;
  }

  protected override _onDisable(): void {
    if (renderState.instrumentation === this) renderState.instrumentation = undefined;
  }

  report(render: RenderReport): void {
    const {minDurationMs = 16, requireParent = false} = this._config;
    if (minDurationMs > 0 && render.actualDuration < minDurationMs) return;
    if (requireParent && !trace.getSpan(context.active())) return;
    const {name, phase, actualDuration, startTime, previousProps, props} = render;
    const changed = previousProps && props && Object.keys(props).filter(key => !Object.is(previousProps[key], props[key])).sort();
    this.tracer
      .startSpan(COMPONENT_RENDER, {
        startTime,
        attributes: {
          [COMPONENT_NAME]: name ?? undefined,
          [COMPONENT_PHASE]: phase,
          [COMPONENT_CHANGED_PROPS]: phase === 'update' && changed?.length ? changed.join(' ') : undefined,
        },
      })
      .end(startTime + actualDuration);
  }
}