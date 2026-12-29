import type {Attributes, LoggerProvider, MeterProvider, TextMapPropagator, TracerProvider} from '@opentelemetry/api';
import type {Instrumentation} from '@opentelemetry/browser-api';
import type {LogRecordLimits, LogRecordProcessor} from '@opentelemetry/sdk-logs';
import type {AggregationTemporality, ViewOptions} from '@opentelemetry/sdk-metrics';
import type {Sampler, SpanLimits, SpanProcessor} from '@opentelemetry/sdk-trace';

export interface ExportOptions {
  headers?: Record<string, string>;
  timeoutMillis?: number;
  compression?: 'gzip' | 'none';
}

export interface SignalExport extends ExportOptions {
  url: string;
}

export interface MetricExport extends SignalExport {
  temporalityPreference?: AggregationTemporality;
}

export interface ExportConfig extends ExportOptions {
  traces?: SignalExport;
  logs?: SignalExport;
  metrics?: MetricExport;
}

export function signals({traces, logs, metrics, ...shared}: ExportConfig = {}): Pick<ExportConfig, 'traces' | 'logs' | 'metrics'> {
  const on = <T extends SignalExport>(signal?: T) =>
    signal?.url
      ? {
          ...signal,
          headers: {...shared.headers, ...signal.headers},
          timeoutMillis: signal.timeoutMillis ?? shared.timeoutMillis,
          compression: signal.compression ?? shared.compression,
        }
      : undefined;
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
  propagators?: TextMapPropagator[];
  diskBuffering?: {enabled?: boolean};
  spanLimits?: SpanLimits;
  logRecordLimits?: LogRecordLimits;
  spanProcessors?: SpanProcessor[];
  logRecordProcessors?: LogRecordProcessor[] | ((sdkProcessor: LogRecordProcessor) => LogRecordProcessor[]);
  views?: ViewOptions[];
  instrumentations?: Instrumentation[];
}

export interface SdkHandle {
  tracerProvider: TracerProvider;
  meterProvider: MeterProvider;
  loggerProvider: LoggerProvider;
  forceFlush(): Promise<void>;
  shutdown(): Promise<void>;
}
