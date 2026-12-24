import {scenario} from '../harness/scenario';
import jsErrorUncaught from './js-error-uncaught';

export default scenario('js-error-uncaught-web', jsErrorUncaught.run, {runners: ['e2e'], targets: ['web']});
