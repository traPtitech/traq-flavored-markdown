plugins {
    alias(libs.plugins.ktlint)
    alias(libs.plugins.kotlin.multiplatform)
    alias(libs.plugins.android.kotlin.multiplatform.library)
}

kotlin {
    iosArm64()
    iosSimulatorArm64()

    sourceSets.jvmTest.dependencies {
        implementation(libs.kotlinx.serialization.json)
    }
}

tasks.named<ProcessResources>("jvmTestProcessResources") {
    from(rootProject.file("tests/fixtures/document-limits.json"))
}
