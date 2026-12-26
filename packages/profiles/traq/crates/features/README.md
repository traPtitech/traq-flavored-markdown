# traq-markdown-features

This SDK assembly layer selects plugin-owned feature contracts and joins them
with exported SDK members and syntax factories. Each plugin owns one grouped
payload catalog, used for wire registrations and typed feature contracts.
Adding a payload does not require another list in the SDK.

`GrammarProfile` selects a recipe and its rule order. The CommonMark profile
owns its catalog. The traQ catalog adds the individual CommonMark syntax
plugins to the [feature table](src/table.rs) exports. These plugins share
the core node contracts. The catalog exposes both named orders and the
variants supported by each plugin. `TextProfile` selects the features that
supply plain-text rendering.

The default build depends on definitions and payload contract crates. Enable
`syntax` for grammar assembly or `text` for plain-text assembly.

`GrammarProfile::grammar_builder()` assembles syntax. Processing presets retain
application-specific link and reference overrides. Both native grammar presets
reuse `commonmark_syntax()`, keeping shared rule identities consistent with the
exported catalog. Coverage tests reject missing or duplicate payload bindings.
