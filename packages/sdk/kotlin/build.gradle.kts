plugins {
    alias(libs.plugins.ktlint)
    alias(libs.plugins.kotlin.multiplatform)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.android.kotlin.multiplatform.library)
}

val generateContractFixtures by tasks.registering(Exec::class) {
    val contracts = rootProject.file("tools/contracts")
    val output = layout.buildDirectory.dir("generated/contractFixtures")

    inputs.files(
        fileTree(contracts) {
            include("emitters/**/*.ts", "model/**/*.ts", "tests/fixtures.ts", "tests/kotlin-fixtures.ts")
        },
    )
    outputs.dir(output)
    commandLine("node", contracts.resolve("tests/kotlin-fixtures.ts"), output.get().asFile)
}

kotlin {
    iosArm64()
    iosSimulatorArm64()

    compilerOptions.optIn.add("jp.traq.markdown.sdk.spi.RuntimeImplementationApi")

    sourceSets.jvmTest {
        kotlin.srcDir(generateContractFixtures)
    }

    sourceSets.commonMain.dependencies {
        api(project(":core"))
        api(libs.kotlinx.serialization.json)
        implementation(libs.kotlinx.atomicfu)
    }
}
