import type {HybridObject} from 'react-native-nitro-modules';

export interface TestNative extends HybridObject<{ios: 'swift'; android: 'kotlin'}> {
  doWork(traceparent: string, start: number[], end: number[]): string;
  doNestedWork(name: string, start: number[], end: number[]): void;
  request(url: string, traceparent: string): Promise<string>;
  count(meter: string, name: string, value: number, attributes: Record<string, string>): void;
  log(scope: string, body: string, traceparent: string): void;
  reload(): void;
  crash(kind: string): void;
}
