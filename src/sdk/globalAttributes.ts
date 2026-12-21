import {diag, type Attributes, type AttributeValue} from '@opentelemetry/api';
import type {Span, SpanProcessor} from '@opentelemetry/sdk-trace';
import {attrs} from '../handoff/toSeamSpan';
import type {Otel, SeamAttribute} from '../native/Otel.nitro';

export type GlobalAttributes = Record<string, AttributeValue | null | undefined>;

let current: Attributes = {};
const removedBeforeAttach = new Set<string>();
let native: Otel | undefined;

const fromSeam = (list: SeamAttribute[]): Attributes => Object.fromEntries(list.map(a => [a.key, a.value]));

function apply(set: Attributes, remove: string[]): void {
  if (native) {
    try {
      current = fromSeam(native.setGlobalAttributes(attrs(set), remove));
      return;
    } catch (e) {
      diag.error('setGlobalAttributes failed on native; keeping them in JS only', e);
      native = undefined;
    }
  }
  current = {...current, ...set};
  for (const key in set) removedBeforeAttach.delete(key);
  for (const key of remove) {
    delete current[key];
    removedBeforeAttach.add(key);
  }
}

export function setGlobalAttributes(update: GlobalAttributes): void {
  const set: Attributes = {};
  const remove: string[] = [];
  for (const key in update) {
    const value = update[key];
    if (value == null) remove.push(key);
    else set[key] = value;
  }
  apply(set, remove);
}

export function attachGlobalAttributes(otel: Otel): void {
  native = otel;
  const remove = [...removedBeforeAttach];
  removedBeforeAttach.clear();
  apply(current, remove);
}

export const globalAttributesProcessor: SpanProcessor = {
  onStart: (span: Span) => {
    span.setAttributes(current);
  },
  onEnd: () => {},
  forceFlush: () => Promise.resolve(),
  shutdown: () => Promise.resolve(),
};
