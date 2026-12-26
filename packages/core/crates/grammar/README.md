# markdown-grammar

Profiles register syntax plugins, variants and named rule orders in a
`Catalog`. A `GrammarConfiguration` selects an order and plugins by name.
Numeric handles belong to one catalog and serve as local references.

`configuration.builder(&catalog)` resolves the selection against the
registered implementations. It keeps the requested order within each phase
and checks that every selected rule has a position.
`configuration.compile(&catalog)` additionally builds the dispatch tables
used by [markdown-parser](../parser/README.md).

The [traQ profile](../../../profiles/traq/crates/features/src/profiles.rs)
defines the available selections. The [SDK](../../../sdk/docs/implementation.md)
describes their portable representation.
