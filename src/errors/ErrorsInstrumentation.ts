import {SeverityNumber} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';
import {ATTR_EXCEPTION_TYPE} from '@opentelemetry/semantic-conventions';
import ExceptionsManager from 'react-native/Libraries/Core/ExceptionsManager';
import {getOtel} from '../native/otel';
import {contextManager} from '../setup';

const FATAL_FLUSH_TIMEOUT_MS = 2000;

export class ErrorsInstrumentation extends InstrumentationBase {
  constructor() {
    super('react-native-open-telemetry/errors', '', {});
  }

  private report(error: any, isFatal: boolean): void {
    if (!this.isEnabled()) return;
    this._safeExecute('failed to report an error', () => {
      const isErrorLike = typeof error?.message === 'string';
      this.logger.emit({
        eventName: 'exception',
        context: contextManager.contextOf(error),
        severityNumber: isFatal ? SeverityNumber.FATAL : SeverityNumber.ERROR,
        exception: isErrorLike ? error : String(error),
        attributes: isErrorLike && typeof error.name === 'string' ? {[ATTR_EXCEPTION_TYPE]: error.name} : {},
      });
      if (isFatal && !__DEV__ && this.logger.enabled()) getOtel()?.flushSync(FATAL_FLUSH_TIMEOUT_MS);
    });
  }

  protected override _init(): void {
    if (!this.logger.enabled()) return;
    let reportedByGlobalHandler: unknown;
    const globalHandler = ErrorUtils.getGlobalHandler();
    ErrorUtils.setGlobalHandler((error, isFatal) => {
      this.report(error, !!isFatal);
      reportedByGlobalHandler = error;
      globalHandler(error, isFatal);
      reportedByGlobalHandler = undefined;
    });

    this._wrap(ExceptionsManager, 'handleException', handleException => (error, isFatal) => {
      const isRenderError = (error as {isComponentError?: boolean} | undefined)?.isComponentError;
      if (isRenderError && error !== reportedByGlobalHandler) this.report(error, isFatal);
      handleException(error, isFatal);
    });

    const devTracking: RejectionTracking | undefined = __DEV__
      ? require('react-native/Libraries/promiseRejectionTrackingOptions').default
      : undefined;
    HermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (id, error) => {
        this.report(error, false);
        devTracking?.onUnhandled(id, error);
      },
      onHandled: id => devTracking?.onHandled(id),
    });
  }
}
