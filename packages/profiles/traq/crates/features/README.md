# traq-markdown-features

This SDK assembly layer selects plugin-owned feature contracts and joins them
with exported SDK members and syntax factories. Each plugin owns one grouped
payload catalog, used for wire registrations and typed feature contracts.
Adding a payload does not require another list in the SDK.

The [syntax profile](src/profiles.rs) exports `minimal()` for the CommonMark
core and `v1()` for traQ messages. Both use the `traq/v1` rule order, derived
from the [standard order](../../../standard/crates/features/src/lib.rs).
`GrammarProfile::Commonmark.selection()` returns the full
[`commonmark()` grammar](../../../commonmark/crates/features/src/lib.rs)
under the `commonmark` order.

`syntax_catalog()` combines the [feature table](src/registry.rs) with individual
CommonMark syntax plugins that share the core node contracts. It registers
both orders and the supported plugin variants. `TextProfile` selects the
features that supply plain-text rendering.

The default build depends on definitions and payload contract crates. Enable
`syntax` for grammar assembly or `text` for plain-text assembly. The `contracts`
feature enables the [recipe exporter](src/bin/export-traq-recipes.rs) for
TypeScript, Go and Kotlin bindings.

`GrammarProfile::grammar_builder()` assembles syntax. Processing presets retain
application-specific link and reference overrides. Both native grammar presets
reuse `commonmark_syntax()`, keeping shared rule identities consistent with the
exported catalog. Coverage tests reject missing or duplicate payload bindings.
