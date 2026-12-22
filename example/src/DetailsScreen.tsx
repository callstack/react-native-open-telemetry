import {useEffect} from 'react';
import {Text} from 'react-native';
import {trace} from '@opentelemetry/api';
import {at} from '../../verify/harness/scenario';

export function DetailsScreen() {
  useEffect(() => {
    trace.getTracer('verify').startSpan('details.mounted', {startTime: at(100)}).end(at(200));
  }, []);
  return <Text testID="details">details</Text>;
}
