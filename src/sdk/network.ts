import {propagation} from '@opentelemetry/api';
import {FetchInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/fetch';
import {XhrInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/xhr';
import {W3CTraceContextPropagator} from '@opentelemetry/core';
import type {TracerProvider} from '@opentelemetry/sdk-trace';
import type {SdkConfig} from './config';

export type NetworkConfig = Pick<SdkConfig, 'ignoreUrls' | 'propagateTraceHeaderCorsUrls'>;

const wildcardToRegExp = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[\\^$.+?()[\]{}|]/g, '\\$&').replace(/\*/g, '.*')}$`);

type ReactNativeXhr = XMLHttpRequest & {setTrackingName?(name: string): void};

function labelRequestsForNative(xhr?: ReactNativeXhr): void {
  if (!xhr?.setTrackingName) return;
  const {open, setTrackingName} = xhr;
  xhr.open = function (this: ReactNativeXhr, ...args: Parameters<typeof open>) {
    setTrackingName.call(this, String(args[1]));
    open.apply(this, args);
  };
}

export function instrumentNetwork(tracerProvider: TracerProvider, {ignoreUrls = [], propagateTraceHeaderCorsUrls = []}: NetworkConfig): void {
  const config = {
    ignoreUrls: ignoreUrls.map(wildcardToRegExp),
    propagateTraceHeaderCorsUrls: propagateTraceHeaderCorsUrls.map(wildcardToRegExp),
  };
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  labelRequestsForNative(globalThis.XMLHttpRequest?.prototype);
  new XhrInstrumentation(config).enable({tracerProvider});
  const fetchRunsOnXhr = 'polyfill' in fetch;
  if (!fetchRunsOnXhr) new FetchInstrumentation(config).enable({tracerProvider});
}
