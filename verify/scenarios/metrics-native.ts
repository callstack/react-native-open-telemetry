import {ValueType} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'metrics-native',
  async ({getMeter, native}) => {
    if (!native) throw new Error('metrics-native needs ctx.native');
    getMeter('shop.js').createCounter('taps', {valueType: ValueType.INT}).add(1);
    getMeter('shop.js').createHistogram('duplicate_buckets', {advice: {explicitBucketBoundaries: [1, 1]}}).record(1);
    native.count('shop.native', 'taps', 1, {screen: 'home'});
    native.count('shop.native', 'taps', 2, {screen: 'home'});
  },
  {runners: ['e2e'], targets: ['android', 'ios']},
);
