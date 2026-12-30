# App freezes

With `AnrInstrumentation`, a main thread that is stuck for 5 seconds is reported as one `device.anr` log record with the severity `ERROR`. Like crashes, it needs a `logs` url and `diskBuffering`. It has the session and resource of the launch that froze. List it [where the SDK starts](README.md#where-to-list-them): in native code if you start it there, otherwise in JS.

![The main thread is stuck for 8 seconds. iOS records it after 5 seconds and sends it right away. Android records it 5 seconds after an unanswered touch and sends it on the next launch](../images/app-freezes.svg)

| | Android 11 and later | iOS |
| --- | --- | --- |
| Reported when | Android gets no answer to input for 5 seconds, such as a touch, a key press or a window that gains focus, and says that the app isn't responding. Android 11 to 13 don't tell why, so a visible app whose service or broadcast receiver takes too long is reported there too | the main thread is stuck for 5 seconds, touched or not |
| Exported | the next time the app starts | right away, or on the next start if the app is closed first |
| `exception.type` | `anr` | `anr` |
| `exception.message` | Android's reason: `Input dispatching timed out (… Waited 5001ms for MotionEvent)`. Android 11 to 13 don't pass it on, so it is missing there | `Hang detected at MyApp + 3950136`: the first frame that isn't in an iOS library, so it can also name a framework inside your app, such as `React` |
| `exception.stacktrace` | what the main thread was doing after 5 seconds, as Android writes it; if you shrink your app with R8, retrace it with your `mapping.txt` | what the main thread was doing after 5 seconds; its frames are addresses, so symbolicate it with your app's dSYMs, whose UUIDs are listed under `Binary Images` |
| Time of the record | when Android saved the stack | when the freeze began |
| `process.pid` | the process that froze | |

A freeze that lasts longer is still one record, and it is reported whether the app recovers or is closed. On Android, a launch that freezes more than once gives one record, because Android keeps one stack per launch, and a launch that later ends with a [C or C++ crash](crashes.md#c-and-c-crashes-on-android) gives only the crash.

Not reported: freezes on Android 8 to 10, freezes in the background, freezes while a debugger is attached (on Android, in any debuggable build), and a busy JS thread, because the main thread still reacts.

## Built on

- **Android:** the system's own [exit reports](https://developer.android.com/reference/android/app/ApplicationExitInfo)
- **iOS:** [KSCrash](https://github.com/kstenerud/KSCrash), which opentelemetry-swift also uses for crashes
