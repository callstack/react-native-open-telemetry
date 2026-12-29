import {NativeInstrumentation} from '../sdk/instrumentations';

export class AnrInstrumentation extends NativeInstrumentation {
  constructor() {
    super('anr');
  }
}
