import {ValueType} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'metrics-delta',
  async ({getMeter, native, forceFlush}) => {
    const cart = getMeter('shop.cart');
    const adds = cart.createCounter('cart.adds', {valueType: ValueType.INT});
    const size = cart.createUpDownCounter('cart.size', {valueType: ValueType.INT});
    const load = cart.createHistogram('cart.load', {advice: {explicitBucketBoundaries: [1]}});
    const countNative = (count: number) =>
      native
        ? native.count('shop.native', 'native.adds', count, {})
        : getMeter('shop.native').createCounter('native.adds', {valueType: ValueType.INT}).add(count);
    for (const count of [2, 3]) {
      adds.add(count);
      size.add(count);
      load.record(count);
      countNative(count);
      await forceFlush!();
    }
  },
  {runners: ['e2e'], targets: ['android-bare', 'ios-bare', 'web'], ownTest: true},
);
