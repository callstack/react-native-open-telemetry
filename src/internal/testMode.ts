import type {IdGenerator} from '@opentelemetry/sdk-trace';

export const isTestModeBuild = (): boolean => {
  try {
    return process.env.OTEL_TEST_MODE === '1';
  } catch {
    return false;
  }
};

const hex = (prefix: string, n: number, len: number) => prefix + String(n).padStart(len - prefix.length, '0');

let lastSession = 0;
export const sequentialSessionId = (previousId?: string) =>
  hex('0c', (lastSession = (previousId ? Number(previousId.slice(2)) : lastSession) + 1), 32);

export const TEST_SESSION_TIMEOUTS = {backgroundInactivityTimeout: 2_000, maxLifetime: 30_000};

export function sequentialIds(prefix: '0a' | '0b'): IdGenerator & {reset(): void} {
  let t = 0;
  let s = 0;
  return {
    generateTraceId: () => hex(prefix, ++t, 32),
    generateSpanId: () => hex(prefix, ++s, 16),
    reset() {
      t = s = 0;
    },
  };
}
