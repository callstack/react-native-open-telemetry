import {Profiler, isValidElement, useEffect, type PropsWithChildren} from 'react';
import {noteMount, noteRender, type RenderChild} from './state';

export type RenderProfilerProps = PropsWithChildren<{name?: string}>;

const childOf = (children: PropsWithChildren['children']): RenderChild =>
  isValidElement(children) && typeof children.props === 'object' ? (children as {props: Record<string, unknown>}) : null;

export function RenderProfiler({name, children}: RenderProfilerProps) {
  useEffect(noteMount, []);
  return (
    <Profiler
      id={name ?? 'component'}
      onRender={(id, phase, actualDuration, _baseDuration, startTime) => {
        noteRender({id, name, phase, actualDuration, startTime, child: childOf(children)});
      }}>
      {children}
    </Profiler>
  );
}