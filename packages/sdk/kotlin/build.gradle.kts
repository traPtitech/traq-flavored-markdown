plugins {
    alias(libs.plugins.ktlint)
    alias(libs.plugins.kotlin.multiplatform)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.android.kotlin.multiplatform.library)
}

val generateContractFixtures =
    tasks.register<Exec>("generateContractFixtures") {
        val contracts = rootProject.file("tools/contracts")
        val output = layout.buildDirectory.dir("generated/contractFixtures")

        inputs.file(rootProject.file("tests/fixtures/contract-schema.json"))
        inputs.files(
            fileTree(contracts) {
                include(
                    "emitters/**/*.ts",
                    "model/**/*.ts",
                    "tests/fixtures.ts",
                    "tests/conformance.ts",
                    "tests/document-format.ts",
                    "tests/kotlin-fixtures.ts",
                )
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

tasks.named<ProcessResources>("jvmTestProcessResources") {
    from(rootProject.file("tests/fixtures/contract-bindings.json"))
    from(rootProject.file("tests/fixtures/contract-schema.json"))
}
