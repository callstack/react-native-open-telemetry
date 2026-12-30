import {ROOT_CONTEXT} from '@opentelemetry/api';
import {InstrumentationBase} from '@opentelemetry/browser-api';
import {observeSessions, sessionAttributes} from '../sdk/session';

export class SessionInstrumentation extends InstrumentationBase {
  constructor() {
    super('react-native-open-telemetry/session', '', {});
  }

  protected override _onEnable(): void {
    observeSessions((started, replaced) => {
      const emit = (eventName: string, attributes: Record<string, string>) =>
        this.logger.emit({eventName, attributes, context: ROOT_CONTEXT});
      if (replaced) emit('session.end', sessionAttributes({id: replaced.id}));
      emit('session.start', sessionAttributes(started));
    });
  }

  protected override _onDisable(): void {
    observeSessions(undefined);
  }
}
