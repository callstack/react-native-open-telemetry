import {NativeInstrumentation} from '../sdk/instrumentations';

export class CrashInstrumentation extends NativeInstrumentation {
  constructor() {
    super('crash');
  }
}
