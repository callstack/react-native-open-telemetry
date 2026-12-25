import {scenario} from '../harness/scenario';
import pressThrows from './press-throws';

export default scenario('press-throws-web', pressThrows.run, {runners: ['e2e'], targets: ['web'], taps: pressThrows.taps});
