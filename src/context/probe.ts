import {context, createContextKey} from '@opentelemetry/api';
import {TAG} from '../internal/tag';
import {DEGRADED_ATTR, markDegraded} from './scope';

const KEY = createContextKey('com.callstack.probe');

export const probeAsyncContext = (): Promise<void> =>
  context.with(context.active().setValue(KEY, true), async () => {
    await null;
    if (context.active().getValue(KEY)) return;
    markDegraded();
    console.error(
      `${TAG} context did not survive \`await\`: native async/await was not downleveled, ` +
        `so spans after \`await\` will be roots (${DEGRADED_ATTR}=true). Use the Metro helper (withOtel) or transform async-to-generator.`,
    );
  });
