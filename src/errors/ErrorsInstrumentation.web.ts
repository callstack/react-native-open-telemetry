import {ErrorsInstrumentation as BrowserErrorsInstrumentation} from '@opentelemetry/browser-instrumentation/experimental/errors';
import {contextManager} from '../setup';

export class ErrorsInstrumentation extends BrowserErrorsInstrumentation {
  constructor() {
    super();
    const report = this['_onError'];
    this['_onError'] = (event: ErrorEvent) => contextManager.with(contextManager.contextOf(event.error), report, this, event);
  }
}
