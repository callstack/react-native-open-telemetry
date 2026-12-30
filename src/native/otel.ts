import type {Otel} from './Otel.nitro';

export function getOtel(): Otel | undefined {
  const {NitroModules} = require('react-native-nitro-modules') as typeof import('react-native-nitro-modules');
  return NitroModules.hasHybridObject('Otel') ? NitroModules.createHybridObject<Otel>('Otel') : undefined;
}
