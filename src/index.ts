import './setup';

export {startReactNativeSdk} from './sdk/start';
export {getAppStart, markAppReady} from './sdk/appStart';
export type {AppStart} from './sdk/shared';
export {setGlobalAttributes, type GlobalAttributes} from './sdk/globalAttributes';
export type {SdkConfig, SdkHandle} from './sdk/config';
export {FilteringLogRecordProcessor} from './sdk/FilteringLogRecordProcessor';
