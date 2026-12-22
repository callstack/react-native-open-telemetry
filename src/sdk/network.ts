import {propagation} from '@opentelemetry/api';
import {FetchInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/fetch';
import {XhrInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/xhr';
import {W3CTraceContextPropagator} from '@opentelemetry/core';
import type {TracerProvider} from '@opentelemetry/sdk-trace';
import type {SdkConfig} from './config';

export type NetworkConfig = Pick<SdkConfig, 'ignoreUrls' | 'propagateTraceHeaderCorsUrls'>;

const wildcardToRegExp = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[\\^$.+?()[\]{}|]/g, '\\$&').replace(/\*/g, '.*')}$`);

export function instrumentNetwork(tracerProvider: TracerProvider, {ignoreUrls = [], propagateTraceHeaderCorsUrls = []}: NetworkConfig): void {
  const config = {
    ignoreUrls: ignoreUrls.map(wildcardToRegExp),
    propagateTraceHeaderCorsUrls: propagateTraceHeaderCorsUrls.map(wildcardToRegExp),
  };
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  new XhrInstrumentation(config).enable({tracerProvider});
  const fetchRunsOnXhr = 'polyfill' in fetch;
  if (!fetchRunsOnXhr) new FetchInstrumentation(config).enable({tracerProvider});
}
