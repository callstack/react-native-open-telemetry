import {NativeInstrumentation} from '../sdk/instrumentations';

export class SessionInstrumentation extends NativeInstrumentation {
  constructor() {
    super('session');
  }
}
