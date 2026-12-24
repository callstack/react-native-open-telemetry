-dontwarn com.google.auto.value.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn io.opentelemetry.api.incubator.**
-dontwarn io.opentelemetry.sdk.autoconfigure.spi.**
-dontwarn io.opentelemetry.javaagent.tooling.muzzle.NoMuzzle

-keep class io.opentelemetry.sdk.resources.** { *; }
-keepclassmembers class io.opentelemetry.sdk.metrics.SdkMeterProvider { void setMeterConfigurator(...); }
