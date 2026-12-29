# markdown-grammar

Profiles register syntax plugins, variants, and named rule orders with a
`CatalogBuilder`. Register them in any order, using the registration returned by
`export_plugin` to attach variants with `registration.variant(name, syntax)`. Call `build()` to check cross-references
and share the resulting read-only `Catalog` across selections.

Import `markdown_parser::grammar::RuleId` for typed public IDs. A rule registered with
`RuleId::new("app/badges", "badge")` belongs to the `app/badges` export.
Each phase stores typed IDs in precedence order. Variants share the same
public rule IDs, phases, block fallback, and providers. Numeric indices in
metadata (`CatalogRuleIndex`, `CatalogPluginIndex`, `CatalogGroupIndex`) are
local to one catalog. The builder assigns them in public export order, followed
by shared providers, so registration order leaves the wire contract unchanged.

Use `RuleOrder::default()` and edit each phase through `block()`, `inline()`
or `text()`. Each accepts matching rule IDs for `append`, `before` and
`move_before`. A failed edit leaves the original order intact.

Use `Grammar::of(order, plugins)` to create an immutable grammar. Repeated
selections of the same plugin keep an explicit variant. Conflicting explicit
variants report the index of the conflicting selection. Use `with`, `without`
and `with_order` to derive independent grammars from a shared base.
`with_order` returns a result and `Plugin::with_variant` returns an option.
Both require nonempty names.

`grammar.configuration()` exposes the resulting `GrammarConfiguration` with
keys sorted by UTF-16 code unit order. Hosts decoding a request validate the original array
directly so that limits and diagnostics refer to the caller's input.

The catalog expands each plugin's `require` declarations before applying the
profile order. A shared provider contributes its own rule IDs and appears in
the plugin metadata. Only explicit exports are selectable by name.

`grammar.builder(&catalog)` resolves the selection against the
registered implementations. It keeps the requested order within each phase
and checks that every selected rule has a position.
`grammar.compile(&catalog)` additionally builds the dispatch tables
used by [markdown-parser](../parser/README.md).

The [traQ profile](../../../profiles/traq/crates/grammar/src/presets.rs)
defines the available selections. The [SDK](../../../sdk/docs/implementation.md)
describes their portable representation.
