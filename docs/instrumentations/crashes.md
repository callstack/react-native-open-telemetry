# Native crashes

With `CrashInstrumentation` and a `logs` url, a crash in native code is stored on the device and exported the next time the app starts, as one [`app.crash` log record](https://github.com/open-telemetry/semantic-conventions-client-side/blob/main/docs/events/app.md#appcrash) with the severity `FATAL`. The record has the time, session and resource of the launch that crashed, so a crash in version 1.0 stays a crash in 1.0 even if the user has updated since. List it [where the SDK starts](README.md#where-to-list-them): in native code if you start it there, otherwise in JS.

![Version 1.0 crashes and the crash is stored. On the next launch, already version 1.1, it is sent as an app.crash record that still says 1.0](../images/crashes.svg)

| | Android | iOS |
| --- | --- | --- |
| Reported | uncaught Kotlin and Java exceptions, on any thread; crashes in C and C++ code, on Android 11 and later | signals, Mach exceptions, uncaught Objective-C and C++ exceptions |
| Not reported | crashes in C and C++ code on Android 8 to 10 | |
| `exception.type` | `java.lang.IllegalStateException`, or the signal: `SIGSEGV` | `EXC_BREAKPOINT (SIGTRAP)` |
| `exception.message` | `cart is empty`, or for C and C++ the reason: `null pointer dereference` | `MyApp/Cart.swift:42: Fatal error: cart is empty` |
| `exception.stacktrace` | the Java stack trace; if you shrink your app with R8, retrace it with your `mapping.txt`. For C and C++ see [below](#c-and-c-crashes-on-android) | a crash report in Apple's format; its frames are addresses, so symbolicate it with your app's dSYMs, whose UUIDs are listed under `Binary Images` |
| Also | `thread.id`, `thread.name`, `battery.percent`, `heap.free`, `storage.free`; for C and C++ `process.pid` | |
| Kept until the next start | about 10 MB of crashes; C and C++ crashes are kept by Android, which by default remembers the last 16 times the app closed | the last 5 crashes |

A fatal JS error is exported once, as an [`exception` record](errors.md); without `ErrorsInstrumentation` it arrives as a crash. An app closed by the user or stopped by the system, for example for using too much memory, is not a crash. On Android, an `OutOfMemoryError` that leaves no memory to write the record is not reported. Crashes wait for the next start however long it takes; from then on they are sent like other logs, for up to 18 hours. They are part of what is stored [offline](../core/privacy-and-offline.md#offline), so turning `diskBuffering` off also turns them off. If you stop listing `CrashInstrumentation` and `AnrInstrumentation`, stored crashes are deleted.

It runs next to Sentry and Firebase Crashlytics: each gets its own report.

To chart how many sessions end without a crash, use [this query](../queries.md#share-of-sessions-without-a-crash).

## C and C++ crashes on Android

These reports come from Android itself, which records why an app closed. Android 12 and later also keep the stack. Android 11 doesn't, so the record has only the signal and the time. Android keeps a limited number of reports for all apps on the device, so a crash can also arrive without its stack on newer versions.

The stack lists addresses. To turn them into function names and line numbers, save `exception.stacktrace` (or `exception.stacktrace.original`, if your Collector [symbolicates](../readable-stack-traces.md) JS errors) to a file and run [`ndk-stack`](https://developer.android.com/ndk/guides/ndk-stack) from the Android NDK, with the libraries of that build before they were stripped:

```sh
ndk-stack -sym android/app/build/intermediates/merged_native_libs/release/mergeReleaseNativeLibs/out/lib/arm64-v8a -i crash.txt
```

Keep that folder for every version you release; the `ABI` line in the stack says which subfolder of `lib` to use: `arm64-v8a` for `arm64`, `armeabi-v7a` for `arm32`. React Native and Hermes are published without these symbols, so their frames show only the function names Android could read.

## Built on

- **Android:** the [crash instrumentation](https://github.com/open-telemetry/opentelemetry-android/tree/main/instrumentation/crash) of opentelemetry-android
- **iOS:** the [crash instrumentation](https://github.com/open-telemetry/opentelemetry-swift/tree/main/Sources/Instrumentation/Crash) of opentelemetry-swift, which uses [KSCrash](https://github.com/kstenerud/KSCrash)
