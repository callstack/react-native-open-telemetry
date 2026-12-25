import type {Context} from '@opentelemetry/api';
import {StackContextManager} from '@opentelemetry/sdk-trace';

export class RNContextManager extends StackContextManager {
  private readonly errorContexts = new WeakMap<object, Context>();

  swap(ctx: Context): Context {
    const prev = this._currentContext;
    this._currentContext = ctx;
    return prev;
  }

  override with<A extends unknown[], F extends (...args: A) => ReturnType<F>>(
    ctx: Context | null,
    fn: F,
    thisArg?: ThisParameterType<F>,
    ...args: A
  ): ReturnType<F> {
    try {
      return super.with(ctx, fn, thisArg, ...args);
    } catch (error) {
      if (ctx) this.rememberContext(error, ctx);
      throw error;
    }
  }

  rememberContext(error: unknown, ctx: Context): void {
    if (error instanceof Object) this.errorContexts.set(error, ctx);
  }

  contextOf(error: unknown): Context {
    return this.errorContexts.get(error as object) ?? this.active();
  }
}
