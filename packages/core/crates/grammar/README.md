# markdown-grammar

Profiles register syntax plugins, variants, and named rule orders with a
`CatalogBuilder`. Register them in any order, using the ID returned by
`export_plugin` to attach variants. Call `build()` to check cross-references
and share the resulting read-only `Catalog` across selections.

Each exported rule has a typed public ID. For example, a rule registered with
`RuleId::new("app/badges", "badge")` belongs to the `app/badges` export.
Its position is the path `app/badges/badge` in its phase's order. Variants
share the same public rule IDs, phases, block fallback, and providers. Numeric
handles belong to one catalog and serve as local references.

A `GrammarConfiguration` selects an order and plugins by name.
The catalog expands each plugin's `require` declarations before applying the
profile order. A shared provider contributes its own rule IDs and appears in
the plugin metadata. Only explicit exports are selectable by name.

`configuration.builder(&catalog)` resolves the selection against the
registered implementations. It keeps the requested order within each phase
and checks that every selected rule has a position.
`configuration.compile(&catalog)` additionally builds the dispatch tables
used by [markdown-parser](../parser/README.md).

The [traQ profile](../../../profiles/traq/crates/features/src/profiles.rs)
defines the available selections. The [SDK](../../../sdk/docs/implementation.md)
describes their portable representation.
