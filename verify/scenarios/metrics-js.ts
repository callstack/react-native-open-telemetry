import {ValueType} from '@opentelemetry/api';
import {scenario} from '../harness/scenario';

export default scenario(
  'metrics-js',
  async ({getMeter}) => {
    const cart = getMeter('shop.cart', '1.2.0');
    const adds = cart.createCounter('cart.adds', {unit: '{item}', description: 'Items added', valueType: ValueType.INT});
    adds.add(1, {screen: 'home'});
    adds.add(2, {screen: 'checkout'});
    adds.add(3, {screen: 'checkout'});
    cart.createUpDownCounter('cart.size', {valueType: ValueType.INT}).add(-2);
    cart.createCounter('cart.value', {unit: 'USD'}).add(9.5);
    const load = cart.createHistogram('cart.load', {unit: 's', advice: {explicitBucketBoundaries: [0.1, 1]}});
    load.record(0.0625);
    load.record(0.5);
    load.record(4);
    const device = getMeter('shop.device');
    device.createGauge('device.volume').record(0.25);
    device.createObservableGauge('device.battery', {valueType: ValueType.INT}).addCallback(r => r.observe(80, {plugged: true}));
  },
  {runners: ['e2e']},
);
