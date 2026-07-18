plugins {
    id("com.android.application") version "8.10.1" apply false
}

val legacyHostTests by tasks.registering(Exec::class) {
    group = "verification"
    description = "Runs the existing 61 host-test mains through the legacy test gate."
    workingDir = rootDir
    environment("BEANHOUSE_HOST_TESTS_ONLY", "1")
    commandLine("./build-apk.sh")
}

val parityDebugApk by tasks.registering(Exec::class) {
    group = "build"
    description = "Removes AGP-only metadata and re-signs the debug APK with the legacy signature profile."
    dependsOn(":app:assembleDebug")
    workingDir = rootDir
    commandLine("./package-gradle-parity-apk.sh")
    inputs.file(layout.projectDirectory.file("app/build/outputs/apk/debug/app-debug.apk"))
    inputs.file(
        providers.environmentVariable("BEANHOUSE_DEBUG_KEYSTORE")
            .orElse(providers.environmentVariable("BEAMTV_DEBUG_KEYSTORE"))
    )
    outputs.file(layout.projectDirectory.file("app/build/outputs/apk/parity/app-parity-debug.apk"))
}

tasks.register("check") {
    group = "verification"
    dependsOn(legacyHostTests)
}
