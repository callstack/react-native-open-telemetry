import {InstrumentationBase} from '@opentelemetry/browser-api';
import {trackNavigation, type NavigationRef} from './trackNavigation';

export type {NavigationRef};

export class NavigationInstrumentation extends InstrumentationBase {
  private ref?: NavigationRef;
  private stopTracking?: () => void;

  constructor() {
    super('react-native-open-telemetry/navigation', '', {});
  }

  registerNavigationContainer(ref: NavigationRef): () => void {
    this.follow(ref);
    return () => {
      if (this.ref === ref) this.follow(undefined);
    };
  }

  private follow(ref: NavigationRef | undefined): void {
    const enabled = this.isEnabled();
    this.disable();
    this.ref = ref;
    if (enabled) this.enable();
  }

  protected override _onEnable(): void {
    this.stopTracking = this.ref && trackNavigation(this.ref, this.tracer);
  }

  protected override _onDisable(): void {
    this.stopTracking?.();
    this.stopTracking = undefined;
  }
}
