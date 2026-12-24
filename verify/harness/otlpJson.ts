import path from 'path';
import protobuf from 'protobufjs';

export type OtlpJson = {resourceSpans?: any[]; resourceLogs?: any[]; resourceMetrics?: any[]};
export type Signal = 'traces' | 'logs' | 'metrics';
type ExportServiceRequest = Record<string, any>;

const root = new protobuf.Root();
root.resolvePath = (_origin, target) =>
  path.isAbsolute(target) ? target : path.join(__dirname, 'proto', target);
root.loadSync([
  'opentelemetry/proto/collector/trace/v1/trace_service.proto',
  'opentelemetry/proto/collector/logs/v1/logs_service.proto',
  'opentelemetry/proto/collector/metrics/v1/metrics_service.proto',
]);
const REQUESTS: Record<Signal, protobuf.Type> = {
  traces: root.lookupType('opentelemetry.proto.collector.trace.v1.ExportTraceServiceRequest'),
  logs: root.lookupType('opentelemetry.proto.collector.logs.v1.ExportLogsServiceRequest'),
  metrics: root.lookupType('opentelemetry.proto.collector.metrics.v1.ExportMetricsServiceRequest'),
};

export const decodeRequest = (buf: Uint8Array, signal: Signal = 'traces'): ExportServiceRequest =>
  REQUESTS[signal].decode(buf) as any;

const ID_KEYS = ['traceId', 'spanId', 'parentSpanId'];

function idsToBytes(v: any): any {
  if (Array.isArray(v)) return v.map(idsToBytes);
  if (v && typeof v === 'object' && !(v instanceof Uint8Array)) {
    const out: any = {};
    for (const [k, x] of Object.entries(v))
      out[k] =
        ID_KEYS.includes(k) && typeof x === 'string'
          ? Buffer.from(x, 'hex')
          : idsToBytes(x);
    return out;
  }
  return v;
}

function format(v: any, key?: string): any {
  if (Array.isArray(v)) return v.map(x => format(x));
  if (v instanceof Uint8Array) {
    if (key && ID_KEYS.includes(key))
      return v.length ? Buffer.from(v).toString('hex') : undefined;
    return Buffer.from(v).toString('base64');
  }
  if (typeof v === 'number' && !Number.isFinite(v))
    return Number.isNaN(v) ? 'NaN' : v > 0 ? 'Infinity' : '-Infinity';
  if (v && typeof v === 'object') {
    const out: any = {};
    for (const [k, x] of Object.entries(v)) {
      const f = format(x, k);
      if (f !== undefined) out[k] = f;
    }
    return out;
  }
  return v;
}

export function toOtlpJson(req: ExportServiceRequest, signal: Signal = 'traces'): OtlpJson {
  const Req = REQUESTS[signal];
  const obj = Req.toObject(Req.fromObject(idsToBytes(req)), {
    longs: String,
    enums: Number,
    bytes: Buffer as any,
  });
  return format(obj);
}
