import {TAG} from '../internal/tag';
import type {RenderInstrumentation} from './RenderInstrumentation';

export type Props = Record<string, unknown>;

export type RenderReport = {
  name?: string;
  phase: string;
  actualDuration: number;
  startTime: number;
  previousProps?: Props;
  props?: Props;
};

export const renderState = {
  instrumentation: undefined as RenderInstrumentation | undefined,
  isWatching: false,
  reported: false,
};

export const SILENT_WARNING_DELAY_MS = 2000;

export function noteMount(): void {
  if (renderState.isWatching || !renderState.instrumentation) return;
  renderState.isWatching = true;
  setTimeout(() => {
    if (renderState.reported) return;
    console.warn(
      `${TAG} RenderProfiler components are mounted but no renders are being reported — add @callstack/inspector for release builds`,
    );
  }, SILENT_WARNING_DELAY_MS);
}

export function noteRender(render: RenderReport): void {
  renderState.reported = true;
  renderState.instrumentation?.report(render);
}
