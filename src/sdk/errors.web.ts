import type {LoggerProvider} from '@opentelemetry/api';
import {ErrorsInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/errors';

export function reportErrors(loggerProvider: LoggerProvider): void {
  new ErrorsInstrumentation().enable({loggerProvider});
}
