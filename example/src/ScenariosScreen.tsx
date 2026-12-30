import {Component, useCallback, useEffect, memo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction} from 'react';
import {AppState, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {NitroModules} from 'react-native-nitro-modules';
import {getAppStart, markAppReady, setGlobalAttributes} from 'react-native-open-telemetry';
import {UserActionInstrumentation, type UserActionInstrumentationConfig} from 'react-native-open-telemetry/user-action';
import {RenderProfiler} from 'react-native-open-telemetry/render';
import {getOtel} from '../../src/native/otel';
import {at, type PressTargets, type ScenarioNavigation} from '../../tests/harness/scenario';
import {allScenarios} from '../../tests/scenarios';
import {exportConfig, startSdk} from './instrumentations';
import type {TestNative} from '../modules/test-native/src/TestNative.nitro';

const NO_FLUSH = new Set(['collector-down', 'flush-after-reload', 'background-flush']);
const TEST_MODE = process.env.OTEL_TEST_MODE === '1';

const ECHO_URL = Platform.select({
  android: 'http://10.0.2.2:4318/echo',
  ios: 'http://localhost:4318/echo',
  web: '/echo',
});
const CROSS_ORIGIN_ECHO_URL = Platform.OS === 'web' ? 'http://localhost:4318/echo' : ECHO_URL;

const g = globalThis as any;
g.__otelFirstPatch ??= {then: Promise.prototype.then, setTimeout: g.setTimeout};
const patchIdentity = () =>
  `${g.__otelFirstPatch.then === Promise.prototype.then && g.__otelFirstPatch.setTimeout === g.setTimeout ? 'same' : 'changed'} refreshes=${g.__otelRefreshes ?? 0}`;

const backgrounded = (onWait: (waiting: boolean) => void) => () =>
  new Promise<void>(resolve => {
    let left = false;
    onWait(true);
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') left = true;
      if (state !== 'active' || !left) return;
      sub.remove();
      onWait(false);
      resolve();
    });
  });

const NATIVE_TOUCH_LAG_MS = 1000;

function blockJs() {
  const end = performance.now() + NATIVE_TOUCH_LAG_MS;
  while (performance.now() < end);
}

const blockJsBeforePress = () =>
  Platform.OS === 'web' ? window.addEventListener('click', blockJs, {capture: true, once: true}) : blockJs();

const pressed = (show: Dispatch<SetStateAction<PressTargets>>) => async (targets: PressTargets, config?: UserActionInstrumentationConfig) => {
  new UserActionInstrumentation(config).enable();
  await Promise.all(
    Object.entries(targets).map(
      ([id, target]) =>
        new Promise<void>(resolve =>
          show(shown => ({...shown, [id]: {...target, onPress: () => target.onPress().then(resolve)}})),
        ),
    ),
  );
};

function PressTarget({id, label, long, input, onPress: handlePress, effect}: PressTargets[string] & {id: string}) {
  const [rerendered, setRerendered] = useState(false);
  useEffect(() => setRerendered(true), []);
  const testID = rerendered ? id : 'before-rerender';
  const [isPressed, setPressed] = useState(false);
  useEffect(() => {
    if (isPressed) effect?.();
  }, [isPressed, effect]);
  const onPress = () => {
    setPressed(true);
    return handlePress();
  };
  if (input)
    return (
      <TextInput testID={testID} onPress={onPress} style={styles.button}>
        <Text>typed text</Text>
      </TextInput>
    );
  return (
    <Pressable
      testID={testID}
      accessibilityLabel={label}
      {...(long ? {onPressIn: blockJs, onLongPress: onPress} : {onPressIn: blockJsBeforePress, onPress})}
      style={styles.button}
    >
      <Text>Tap {id}</Text>
    </Pressable>
  );
}

function RenderCrash(): null {
  throw new TypeError('render');
}

class ErrorBoundary extends Component<{children: ReactNode}> {
  state = {failed: false};
  static getDerivedStateFromError = () => ({failed: true});
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const ProbeTarget = memo(function ProbeTarget({count, onPress}: {count: number; onPress: () => void}) {
  return (
    <Pressable testID="render-target" onPress={onPress} style={styles.button}>
      <Text>Tap render-target ({count})</Text>
    </Pressable>
  );
});

async function runScenario(
  name: string,
  onWait: (waiting: boolean) => void,
  navigation: ScenarioNavigation,
  renderCrash: (kind: 'caught' | 'uncaught') => void,
  showPressTargets: Dispatch<SetStateAction<PressTargets>>,
  showRenderProbe: (name: string) => Promise<void>,
) {
  const s = allScenarios().find(x => x.name === name)!;
  if (name === 'consent-agreed-later') return s.run({at, startSdk: () => startSdk({serviceName: 'verify', exportConfig})} as Parameters<typeof s.run>[0]);
  const sdk = startSdk();
  await s.run({
    tracer: sdk.tracerProvider.getTracer('verify'),
    getTracer: (n, v, o) => sdk.tracerProvider.getTracer(n, v, o),
    getMeter: (n, v) => sdk.meterProvider.getMeter(n, v),
    at,
    native: NitroModules.createHybridObject<TestNative>('TestNative'),
    echoUrl: ECHO_URL,
    crossOriginEchoUrl: CROSS_ORIGIN_ECHO_URL,
    forceFlush: sdk.forceFlush,
    shutdown: sdk.shutdown,
    setGlobalAttributes,
    backgrounded: backgrounded(onWait),
    getAppStart,
    markAppReady,
    navigation,
    renderCrash,
    pressed: pressed(showPressTargets),
    rendered: showRenderProbe,
  });
  if (!NO_FLUSH.has(name)) await sdk.forceFlush();
}

export function ScenariosScreen({navigation}: {navigation: ScenarioNavigation}) {
  const [status, setStatus] = useState('');
  const [testMode, setTestMode] = useState<string>('');

  useEffect(() => {
    const otel = Platform.OS === 'web' ? undefined : getOtel();
    setTestMode(otel ? `native testMode=${otel.initialize().testMode}` : 'native: no HybridObject');
  }, []);

  const [running, setRunning] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [crashing, setCrashing] = useState<'caught' | 'uncaught'>();
  const [pressTargets, setPressTargets] = useState<PressTargets>({});
  const [renderProbe, setRenderProbe] = useState<{name: string; count: number} | null>(null);
  const finishRenderProbe = useRef<(() => void) | null>(null);
  const probePress = useCallback(() => {
    setRenderProbe(p => (p ? {...p, count: p.count + 1} : p));
    finishRenderProbe.current?.();
  }, []);
  const rendered = useCallback(
    (name: string) =>
      new Promise<void>(resolve => {
        finishRenderProbe.current = resolve;
        setRenderProbe({name, count: 0});
      }),
    [],
  );
  useEffect(() => {
    if (!running) return;
    runScenario(running, setWaiting, navigation, setCrashing, setPressTargets, rendered).then(
      () => setStatus('done'),
      e => setStatus(`error ${String(e)}`),
    ).finally(() => setRunning(null));
  }, [running, navigation, rendered]);

  const [globalSet, setGlobalSet] = useState(false);
  const setGlobal = () => {
    startSdk();
    setGlobalAttributes({'user.tier': 'pro'});
    setGlobalSet(true);
  };

  const [flushes, setFlushes] = useState(0);
  const flush = () => startSdk().forceFlush().then(() => setFlushes(n => n + 1));

  const scrollView = useRef<ScrollView>(null);
  const press = (name: string) => () => {
    scrollView.current?.scrollTo({y: 0, animated: false});
    setStatus(`running ${name}`);
    setRunning(name);
  };

  return (
    <ScrollView ref={scrollView} contentContainerStyle={styles.container}>
      <Text testID="native-test-mode">{testMode}</Text>
      {status === 'done' && <Text testID="scenario-done">done</Text>}
      {crashing === 'uncaught' && <RenderCrash />}
      {crashing === 'caught' && <ErrorBoundary><RenderCrash /></ErrorBoundary>}
      {Object.entries(pressTargets).map(([id, target]) => <PressTarget key={id} id={id} {...target} />)}
      {renderProbe && (
        <RenderProfiler name={renderProbe.name}>
          <ProbeTarget count={renderProbe.count} onPress={probePress} />
        </RenderProfiler>
      )}
      {waiting && <Text testID="waiting-background">waiting for background</Text>}
      {status.startsWith('error') && <Text testID="scenario-error">{status}</Text>}
      {TEST_MODE && (
        <View style={styles.chips}>
          <Pressable testID="flush" onPress={flush} style={styles.button}>
            <Text style={styles.chipText}>flush</Text>
          </Pressable>
          {/* DevSettings.reload() is a no-op in release builds; this is the native reload OTA updaters use */}
          <Pressable testID="reload" onPress={() => NitroModules.createHybridObject<TestNative>('TestNative').reload()} style={styles.button}>
            <Text style={styles.chipText}>reload</Text>
          </Pressable>
          <Pressable testID="set-global" onPress={setGlobal} style={styles.button}>
            <Text style={styles.chipText}>set-global</Text>
          </Pressable>
          {globalSet && <Text testID="global-set">global set</Text>}
          {flushes > 0 && <Text testID={`flush-done-${flushes}`}>flushed {flushes}</Text>}
          <Text testID="patch-identity">{patchIdentity()}</Text>
        </View>
      )}
      <View style={styles.chips}>
        {allScenarios().filter(s => s.targets.some(t => t.startsWith(Platform.OS))).map(s => (
          <Pressable key={s.name} testID={`scenario-${s.name}`} onPress={press(s.name)} style={styles.button}>
            <Text style={styles.chipText}>{s.name}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {padding: 16, paddingTop: 40, gap: 4},
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 4},
  button: {padding: 4, backgroundColor: '#ddd'},
  chipText: {fontSize: 10},
});
