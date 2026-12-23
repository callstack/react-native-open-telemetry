import type {LoggerProvider} from '@opentelemetry/api';
import {ErrorsInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/errors';
import type {RNContextManager} from '../context/RNContextManager';

export function reportErrors(loggerProvider: LoggerProvider, contextManager: RNContextManager): void {
  const errors = new ErrorsInstrumentation();
  const report = errors['_onError'];
  errors['_onError'] = (event: ErrorEvent) => contextManager.with(contextManager.contextOf(event.error), report, errors, event);
  errors.enable({loggerProvider});
}
