import type {AttributeValue, Context, HrTime, Meter, Span, SpanContext, Tracer, TracerOptions} from '@opentelemetry/api';
import type {UserActionInstrumentationConfig} from '../../src/user-action/UserActionInstrumentationBase';

export interface TestNative {
  doWork(traceparent: string, start: HrTime, end: HrTime): string;
  request(url: string, traceparent: string): Promise<string>;
  crash(kind: string): void;
  count(meter: string, name: string, value: number, attributes: Record<string, string>): void;
}

export type ScenarioNavigation = {
  track(): void;
  open(): Promise<void>;
  back(): Promise<void>;
};

export type PressTargets = Record<string, {label?: string; long?: boolean; input?: boolean; onPress: () => Promise<void>; effect?: () => void}>;

export type SubmitTargets = Record<string, {label?: string; onSubmitEditing: () => Promise<void>}>;

export type ScenarioCtx = {
  renderCrash?: () => void;
  tracer: Tracer;
  getTracer(name: string, version?: string, options?: TracerOptions): Tracer;
  getMeter(name: string, version?: string): Meter;
  at(us: number): HrTime;
  native?: TestNative;
  echoUrl?: string;
  crossOriginEchoUrl?: string;
  forceFlush?: () => Promise<void>;
  setGlobalAttributes?: (update: Record<string, AttributeValue | null>) => void;
  backgrounded?: () => Promise<void>;
  getAppStart?: () => {startTime: number; context: Context} | undefined;
  markAppReady?: () => void;
  navigation?: ScenarioNavigation;
  pressed?: (targets: PressTargets, config?: UserActionInstrumentationConfig) => Promise<void>;
  submitted?: (targets: SubmitTargets) => Promise<void>;
};
export type Runner = 'jest' | 'e2e';
export type Target = 'android' | 'ios' | 'web' | `${'android' | 'ios'}-${'bare' | 'expo'}`;
export type Scenario = {
  name: string;
  run: (ctx: ScenarioCtx) => Promise<void>;
  runners: Runner[];
  targets: Target[];
  taps: string[];
  longPresses: string[];
  submits: Record<string, string>;
  automaticScopes: string[];
  pending: boolean;
  ownTest: boolean;
};

const BASE_S = 1767225600;

export const traceparentOf = (span: Span): string => {
  const {traceId, spanId, traceFlags} = span.spanContext();
  return `00-${traceId}-${spanId}-${traceFlags.toString(16).padStart(2, '0')}`;
};

export const spanContextOf = (traceparent: string): SpanContext => {
  const [, traceId = '', spanId = '', flags = ''] = traceparent.split('-');
  return {traceId, spanId, traceFlags: parseInt(flags, 16), isRemote: false};
};

const REJECTION_REPORT_DELAY_MS = 100;

export const reported = () => new Promise<void>(resolve => setTimeout(resolve, 5 * REJECTION_REPORT_DELAY_MS));

export const at = (us: number): HrTime => [BASE_S + Math.floor(us / 1e6), (us % 1e6) * 1000];

export const scenario = (
  name: string,
  run: Scenario['run'],
  opts: {
    runners?: Runner[];
    targets?: Target[];
    taps?: string[];
    longPresses?: string[];
    submits?: Record<string, string>;
    automaticScopes?: string[];
    pending?: boolean;
    ownTest?: boolean;
  } = {},
): Scenario => ({
  name,
  run,
  runners: opts.runners ?? ['jest', 'e2e'],
  targets: opts.targets ?? ['android', 'ios', 'web'],
  taps: opts.taps ?? [],
  longPresses: opts.longPresses ?? [],
  submits: opts.submits ?? {},
  automaticScopes: opts.automaticScopes ?? [],
  pending: !!opts.pending,
  ownTest: !!opts.ownTest,
});
