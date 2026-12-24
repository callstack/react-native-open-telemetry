package com.margelo.nitro.callstack.otel

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfoProvider

class ReactNativeOpenTelemetryPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = null

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider {
    loadReactMarkerLibraryBeforeBundle()
    return ReactModuleInfoProvider { HashMap() }
  }

  private fun loadReactMarkerLibraryBeforeBundle() {
    Arguments.createMap()
  }

  companion object {
    init {
      ReactNativeOpenTelemetryOnLoad.initializeNative()
    }
  }
}
