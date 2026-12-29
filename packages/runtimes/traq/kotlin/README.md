# traQ Markdown for Kotlin Multiplatform

The `:runtime-traq` module provides parsing, syntax markers, extraction,
plain-text rendering and reference processing through the
[native C ABI](../include/traq_markdown.h).

## Use from another project

Include the repository as a Gradle composite in `settings.gradle.kts`.
Use the path to your checkout.

```kotlin
includeBuild("../traq-flavored-markdown")
```

Choose one dependency in `commonMain`. Each includes the modules it needs.

| Gradle module under `jp.traq.markdown`                                     | Use                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------ |
| [`core`](../../../core/README.md#kotlin-multiplatform)                     | Generic document model, source edits and validation    |
| `plugin-commonmark`, `plugin-extensions`, `plugin-traq`                    | Typed nodes, schema and syntax plugin selections       |
| [`profile-traq`](../../../profiles/traq/README.md)                         | All three plugins, combined traQ schema and v1 grammar |
| [`sdk`](../../../sdk/docs/implementation.md#implementing-a-kotlin-runtime) | Parser API, grammar values and SPI for runtime authors |
| `runtime-traq`                                                             | The SDK, traQ profile and native backend               |

Only `runtime-traq` needs the Rust library. To parse Markdown, use the following.

```kotlin
kotlin {
    sourceSets.commonMain.dependencies {
        implementation("jp.traq.markdown:runtime-traq")
    }
}
```

## Process messages

Compile a grammar once and select the outputs you need. This example
prepares a single parser for the batch. Each call to `parse` computes
the plain text and attachment IDs from the same document.

```kotlin
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.Origin
import jp.traq.markdown.runtime.traq.extractMessage
import jp.traq.markdown.runtime.traq.plainText
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.combine

data class Preview(val text: String, val attachments: List<String>)

fun previews(sources: List<String>, baseUrl: String): List<Preview> =
    withRuntime { runtime ->
        val origin = Origin(baseUrl)
        val grammar = runtime.compile(v1)
        val text = plainText(origin)
        val attachments = extractMessage(origin).map { it.attachments }
        val parser = grammar.withOutput(combine(text, attachments, ::Preview))
        sources.map(parser::parse)
    }
```

Run the [Kotlin examples](../../../../examples/traq/README.md) with
`./gradlew -q :examples:jvmRun` from the repository root.

### Choose outputs

`grammar.withOutput(output)` returns a `Parser<T>`. Both `parse(source)`
and `parseInline(source)` return the selected type `T`. Use `parseInline`
for fragments such as a message title. Import `ast` and `combine` from
`jp.traq.markdown.sdk` and `references` from `jp.traq.markdown.runtime.traq`.

| Output                        | Result                                                                     |
| ----------------------------- | -------------------------------------------------------------------------- |
| `ast`                         | A read-only `Document`                                                     |
| `ast.withSyntax()`            | A `SyntaxDocument` with source markers                                     |
| `plainText(origin)`           | Plain text as a `String`                                                   |
| `extractMessage(origin)`      | A `MessageExtraction` with Markdown, references, attachments and citations |
| `references.embeddingPlan`    | A `ReferenceEmbeddingPlan` for resolving names                             |
| `references.unembeddedSource` | Markdown with the original reference labels                                |

Use `Origin(baseUrl)` to recognize links to your traQ instance. Omit
`origin` for the default. The extractor's `messageMarkdown` retains
Markdown formatting. Use `plainText(lineBreaks = WhitespacePolicy.PRESERVE)`
to keep line breaks while collapsing spaces. See
[plain-text options](../../../../docs/public-api.md#render-plain-text)
for spoiler visibility and attachment and citation labels.

Use `output.map { ... }` to transform a result. Combine two outputs with
`combine(a, b, ::Pair)` or a constructor such as `::Preview`. You can nest
combinations and use different renderer settings together. Reusing the
same output in several places evaluates it once per parse or process call. The runtime
transfers a document to Kotlin only when an output depends on `ast`
or `ast.withSyntax()`.

### Resolve references

A plan keeps the original source and can resolve names after the runtime
closes. Return `null` for an unresolved name. The first successful lookup
consumes its range and skips later overlapping candidates.

```kotlin
import jp.traq.markdown.plugins.traq.ReferenceKind
import jp.traq.markdown.profile.traq.v1
import jp.traq.markdown.runtime.traq.references
import jp.traq.markdown.runtime.traq.withRuntime

fun embed(source: String, lookupId: (ReferenceKind, String) -> String?): String {
    val plan = withRuntime { runtime ->
        runtime.compile(v1).withOutput(references.embeddingPlan).parse(source)
    }

    return plan.apply(lookupId)
}
```

## Select a grammar

The traQ profile exports three immutable grammars. Start from `minimal`
to add features to plain text and paragraphs, or from `v1` to customize
traQ messages. Both use the `traq/v1` rule order. Use `commonmark` for
full CommonMark syntax, including HTML, under the `commonmark` order.

```kotlin
import jp.traq.markdown.plugins.extensions.Syntax.MATH
import jp.traq.markdown.plugins.traq.SpoilerDelimiter
import jp.traq.markdown.plugins.traq.SpoilerOptions
import jp.traq.markdown.plugins.traq.Syntax
import jp.traq.markdown.profile.traq.minimal
import jp.traq.markdown.profile.traq.v1

val withoutMath = v1.without(MATH)
val spoiler = Syntax.spoiler(SpoilerOptions(delimiter = SpoilerDelimiter.BANG))
val custom = minimal.with(MATH).with(spoiler)
```

Pass a selection to `runtime.compile(custom)` as in the
[grammar example](../../../../examples/traq/kotlin/src/commonMain/kotlin/03_grammar.kt).
Calling `with(Syntax.spoiler())` preserves an existing delimiter or uses
the default for a new selection. `without(Syntax.spoiler())` removes the
plugin and its settings. Conflicting explicit variants in `grammarOf`
throw `IllegalArgumentException`.

## Process existing documents

A `SyntaxDocument` is a [`Document`](../../../core/README.md#kotlin-multiplatform).
Read its markers with `syntaxFor(node)` and `detachedMarkers`. Spans use UTF-8
byte offsets. Use `document.slice(span)` to read the original source.
Documents remain usable after their runtime closes. A processor keeps the
original tree and sends one frame per call for all native jobs. Pass a
syntax document when the output requires markers. A plain document in that
case raises `MISSING_SYNTAX` before any transformations run.

```kotlin
import jp.traq.markdown.core.Document
import jp.traq.markdown.runtime.traq.Origin
import jp.traq.markdown.runtime.traq.extractMessage
import jp.traq.markdown.runtime.traq.plainText
import jp.traq.markdown.runtime.traq.WhitespacePolicy
import jp.traq.markdown.runtime.traq.withRuntime
import jp.traq.markdown.sdk.combine

fun render(documents: List<Document>, origin: Origin) =
    withRuntime { runtime ->
        val output = combine(plainText(origin, WhitespacePolicy.PRESERVE), extractMessage(origin), ::Pair)
        val processor = runtime.prepare(output)
        documents.map(processor::process)
    }
```

## Manage lifetimes and errors

`withRuntime` closes the runtime on normal return or failure. For a
long-lived service, keep the result of `createRuntime()` and call `close()`
during shutdown. Closing a runtime closes its grammars and processors.
Closing a grammar closes its parsers. You can close a single parser and
continue using others that share its grammar.

Reuse `plainText` and `extractMessage` definitions across parsers, processors
and runtimes. Kotlin transformations run after reply validation, outside
the session lock.

- Core operations such as source edits and document construction throw
  `ValidationError` with the failing path.
- `MarkdownException` reports invalid runtime input, engine errors and
  incompatible documents. For example, an isolated surrogate in Markdown
  or an origin produces `INVALID_UTF8` and retains the original
  `ValidationError` as its cause.
  Inspect `error.code`, `error.path` and `error.span`. When present,
  `error.nodePath` lists zero-based child indices starting at the root.
- `ProtocolException` reports malformed replies or incompatible contracts.
- `IllegalArgumentException` reports invalid combinations.
  `IllegalStateException` reports closed handles.

For `RESOURCE_LIMIT`, inspect `resource` and `limit` on the diagnostic.
`actual` gives the measured usage when available. For `plainText`, `extractMessage`, `compile`,
`withOutput`, `prepare`, `process`, `parse` and `parseInline`, the
`operation` property on `MarkdownException` or `ProtocolException`
identifies the public call. The cause retains any backend operation.

Import `jp.traq.markdown.runtime.traq.capabilities` for the grammar catalog
and resource limits. For the native contract and transfer format, see
[the SDK](../../../sdk/docs/implementation.md#implementing-a-kotlin-runtime) and
[the binary layout](../binary.md).

## Build and test

Use JDK 21 and rustup. Run these commands at the repository root. Gradle
builds `traq-markdown-c-api` with the Cargo `native` profile for the requested
platforms. Generated Kotlin sources are checked in. Run `bun run generate:bindings`
after editing the Rust contracts or the shared grammar configuration.

Use the checked-in Gradle Wrapper. The [version catalog](../../../../gradle/libs.versions.toml)
pins the Kotlin and Android plugins, libraries, JVM target, and Android SDK
and NDK versions for all modules. The Gradle distribution and its checksum
are in [gradle-wrapper.properties](../../../../gradle/wrapper/gradle-wrapper.properties).

Gradle searches `PATH` and then the rustup proxy directory (`$CARGO_HOME/bin`
or `~/.cargo/bin`). This also works when Android Studio starts without your
shell environment. For a nonstandard installation, set
`cargoExecutable=/absolute/path/to/cargo` in your user Gradle properties
or pass `-PcargoExecutable=/absolute/path/to/cargo`.

Android and JVM share a [JNI bridge](src/jniMain/cpp/traq_jni.cpp). Gradle
links the Rust static library into `traq_markdown_jni` for each target.

### JVM

```sh
./gradlew jvmTest :runtime-traq:jvmJar
```

Use a full JDK with JNI headers and a C++17 compiler (Xcode Command Line
Tools on macOS, GCC or Clang on Linux, MSVC in a developer shell on Windows).
The JAR embeds the JNI library for the build host's OS and architecture.
The JVM loader calls `System.load` on an extracted copy. Windows locks loaded
DLLs through JVM shutdown, so the loader reuses a verified copy per SHA-256
digest under `%LOCALAPPDATA%\traq-markdown\native` (falling back to the user
home directory). Independent class loaders in one JVM use numbered copies
of the same DLL, which later runs can reuse. Other platforms use a temporary file.
Build on each platform you ship.

On JDK 24 and later, pass `--enable-native-access=ALL-UNNAMED` to the JVM
when running an application with the runtime JAR on the classpath.
The Gradle example and tests already set this flag.

### Android

Install Android SDK platform 36 and NDK r28c (`28.2.13676358`) with SDK Manager.
Gradle uses the SDK's side-by-side NDK by default. Set `ANDROID_NDK_HOME`
to select another compatible NDK. The runtime AAR contains
`libtraq_markdown_jni.so` for `arm64-v8a` and `x86_64` and targets API 24
or higher. Limit the application's ABI filters to these architectures.

```sh
rustup target add aarch64-linux-android x86_64-linux-android
./gradlew testAndroidHostTest
./gradlew :runtime-traq:bundleAndroidMainAar
./gradlew :runtime-traq:connectedAndroidDeviceTest
```

Host tests run the common suite using the build machine's JNI library.
The last command tests the packaged Android library on a connected device
or emulator.

#### Local unit tests in an Android app

Local unit tests run on the host JVM. The Android runtime calls
`System.loadLibrary("traq_markdown_jni")`, so the app's test JVM needs
the JNI library built for the host. Gradle configures this automatically
for the runtime module's own tests only.

With the [composite build](#use-from-another-project) above, install the
[JVM build prerequisites](#jvm) and add this to the app module's
`build.gradle.kts`:

```kotlin
val markdown = gradle.includedBuild("traq-flavored-markdown")
val hostJni = markdown.projectDir.resolve("packages/runtimes/traq/kotlin/build/jni/jvm")

tasks.withType<Test>().configureEach {
    dependsOn(markdown.task(":runtime-traq:linkJniJvm"))
    inputs.dir(hostJni)
    systemProperty("java.library.path", hostJni.absolutePath)
}
```

Run `./gradlew :app:testDebugUnitTest` from the app's project root.
Instrumented tests use the Android libraries packaged in the AAR.

### iOS

Use an Apple silicon Mac with Xcode and an installed iOS simulator runtime.

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
./gradlew :runtime-traq:compileKotlinIosArm64 iosSimulatorArm64Test
```

Kotlin/Native cinterop reads the C header and embeds the per-target Rust
static library in its interop library for device and simulator builds.
