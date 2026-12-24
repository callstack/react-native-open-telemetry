import {propagation} from '@opentelemetry/api';
import {FetchInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/fetch';
import {XhrInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/xhr';
import {W3CTraceContextPropagator} from '@opentelemetry/core';
import type {TracerProvider} from '@opentelemetry/sdk-trace';
import type {SdkConfig} from './config';

export type NetworkConfig = Pick<SdkConfig, 'ignoreUrls' | 'propagateTraceHeaderCorsUrls'>;

const wildcardToRegExp = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[\\^$.+?()[\]{}|]/g, '\\$&').replace(/\*/g, '.*')}$`);

type ReactNativeXhr = {setTrackingName?(name: string): void};

export function instrumentNetwork(
  tracerProvider: TracerProvider,
  {ignoreUrls = [], propagateTraceHeaderCorsUrls = []}: NetworkConfig,
  isEnabled: () => boolean,
): void {
  const config = {
    ignoreUrls: ignoreUrls.map(wildcardToRegExp),
    propagateTraceHeaderCorsUrls: propagateTraceHeaderCorsUrls.map(wildcardToRegExp),
  };
  const propagator = new W3CTraceContextPropagator();
  const inject = propagator.inject.bind(propagator);
  propagator.inject = (...args) => {
    if (isEnabled()) inject(...args);
  };
  propagation.setGlobalPropagator(propagator);
  (globalThis.XMLHttpRequest?.prototype as ReactNativeXhr | undefined)?.setTrackingName?.('XMLHttpRequest');
  new XhrInstrumentation(config).enable({tracerProvider});
  const fetchRunsOnXhr = 'polyfill' in fetch;
  if (!fetchRunsOnXhr) new FetchInstrumentation(config).enable({tracerProvider});
}
