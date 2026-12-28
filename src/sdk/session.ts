/// <reference lib="dom" />
import {ParentBasedSampler, SamplingDecision, TraceIdRatioBasedSampler, type Sampler} from '@opentelemetry/sdk-trace';
import {stampProcessor} from './stampProcessor';

export type Session = {id: string; previousId?: string; sampled: boolean};
type StoredSession = Session & {startTime: number; hiddenAt?: number};

export const sessionProcessor = (current: () => Session) =>
  stampProcessor(() => {
    const {id, previousId} = current();
    return {'session.id': id, ...(previousId ? {'session.previous_id': previousId} : {})};
  });

export function sessionSampler(current: () => Session, traceRatio: number): Sampler {
  const traces = new TraceIdRatioBasedSampler(traceRatio);
  return new ParentBasedSampler({
    root: {
      shouldSample: (context, traceId) =>
        current().sampled ? traces.shouldSample(context, traceId) : {decision: SamplingDecision.NOT_RECORD},
    },
  });
}

const KEY = 'otel.session';

function load(): StoredSession | undefined {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

export const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function webSession(
  backgroundInactivityTimeout: number,
  maxLifetime: number,
  sampleRatio: number,
  newId: (previousId?: string) => string,
): {current(): Session; end(): void} {
  let s = load();
  let save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {}
  };
  const current = (): StoredSession => {
    const now = Date.now();
    if (!s || now - s.startTime >= maxLifetime || (s.hiddenAt !== undefined && now - s.hiddenAt >= backgroundInactivityTimeout)) {
      s = {
        id: newId(s?.id),
        previousId: s?.id,
        sampled: Math.random() < sampleRatio,
        startTime: now,
        hiddenAt: isHidden() ? now : undefined,
      };
      save();
    }
    return s;
  };
  const onVisibilityChange = () => {
    current().hiddenAt = isHidden() ? Date.now() : undefined;
    save();
  };
  onVisibilityChange();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
  const end = () => {
    save = () => {};
    try {
      localStorage.removeItem(KEY);
    } catch {}
  };
  return {current, end};
}
