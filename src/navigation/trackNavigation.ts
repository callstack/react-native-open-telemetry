import {ROOT_CONTEXT, trace} from '@opentelemetry/api';
import {setGlobalAttributes} from '../sdk/globalAttributes';

const SCREEN_NAME = 'app.screen.name';
const PREVIOUS_SCREEN = 'com.callstack.navigation.previous_screen';
const EXPO_ROUTER_ROOT = '__root';
const EXPO_ROUTER_ACTION = 'expo-router:action-enqueued';

type Route = {key?: string; name: string; state?: State};
type State = {index?: number; routes: Route[]};
type Screen = {key?: string; name: string};

export type NavigationRef = {
  isReady(): boolean;
  getRootState(): unknown;
  addListener(type: any, listener: (event: any) => void): () => void;
};

function focusedScreen(ref: NavigationRef): Screen | undefined {
  const path: Route[] = [];
  let state = ref.getRootState() as State | undefined;
  while (state) {
    const route: Route = state.routes[state.index ?? state.routes.length - 1]!;
    path.push(route);
    state = route.state;
  }
  if (path.length === 0) return undefined;
  const names = path.map(r => r.name).filter(name => name !== EXPO_ROUTER_ROOT);
  return {key: path.at(-1)!.key, name: names.join('/')};
}

const lastExpoRouterAction = () => performance.getEntriesByName(EXPO_ROUTER_ACTION).at(-1)?.startTime;

export function trackNavigation(ref: NavigationRef): () => void {
  const tracer = trace.getTracer('react-native-open-telemetry/navigation');
  let current: Screen | undefined;
  let actionStart: number | undefined;
  let handledExpoAction = lastExpoRouterAction();

  const setScreenName = () => {
    const screen = focusedScreen(ref);
    if (screen) setGlobalAttributes({[SCREEN_NAME]: screen.name});
  };

  const takeStart = () => {
    const expoAction = lastExpoRouterAction();
    const start = actionStart ?? (expoAction === handledExpoAction ? undefined : expoAction);
    actionStart = undefined;
    handledExpoAction = expoAction;
    return start ?? performance.now();
  };

  const onAction = (event: {data: {noop: boolean}}) => {
    if (event.data.noop) return;
    actionStart ??= performance.now();
    queueMicrotask(setScreenName);
  };

  const onState = () => {
    const start = takeStart();
    const screen = focusedScreen(ref);
    if (!screen || screen.key === current?.key) return;
    const previous = current;
    current = screen;
    setGlobalAttributes({[SCREEN_NAME]: screen.name});
    if (!previous) return;
    const end = Date.now();
    const startTime = end - (performance.now() - start);
    tracer.startSpan('navigation', {startTime, attributes: {[PREVIOUS_SCREEN]: previous.name}}, ROOT_CONTEXT).end(end);
  };

  const unsubscribe = [ref.addListener('__unsafe_action__', onAction), ref.addListener('state', onState)];
  if (ref.isReady()) onState();
  return () => unsubscribe.forEach(stop => stop());
}
