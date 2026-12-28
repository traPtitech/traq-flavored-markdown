# markdown-commonmark-contracts

Defines the 17 CommonMark node types, their `NodeData` validation, serde
representations, and `WireTypeKey` metadata. It does not depend on parser,
renderer, or codec implementations.

The `feature_catalog!` macro groups payloads and stable wire keys under
`Core` and `Html`. `node_catalog!` exposes the payload list for contract export.
A distribution registers the types it ships, for example
`codec.register::<Heading>()?`.

`declarations()` returns the shared CommonMark plugin identities.
`declarations().syntax_exports()` lists the selectable syntax plugins.
The [syntax crate](../syntax/README.md) uses `syntax_features!` to expose
individual features that share the `Core` payloads. For example, the
`commonmark/heading` plugin produces the `Heading` node from `Core`.
The shared `commonmark/references` provider is internal to link and image syntax.
