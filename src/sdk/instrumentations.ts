import {InstrumentationBase, type Instrumentation, type InstrumentationDeps} from '@opentelemetry/browser-api';
import type {SdkConfig} from './config';

export type SdkInstrumentationDeps = InstrumentationDeps & Pick<SdkConfig, 'ignoreUrls' | 'propagateTraceHeaderCorsUrls'>;

export class NativeInstrumentation extends InstrumentationBase {
  constructor(readonly nativeName: string) {
    super(`react-native-open-telemetry/${nativeName}`, '', {});
  }
}

export const nativeNames = (instrumentations: Instrumentation[] = []): string[] =>
  instrumentations.flatMap(i => ('nativeName' in i ? [i.nativeName as string] : []));
