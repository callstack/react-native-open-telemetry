import {context, createContextKey, type Context} from '@opentelemetry/api';
import {TAG} from '../internal/tag';
import {DEGRADED_ATTR, markDegraded} from './scope';

const KEY = createContextKey('com.callstack.probe');

const defaultStep = async (): Promise<Context> => {
  await null;
  return context.active();
};

export async function probeAsyncContext(step: () => Promise<Context> = defaultStep): Promise<void> {
  const after = await context.with(context.active().setValue(KEY, true), step);
  if (after.getValue(KEY)) return;
  markDegraded();
  console.error(
    `${TAG} context did not survive \`await\`: native async/await was not downleveled, ` +
      `so spans after \`await\` will be roots (${DEGRADED_ATTR}=true). Use the Metro helper (withOtel) or transform async-to-generator.`,
  );
}
