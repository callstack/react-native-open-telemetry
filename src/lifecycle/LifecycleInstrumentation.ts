import {NativeInstrumentation} from '../sdk/instrumentations';

export class LifecycleInstrumentation extends NativeInstrumentation {
  constructor() {
    super('lifecycle');
  }
}
