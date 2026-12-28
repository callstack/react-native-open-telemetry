import {diag, SeverityNumber, type LoggerProvider} from '@opentelemetry/api';
import {ATTR_EXCEPTION_TYPE} from '@opentelemetry/semantic-conventions';
import ExceptionsManager from 'react-native/Libraries/Core/ExceptionsManager';
import {contextManager} from '../setup';

export function reportErrors(loggerProvider: LoggerProvider, flushBeforeCrash: () => void): void {
  const logger = loggerProvider.getLogger('react-native-open-telemetry/errors');

  const report = (error: any, isFatal: boolean) => {
    try {
      const isErrorLike = typeof error?.message === 'string';
      logger.emit({
        eventName: 'exception',
        context: contextManager.contextOf(error),
        severityNumber: isFatal ? SeverityNumber.FATAL : SeverityNumber.ERROR,
        exception: isErrorLike ? error : String(error),
        attributes: isErrorLike && typeof error.name === 'string' ? {[ATTR_EXCEPTION_TYPE]: error.name} : {},
      });
      if (isFatal && !__DEV__ && logger.enabled()) flushBeforeCrash();
    } catch (e) {
      diag.error('failed to report an error', e);
    }
  };

  let reportedByGlobalHandler: unknown;
  const globalHandler = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    report(error, !!isFatal);
    reportedByGlobalHandler = error;
    globalHandler(error, isFatal);
    reportedByGlobalHandler = undefined;
  });

  const handleException = ExceptionsManager.handleException;
  ExceptionsManager.handleException = (error, isFatal) => {
    const isRenderError = (error as {isComponentError?: boolean} | undefined)?.isComponentError;
    if (isRenderError && error !== reportedByGlobalHandler) report(error, isFatal);
    handleException(error, isFatal);
  };

  const devTracking: RejectionTracking | undefined = __DEV__
    ? require('react-native/Libraries/promiseRejectionTrackingOptions').default
    : undefined;
  HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (id, error) => {
      report(error, false);
      devTracking?.onUnhandled(id, error);
    },
    onHandled: id => devTracking?.onHandled(id),
  });
}
