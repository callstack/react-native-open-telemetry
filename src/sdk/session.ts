/// <reference lib="dom" />
import {AlwaysOffSampler, ParentBasedSampler, TraceIdRatioBasedSampler, type Sampler} from '@opentelemetry/sdk-trace';
import {stampProcessor} from './stampProcessor';

export type Session = {id: string; previousId?: string; sampled: boolean};
type StoredSession = Session & {startTime: number; hiddenAt?: number};

export const sessionProcessor = (current: () => Session | undefined) =>
  stampProcessor(() => {
    const session = current();
    if (!session) return {};
    const {id, previousId} = session;
    return {'session.id': id, ...(previousId ? {'session.previous_id': previousId} : {})};
  });

export function sessionSampler(current: () => Session | undefined, traceRatio: number): Sampler {
  const off = new AlwaysOffSampler();
  const kept = new ParentBasedSampler({root: new TraceIdRatioBasedSampler(traceRatio)});
  const dropped = new ParentBasedSampler({root: off});
  return {
    shouldSample: (...args) => {
      const session = current();
      const sampler = session ? (session.sampled ? kept : dropped) : off;
      return sampler.shouldSample(...args);
    },
  };
}

const KEY = 'otel.session';

export function readStored<T>(key: string): T | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

export function store(key: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

export const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export function webSession(
  backgroundInactivityTimeout: number,
  maxLifetime: number,
  sampleRatio: number,
  newId: (previousId?: string) => string,
  isEnabled: () => boolean,
): {current(): Session | undefined; end(): void} {
  let s = readStored<StoredSession>(KEY);
  const save = () => store(KEY, s);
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
  const end = () => {
    s = undefined;
    save();
  };
  const onVisibilityChange = () => {
    if (!isEnabled()) return;
    current().hiddenAt = isHidden() ? Date.now() : undefined;
    save();
  };
  if (isEnabled()) onVisibilityChange();
  else end();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
  return {current: () => (isEnabled() ? current() : undefined), end};
}
