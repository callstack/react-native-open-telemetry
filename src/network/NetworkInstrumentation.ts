import type {Instrumentation} from '@opentelemetry/browser-api';
import {FetchInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/fetch';
import {XhrInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/xhr';
import type {SdkInstrumentationDeps} from '../sdk/instrumentations';

const wildcardToRegExp = (pattern: string) =>
  new RegExp(`^${pattern.replace(/[\\^$.+?()[\]{}|]/g, '\\$&').replace(/\*/g, '.*')}$`);

type ReactNativeXhr = {setTrackingName?(name: string): void};

export class NetworkInstrumentation implements Instrumentation {
  readonly instrumentationName = 'react-native-open-telemetry/network';
  readonly nativeName = 'network';
  private clients?: Instrumentation[];

  enable(deps: SdkInstrumentationDeps = {}): void {
    this.clients ??= this.create(deps);
    this.clients.forEach(client => client.enable(deps));
  }

  disable(): void {
    this.clients?.forEach(client => client.disable());
  }

  isEnabled(): boolean {
    return !!this.clients?.some(client => client.isEnabled());
  }

  private create({ignoreUrls = [], propagateTraceHeaderCorsUrls = []}: SdkInstrumentationDeps): Instrumentation[] {
    const config = {
      ignoreUrls: ignoreUrls.map(wildcardToRegExp),
      propagateTraceHeaderCorsUrls: propagateTraceHeaderCorsUrls.map(wildcardToRegExp),
    };
    (globalThis.XMLHttpRequest?.prototype as ReactNativeXhr | undefined)?.setTrackingName?.('XMLHttpRequest');
    const fetchRunsOnXhr = 'polyfill' in fetch;
    return [new XhrInstrumentation(config), ...(fetchRunsOnXhr ? [] : [new FetchInstrumentation(config)])];
  }
}
