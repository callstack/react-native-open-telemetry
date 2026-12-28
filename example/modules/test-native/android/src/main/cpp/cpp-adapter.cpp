#include <jni.h>
#include <fbjni/fbjni.h>
#include <stdexcept>
#include <thread>
#include "TestNativeOnLoad.hpp"

JNIEXPORT jint JNICALL JNI_OnLoad(JavaVM* vm, void*) {
  return facebook::jni::initialize(vm, []() {
    margelo::nitro::callstack::testnative::registerAllNatives();
  });
}

extern "C" JNIEXPORT void JNICALL
Java_com_margelo_nitro_callstack_testnative_HybridTestNative_crashInCpp(JNIEnv*, jobject) {
  std::thread([] { throw std::runtime_error("crash"); }).join();
}
