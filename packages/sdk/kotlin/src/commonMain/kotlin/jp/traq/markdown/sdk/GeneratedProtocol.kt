// Generated from Rust contracts. Do not edit.
@file:kotlinx.serialization.UseSerializers(SpanSerializer::class)
package jp.traq.markdown.sdk

import jp.traq.markdown.core.Span
import kotlin.jvm.JvmInline
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class GrammarCatalog(
    val groups: kotlin.collections.List<GroupSpec>,
    val orders: kotlin.collections.List<String>,
    val pluginExports: kotlin.collections.List<PluginExport>,
    val plugins: kotlin.collections.List<PluginSpec>,
    val rules: kotlin.collections.List<RuleSpec>,
)

@Serializable
@JvmInline
value class CatalogGroupIndex(val value: Long) {
    init {
        require(value in 0..0xffffffffL)
    }
}

@Serializable
@JvmInline
value class CatalogPluginIndex(val value: Long) {
    init {
        require(value in 0..0xffffffffL)
    }
}

@Serializable
@JvmInline
value class CatalogRuleIndex(val value: Long) {
    init {
        require(value in 0..0xffffffffL)
    }
}

@Serializable
data class GroupSpec(
    val name: String,
    val parent: CatalogGroupIndex? = null,
)

@Serializable
enum class ParsePhase {
    @SerialName("block") BLOCK,
    @SerialName("inline") INLINE,
    @SerialName("text") TEXT,
}

@Serializable
data class PluginExport(
    val group: String,
    val id: CatalogPluginIndex,
    val member: String,
    val variants: kotlin.collections.List<String>,
)

@Serializable
data class PluginSpec(
    val blockPolicy: CatalogPluginIndex? = null,
    val group: CatalogGroupIndex? = null,
    val name: String,
    val rules: kotlin.collections.List<CatalogRuleIndex>,
    val textProvider: CatalogPluginIndex? = null,
)

@Serializable
data class RuleSpec(
    val name: String?,
    val phase: ParsePhase,
)

@Serializable
internal data class GrammarConfiguration(
    val order: String,
    val plugins: kotlin.collections.List<PluginSelection>,
)

@Serializable
internal data class PluginSelection(
    val plugin: String,
    val variant: String? = null,
)

@Serializable
internal data class SyntaxRecords(
    val detached: kotlin.collections.List<SyntaxMarker>,
    val nodes: kotlin.collections.List<SourceSyntax?>,
)

@Serializable
data class SourceSyntax(
    val content: kotlin.collections.List<Span>,
    val markers: kotlin.collections.List<SyntaxMarker>,
)

@Serializable
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@kotlinx.serialization.json.JsonClassDiscriminator("kind")
sealed interface SyntaxMarker {
    val spans: kotlin.collections.List<Span>

    @Serializable
    @SerialName("open")
    data class Open(
        override val spans: kotlin.collections.List<Span>,
    ) : SyntaxMarker

    @Serializable
    @SerialName("close")
    data class Close(
        override val spans: kotlin.collections.List<Span>,
    ) : SyntaxMarker

    @Serializable
    @SerialName("prefix")
    data class Prefix(
        val columns: Long,
        override val spans: kotlin.collections.List<Span>,
        val text: String,
    ) : SyntaxMarker {
        init {
            require(columns >= 0 && columns <= 4294967295)
        }
    }

    @Serializable
    @SerialName("info")
    data class Info(
        override val spans: kotlin.collections.List<Span>,
    ) : SyntaxMarker

    @Serializable
    @SerialName("separator")
    data class Separator(
        override val spans: kotlin.collections.List<Span>,
    ) : SyntaxMarker

    @Serializable
    @SerialName("definition")
    data class Definition(
        override val spans: kotlin.collections.List<Span>,
    ) : SyntaxMarker
}

@Serializable
data class MarkdownError(
    val actual: Long? = null,
    val code: ErrorCode,
    val limit: Long? = null,
    val message: String,
    val nodePath: kotlin.collections.List<Long>? = null,
    val offset: Long? = null,
    val path: String? = null,
    val payloadType: String? = null,
    val phase: ParsePhase? = null,
    val resource: String? = null,
    val rule: String? = null,
    val span: Span? = null,
) {
    init {
        actual?.let {
            require(it >= 0 && it <= 4294967295)
        }
        limit?.let {
            require(it >= 0 && it <= 4294967295)
        }
        nodePath?.let {
            it.forEach {
                require(it >= 0 && it <= 4294967295)
            }
        }
        offset?.let {
            require(it >= 0 && it <= 4294967295)
        }
    }
}

@Serializable
enum class ErrorCode {
    @SerialName("invalid_utf8") INVALID_UTF8,
    @SerialName("invalid_request") INVALID_REQUEST,
    @SerialName("invalid_grammar") INVALID_GRAMMAR,
    @SerialName("invalid_rule_output") INVALID_RULE_OUTPUT,
    @SerialName("invalid_edit") INVALID_EDIT,
    @SerialName("invalid_document") INVALID_DOCUMENT,
    @SerialName("missing_syntax") MISSING_SYNTAX,
    @SerialName("invalid_mode") INVALID_MODE,
    @SerialName("not_configured") NOT_CONFIGURED,
    @SerialName("resource_limit") RESOURCE_LIMIT,
    @SerialName("internal_error") INTERNAL_ERROR,
}

@Serializable
internal data class WireErrorSpan(
    val end: Long,
    val start: Long,
) {
    init {
        require(end >= 0 && end <= 4294967295)
        require(start >= 0 && start <= 4294967295)
    }
}
