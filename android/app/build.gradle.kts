import com.android.build.api.artifact.SingleArtifact
import org.gradle.api.DefaultTask
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.tasks.InputFile
import org.gradle.api.tasks.OutputFile
import org.gradle.api.tasks.TaskAction

plugins {
    id("com.android.application")
}

val parityDebugKeystore = providers.environmentVariable("BEANHOUSE_DEBUG_KEYSTORE")
    .orElse(providers.environmentVariable("BEAMTV_DEBUG_KEYSTORE"))

abstract class LegacyManifestShapeTask : DefaultTask() {
    @get:InputFile
    abstract val mergedManifest: RegularFileProperty

    @get:InputFile
    abstract val legacyManifest: RegularFileProperty

    @get:OutputFile
    abstract val outputManifest: RegularFileProperty

    @TaskAction
    fun restoreLegacyShape() {
        val merged = mergedManifest.get().asFile.readText()
        check("android:extractNativeLibs=\"true\"" in merged) {
            "AGP no longer injects the expected legacy native-library packaging mode; review the parity transform."
        }
        check("android:debuggable" !in merged) {
            "The Gradle parity manifest must not make the application debuggable."
        }

        val legacy = legacyManifest.get().asFile.readText()
        check("package=\"com.beanhouse.sender\"" in legacy)
        check("android:versionCode=\"20\"" in legacy)
        check("android:versionName=\"0.7.0\"" in legacy)
        check("android:minSdkVersion=\"23\"" in legacy)
        check("android:targetSdkVersion=\"28\"" in legacy)

        val packaged = legacy
            .replaceFirst(
                "android:targetSdkVersion=\"28\"",
                "android:targetSdkVersion=\"36\""
            )
            .replaceFirst(
                "  <uses-permission android:name=\"android.permission.FOREGROUND_SERVICE\"/>",
                "  <uses-permission android:name=\"android.permission.FOREGROUND_SERVICE\"/>\n" +
                    "  <uses-permission android:name=\"android.permission.FOREGROUND_SERVICE_SPECIAL_USE\"/>"
            )
            .replaceFirst(
                "    <service android:name=\".TransferService\" android:exported=\"false\"/>",
                "    <service android:name=\".TransferService\" android:exported=\"false\" android:foregroundServiceType=\"specialUse\">\n" +
                    "      <property android:name=\"android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE\" " +
                    "android:value=\"Maintains a user-visible private LAN bridge and phone media library for BeanHouse TV\"/>\n" +
                    "    </service>"
            )
            .replaceFirst(
            "<manifest ",
            "<manifest platformBuildVersionCode=\"36\" platformBuildVersionName=\"16\" "
            )
        outputManifest.get().asFile.apply {
            parentFile.mkdirs()
            writeText(packaged)
        }
    }
}

android {
    namespace = "com.beanhouse.sender"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.beanhouse.sender"
        minSdk = 23
        targetSdk = 36
        versionCode = 20
        versionName = "0.7.0"
    }

    signingConfigs {
        getByName("debug") {
            parityDebugKeystore.orNull?.let {
                storeFile = file(it)
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
            enableV4Signing = false
        }
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("debug")
            isDebuggable = false
            vcsInfo.include = false
        }
        getByName("release") {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }

    sourceSets {
        getByName("main") {
            manifest.srcFile("../AndroidManifest.xml")
            java.setSrcDirs(listOf("../src"))
            res.setSrcDirs(listOf("../res"))
        }
    }

    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
        resources {
            excludes += "META-INF/com/android/build/gradle/app-metadata.properties"
            excludes += "META-INF/version-control-info.textproto"
        }
    }

    androidResources {
        additionalParameters += listOf(
            "--stable-ids",
            file("legacy-stable-ids.txt").absolutePath
        )
    }

    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }

    lint {
        abortOnError = true
        checkReleaseBuilds = false
        // Each target-SDK step is promoted only after its own physical-device gate.
        // The source manifest intentionally remains target 28 for the retained
        // legacy build; Gradle and packaged-APK targets are verified separately.
        disable += "ExpiredTargetSdkVersion"
    }
}

androidComponents {
    onVariants(selector().withBuildType("debug")) { variant ->
        val restoreLegacyManifest = tasks.register<LegacyManifestShapeTask>(
            "restore${variant.name.replaceFirstChar(Char::uppercase)}LegacyManifestShape"
        ) {
            legacyManifest.set(layout.projectDirectory.file("../AndroidManifest.xml"))
        }
        variant.artifacts.use(restoreLegacyManifest)
            .wiredWithFiles(
                LegacyManifestShapeTask::mergedManifest,
                LegacyManifestShapeTask::outputManifest
            )
            .toTransform(SingleArtifact.MERGED_MANIFEST)
    }
}
