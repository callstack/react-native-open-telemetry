import type {AnyMap, HybridObject} from 'react-native-nitro-modules';

export type HrTime = number[];
export interface SeamSpanContext { traceId: string; spanId: string; traceFlags: number; traceState?: string }
export type AttrValue = string | number | boolean | string[] | number[] | boolean[];
export interface SeamAttribute { key: string; value: AttrValue }
export interface SeamEvent { name: string; time: HrTime; attributes: SeamAttribute[]; droppedAttributesCount: number }
export interface SeamLink { context: SeamSpanContext; attributes: SeamAttribute[]; droppedAttributesCount: number }
export interface SeamScope { name: string; version?: string; schemaUrl?: string; attributes: SeamAttribute[] }
export interface SeamStatus { code: number; message?: string }
export interface SeamSpan {
  context: SeamSpanContext; parentSpanId?: string; name: string; kind: number;
  start: HrTime; end: HrTime; attributes: SeamAttribute[]; events: SeamEvent[];
  links: SeamLink[]; status: SeamStatus; scope: SeamScope;
  droppedAttributesCount: number; droppedEventsCount: number; droppedLinksCount: number;
}
export interface SeamLog {
  context?: SeamSpanContext; eventName?: string; severity: number; severityText?: string; body?: AnyMap;
  time: HrTime; observedTime: HrTime; attributes: SeamAttribute[]; droppedAttributesCount: number; scope: SeamScope;
}
export interface SeamHistogram { count: number; sum?: number; min?: number; max?: number; boundaries: number[]; counts: number[] }
export interface SeamPoint { start: HrTime; end: HrTime; attributes: SeamAttribute[]; value: number | SeamHistogram }
export type SeamMetricKind = 'sum' | 'gauge' | 'histogram';
export interface SeamMetric {
  name: string; description: string; unit: string; kind: SeamMetricKind; isLong: boolean; isMonotonic: boolean; isDelta: boolean;
  points: SeamPoint[];
}
export interface SeamScopeMetrics { scope: SeamScope; metrics: SeamMetric[] }
export interface SeamSignal { url: string; headers: SeamAttribute[]; timeoutMillis?: number; compression?: string }
export interface SeamConfig {
  serviceName: string; serviceVersion?: string; resourceAttributes: SeamAttribute[];
  traces?: SeamSignal; logs?: SeamSignal; metrics?: SeamSignal; deltaMetrics?: boolean;
  backgroundInactivityTimeout?: number; maxLifetime?: number;
  sampleRatio?: number; traceRatio?: number;
  ignoreUrls?: string[]; propagateTraceHeaderCorsUrls?: string[];
  diskBuffering?: boolean;
  instrumentations: string[];
}
export interface SeamSession { id: string; previousId?: string; startTime: number; maxLifetime: number; sampled: boolean }
export interface SeamAppStart { startTime: number; spanContext?: SeamSpanContext }
export interface SeamInitResult {
  alreadyInitialized: boolean; testMode: boolean; traceRatio: number;
  ignoreUrls: string[]; propagateTraceHeaderCorsUrls: string[]; logs: boolean; metrics: boolean; deltaMetrics: boolean; error?: string;
}
export interface Otel extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  initialize(config?: SeamConfig): SeamInitResult;
  handOff(spans: SeamSpan[]): void;
  handOffLogs(logs: SeamLog[]): void;
  handOffMetrics(metrics: SeamScopeMetrics[]): void;
  flush(timeoutMs: number): Promise<void>;
  flushSync(timeoutMs: number): void;
  setGlobalAttributes(set: SeamAttribute[], remove: string[]): SeamAttribute[];
  getSession(): SeamSession | undefined;
  shutdown(): Promise<void>;
  getAppStart(): SeamAppStart | undefined;
  claimAppReady(): boolean;
}
