import {cloneElement} from 'react';
import TextInputState from 'react-native/Libraries/Components/TextInput/TextInputState';
import Pressability from 'react-native/Libraries/Pressability/Pressability';
import RefreshControl from 'react-native/Libraries/Components/RefreshControl/RefreshControl';
import {UserActionInstrumentationBase, type UserActionInstrumentationConfig} from './UserActionInstrumentationBase';

export type {UserActionInstrumentationConfig};

const WIDGET_REFRESH = 'app.widget.refresh';

type RefreshInstance = {
  props: {onRefresh?: () => unknown; testID?: string; accessibilityLabel?: string | null};
  _onRefresh: () => unknown;
};

export class UserActionInstrumentation extends UserActionInstrumentationBase {
  constructor(config?: UserActionInstrumentationConfig) {
    super(
      Pressability.prototype,
      ({delayLongPress, delayPressIn}) => (delayLongPress == null ? 500 : delayLongPress + (delayPressIn ?? 0)),
      ({nativeEvent, currentTarget}, {_responderID}) => {
        const element = currentTarget ?? _responderID;
        if (TextInputState.isTextInput(element)) return undefined;
        const props = element?.__internalInstanceHandle?.stateNode?.canonical?.currentProps;
        return {startTime: nativeEvent?.timestamp, id: props?.testID, label: props?.accessibilityLabel, text: () => element?.textContent};
      },
      config,
    );
  }

  private refreshTraced(control: RefreshInstance) {
    return this.traced(
      WIDGET_REFRESH,
      'refresh',
      0,
      () => ({id: control.props.testID, label: control.props.accessibilityLabel, text: () => undefined}),
      control._onRefresh,
    );
  }

  protected override _init(): void {
    super._init();
    const refreshTraced = this.refreshTraced.bind(this);
    this._wrap(
      RefreshControl.prototype,
      'render',
      render =>
        function (this: RefreshInstance) {
          const element = render.call(this);
          if (!element?.props?.onRefresh || !this.props.onRefresh) return element;
          return cloneElement(element, {onRefresh: refreshTraced(this) as () => unknown});
        },
    );
  }
}