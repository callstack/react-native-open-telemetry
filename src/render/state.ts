import {TAG} from '../internal/tag';
import type {RenderInstrumentation} from './RenderInstrumentation';

export type RenderReport = {
  name?: string;
  phase: string;
  actualDuration: number;
  startTime: number;
  changed?: string[];
};

export type RenderChild = {props?: Record<string, unknown>} | null;

export type MountedRender = Omit<RenderReport, 'changed'> & {id: string; child: RenderChild};

export const renderState = {
  instrumentation: undefined as RenderInstrumentation | undefined,
  mounted: 0,
  reported: false,
  warned: false,
  props: new Map<string, Record<string, unknown>>(),
};

export const SILENT_WARNING_DELAY_MS = 2000;

export function resetRenderState(): void {
  renderState.instrumentation = undefined;
  renderState.mounted = 0;
  renderState.reported = false;
  renderState.warned = false;
  renderState.props.clear();
}

export function changedProps(id: string, child: RenderChild): string[] | undefined {
  if (!child?.props) return undefined;
  const previous = renderState.props.get(id);
  renderState.props.set(id, child.props);
  if (!previous) return undefined;
  return Object.keys(child.props)
    .filter(key => !Object.is(previous[key], child.props![key]))
    .sort();
}

export function noteMount(): void {
  renderState.mounted += 1;
  if (renderState.mounted > 1 || renderState.warned || !renderState.instrumentation) return;
  setTimeout(() => {
    if (renderState.reported || renderState.warned || renderState.mounted === 0) return;
    renderState.warned = true;
    console.warn(
      `${TAG} RenderProfiler components are mounted but no renders are being reported — add @callstack/inspector for release builds`,
    );
  }, SILENT_WARNING_DELAY_MS);
}

export function noteRender({id, child, ...report}: MountedRender): void {
  renderState.reported = true;
  const instrumentation = renderState.instrumentation;
  if (!instrumentation?.isEnabled()) return;
  instrumentation.report({...report, changed: changedProps(id, child)});
}