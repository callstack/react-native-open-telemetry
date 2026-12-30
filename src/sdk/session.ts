/// <reference lib="dom" />
import {AlwaysOnSampler, ParentBasedSampler, SamplingDecision, TraceIdRatioBasedSampler, type Sampler} from '@opentelemetry/sdk-trace';
import {stampProcessor} from './stampProcessor';

export type Session = {id: string; previousId?: string; sampled: boolean};
type StoredSession = Session & {startTime: number; hiddenAt?: number};

let unobserved: Session | undefined;
let observer: ((started: Session, replaced?: Session) => void) | undefined;

export function observeSessions(next: typeof observer) {
  observer = next;
  if (!next || !unobserved) return;
  next(unobserved);
  unobserved = undefined;
}

export const sessionAttributes = ({id, previousId}: Omit<Session, 'sampled'>) => ({'session.id': id, ...(previousId ? {'session.previous_id': previousId} : {})});

export function sessionProcessor(current: () => Session): ReturnType<typeof stampProcessor> {
  const stamp = stampProcessor(() => sessionAttributes(current()));
  return {
    ...stamp,
    onEmit: (record, context) => {
      if (!record.attributes['session.id']) stamp.onEmit(record, context);
    },
  };
}

export function sessionSampler(current: () => Session, traceRatio: number, sampler: Sampler = new AlwaysOnSampler()): Sampler {
  const traces = new TraceIdRatioBasedSampler(traceRatio);
  return new ParentBasedSampler({
    root: {
      shouldSample: (context, traceId, ...span) => {
        const kept = current().sampled && traces.shouldSample(context, traceId).decision === SamplingDecision.RECORD_AND_SAMPLED;
        return kept ? sampler.shouldSample(context, traceId, ...span) : {decision: SamplingDecision.NOT_RECORD};
      },
    },
    localParentSampled: sampler,
    remoteParentSampled: sampler,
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
  const isOver = ({startTime, hiddenAt}: StoredSession, now: number) =>
    now - startTime >= maxLifetime || (hiddenAt !== undefined && now - hiddenAt >= backgroundInactivityTimeout);
  const current = (): StoredSession => {
    const now = Date.now();
    if (s && isOver(s, now)) s = load() ?? s;
    if (!s || isOver(s, now)) {
      const replaced = s;
      s = {
        id: newId(replaced?.id),
        previousId: replaced?.id,
        sampled: Math.random() < sampleRatio,
        startTime: now,
        hiddenAt: isHidden() ? now : undefined,
      };
      save();
      if (observer) observer(s, replaced);
      else unobserved = s;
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
