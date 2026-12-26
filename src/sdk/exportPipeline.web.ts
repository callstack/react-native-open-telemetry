import {OTLPLogExporter} from '@opentelemetry/exporter-logs-otlp-proto';
import {OTLPMetricExporter} from '@opentelemetry/exporter-metrics-otlp-proto';
import {OTLPTraceExporter} from '@opentelemetry/exporter-trace-otlp-proto';
import {BatchLogRecordProcessor} from '@opentelemetry/sdk-logs';
import {BatchSpanProcessor} from '@opentelemetry/sdk-trace';
import type {ExportConfig, SignalExport} from './config';

const sendWhile = (isOpen: () => boolean, {url, headers = {}}: SignalExport) => ({
  url,
  headers: async () => {
    if (!isOpen()) throw new Error('telemetry was turned off');
    return headers;
  },
});

export type ExportPipeline = ReturnType<typeof openPipeline>;

export function openPipeline({traces, logs, metrics}: ExportConfig) {
  let open = true;
  const isOpen = () => open;
  const spans = traces && new BatchSpanProcessor({exporter: new OTLPTraceExporter(sendWhile(isOpen, traces))});
  const records = logs && new BatchLogRecordProcessor({exporter: new OTLPLogExporter(sendWhile(isOpen, logs))});
  return {
    spans,
    records,
    metrics: metrics && new OTLPMetricExporter(sendWhile(isOpen, metrics)),
    discard() {
      open = false;
      void Promise.allSettled([spans?.shutdown(), records?.shutdown()]);
    },
  };
}
