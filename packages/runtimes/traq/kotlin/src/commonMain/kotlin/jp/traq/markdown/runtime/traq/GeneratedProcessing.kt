// Generated from Rust contracts. Do not edit.
@file:kotlinx.serialization.UseSerializers(jp.traq.markdown.sdk.SnapshotListSerializer::class)
package jp.traq.markdown.runtime.traq

import jp.traq.markdown.core.SnapshotList
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class MessageExtraction(
    val attachments: SnapshotList<String>,
    val citations: SnapshotList<String>,
    val messageMarkdown: String,
    val references: References,
)

@Serializable
data class EmbeddedInfo(
    val id: String,
    val raw: String,
    val type: EmbeddedKind,
)

@Serializable
enum class EmbeddedKind {
    @SerialName("user") USER,
    @SerialName("group") GROUP,
    @SerialName("channel") CHANNEL,
    @SerialName("file") FILE,
    @SerialName("message") MESSAGE,
}

@Serializable
data class References(
    val channelLinks: SnapshotList<String>,
    val embeddings: SnapshotList<EmbeddedInfo>,
    val groupMentions: SnapshotList<String>,
    val mentions: SnapshotList<String>,
)

@Serializable
internal data class MessageExtractorOptions(
    val origin: String = "",
)

@Serializable
internal data class ParserOptions(
    val document: DocumentOutput,
    val jobs: SnapshotList<DocumentProjection>,
)

@Serializable
internal enum class DocumentOutput {
    @SerialName("omit") OMIT,
    @SerialName("plain") PLAIN,
    @SerialName("withSyntax") WITH_SYNTAX,
}

@Serializable
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@kotlinx.serialization.json.JsonClassDiscriminator("kind")
internal sealed interface DocumentProjection {
    @Serializable
    @SerialName("extract")
    data class Extract(
        val options: MessageExtractorOptions,
    ) : DocumentProjection

    @Serializable
    @SerialName("plainText")
    data class PlainText(
        val options: PlainTextRendererOptions,
    ) : DocumentProjection

    @Serializable
    @SerialName("planReferenceEmbedding")
    data object PlanReferenceEmbedding : DocumentProjection

    @Serializable
    @SerialName("unembedReferences")
    data object UnembedReferences : DocumentProjection
}

@Serializable
internal data class PlainTextRendererOptions(
    val attachmentLabel: String? = null,
    val citationLabel: String? = null,
    val lineBreaks: WhitespacePolicy? = null,
    val origin: String = "",
    val spoilers: SpoilerPolicy = SpoilerPolicy.MASK,
    val whitespace: WhitespacePolicy = WhitespacePolicy.COLLAPSE,
)

@Serializable
enum class SpoilerPolicy {
    @SerialName("mask") MASK,
    @SerialName("reveal") REVEAL,
}

@Serializable
enum class WhitespacePolicy {
    @SerialName("preserve") PRESERVE,
    @SerialName("collapse") COLLAPSE,
}

@Serializable
internal data class ProcessorOptions(
    val jobs: SnapshotList<DocumentProjection>,
)

@Serializable
internal data class WireReferenceEmbeddingPlan(
    val targets: SnapshotList<WireReferenceEmbeddingTarget>,
)

@Serializable
internal data class WireReferenceEmbeddingPrefix(
    val count: Int,
    val end: Long,
    val kinds: SnapshotList<WireReferenceKind>,
    val name: String,
) {
    init {
        require(count >= 1 && count <= 32)
        require(end >= 0 && end <= 4294967295)
        require(kinds.size >= 1)
        require(kinds.size <= 2)
    }
}

@Serializable
internal data class WireReferenceEmbeddingTarget(
    val prefixes: SnapshotList<WireReferenceEmbeddingPrefix>,
    val raw: String,
    val start: Long,
) {
    init {
        require(prefixes.size >= 1)
        require(prefixes.size <= 32)
        require(start >= 0 && start <= 4294967295)
    }
}

@Serializable
internal enum class WireReferenceKind {
    @SerialName("user") USER,
    @SerialName("group") GROUP,
    @SerialName("channel") CHANNEL,
}
