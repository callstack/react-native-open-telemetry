import {Profiler, isValidElement, useEffect, useRef, type PropsWithChildren} from 'react';
import {noteMount, noteRender, type Props} from './state';

export type RenderProfilerProps = PropsWithChildren<{name?: string}>;

export function RenderProfiler({name, children}: RenderProfilerProps) {
  const previousProps = useRef<Props>(undefined);
  useEffect(noteMount, []);
  return (
    <Profiler
      id={name ?? 'component'}
      onRender={(_id, phase, actualDuration, _baseDuration, startTime) => {
        const props = isValidElement<Props>(children) ? children.props : undefined;
        noteRender({name, phase, actualDuration, startTime, previousProps: previousProps.current, props});
        previousProps.current = props;
      }}>
      {children}
    </Profiler>
  );
}
