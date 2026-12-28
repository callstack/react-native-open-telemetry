import type {Attributes, LoggerProvider, MeterProvider, TracerProvider} from '@opentelemetry/api';
import type {Instrumentation} from '@opentelemetry/browser-api';
import type {LogRecordProcessor} from '@opentelemetry/sdk-logs';
import type {ViewOptions} from '@opentelemetry/sdk-metrics';
import type {Sampler, SpanProcessor} from '@opentelemetry/sdk-trace';

export interface SignalExport {
  url: string;
  headers?: Record<string, string>;
}

export interface ExportConfig {
  headers?: Record<string, string>;
  traces?: SignalExport;
  logs?: SignalExport;
  metrics?: SignalExport;
}

export function signals({headers, traces, logs, metrics}: ExportConfig = {}): Omit<ExportConfig, 'headers'> {
  const on = (signal?: SignalExport) => (signal?.url ? {url: signal.url, headers: {...headers, ...signal.headers}} : undefined);
  return {traces: on(traces), logs: on(logs), metrics: on(metrics)};
}

export interface SdkConfig {
  serviceName?: string;
  serviceVersion?: string;
  resourceAttributes?: Attributes;
  exportConfig?: ExportConfig;
  session?: {backgroundInactivityTimeout?: number; maxLifetime?: number; sampleRatio?: number};
  traceRatio?: number;
  sampler?: Sampler;
  ignoreUrls?: string[];
  propagateTraceHeaderCorsUrls?: string[];
  diskBuffering?: {enabled?: boolean};
  spanProcessors?: SpanProcessor[];
  logRecordProcessors?: LogRecordProcessor[] | ((sdkProcessor: LogRecordProcessor) => LogRecordProcessor[]);
  views?: ViewOptions[];
  instrumentations?: Instrumentation[];
}

export const logPipeline = (processors: SdkConfig['logRecordProcessors'] = [], sdkProcessor: LogRecordProcessor): LogRecordProcessor[] =>
  typeof processors === 'function' ? processors(sdkProcessor) : [...processors, sdkProcessor];

export interface SdkHandle {
  tracerProvider: TracerProvider;
  meterProvider: MeterProvider;
  loggerProvider: LoggerProvider;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
}
