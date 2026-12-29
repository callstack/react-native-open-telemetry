import type {Instrumentation} from '@opentelemetry/browser-api';
import {FetchInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/fetch';
import {XhrInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/xhr';
import type {SdkConfig} from './config';

export type NetworkConfig = Pick<SdkConfig, 'ignoreUrls' | 'propagateTraceHeaderCorsUrls' | 'propagators'>;

const wildcardToRegExp = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[\\^$.+?()[\]{}|]/g, '\\$&').replace(/\*/g, '.*')}$`);

type ReactNativeXhr = {setTrackingName?(name: string): void};

export function networkInstrumentations({ignoreUrls = [], propagateTraceHeaderCorsUrls = []}: NetworkConfig): Instrumentation[] {
  const config = {
    ignoreUrls: ignoreUrls.map(wildcardToRegExp),
    propagateTraceHeaderCorsUrls: propagateTraceHeaderCorsUrls.map(wildcardToRegExp),
  };
  (globalThis.XMLHttpRequest?.prototype as ReactNativeXhr | undefined)?.setTrackingName?.('XMLHttpRequest');
  const fetchRunsOnXhr = 'polyfill' in fetch;
  return [new XhrInstrumentation(config), ...(fetchRunsOnXhr ? [] : [new FetchInstrumentation(config)])];
}
