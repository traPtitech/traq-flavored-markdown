// Generated from Rust spoiler delimiters. Do not edit.
package jp.traq.markdown.plugins.traq

enum class SpoilerDelimiter(internal val variant: String) {
    BANG("bang"),
}

data class SpoilerOptions(val delimiter: SpoilerDelimiter? = null)
