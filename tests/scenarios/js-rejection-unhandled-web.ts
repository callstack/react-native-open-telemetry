import {scenario} from '../harness/scenario';
import jsRejectionUnhandled from './js-rejection-unhandled';

export default scenario('js-rejection-unhandled-web', jsRejectionUnhandled.run, {runners: ['e2e'], targets: ['web']});
