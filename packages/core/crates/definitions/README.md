# markdown-definitions

Shared plugin declarations and node-type metadata for parser and renderer
implementations. This crate does not depend on parser, renderer, AST, or serde;
the derive dependency is compile-time only.

`#[node(role = Inline)]` derives a leaf node's structural contract, dynamic-payload
accounting, and payload validation. Use `children = Inline` for allowed child
roles, `child_type = Item, nonempty` for typed children, or `structure = function`
for an explicit Rust structural contract. `#[payload]` derives field accounting
and validation for nested structs and enums. Syntax plugins can import the
attributes through [`markdown_parser::nodes`](../parser/README.md). For a standalone
node library, depend on `markdown-definitions` and `markdown-ast` directly.
The macros resolve Cargo aliases for both entry points.
Generic node types can declare `child_type = T`; each concrete instantiation
accepts the corresponding concrete child type, and the derive adds the required
`T: NodeData` bound.

Use `#[constrained(range(min = 1, max = 6))]` on a concrete newtype such as
`pub struct HeadingLevel(u8);` to enforce bounds at construction. Keep its field
private and construct values with `HeadingLevel::try_from(level)`. The macro
generates serde implementations, which require a direct serde dependency
with derive support. Deserialization uses the same constructor. Serialization
and the inline schema preserve the inner wire type. Use `as_inner()` to borrow
the value or `into_inner()` to consume it.

Field attributes `#[constraint(range(min = 1, max = 6))]` and
`#[constraint(length(max = 5))]` generate both native checks and Schemars metadata
under the consumer's `contracts` feature. Bounds use Rust expressions of the
field's type, including floating-point bounds for floating-point fields.
Length constraints count Unicode scalar values in strings and elements in
vectors or arrays. Floating-point fields must be finite even without a range
constraint, matching their JSON number contract.
Nested strings, options, vectors, arrays, and boxes participate in logical
dynamic-payload accounting and validation automatically. Custom payload field
types implement `markdown_ast::PayloadFields::dynamic_payload_bytes`. Accounting
includes string contents and populated collection storage, excluding spare
capacity and allocation overhead; it is not an allocator memory limit.
Handwritten `NodeData` implementations remain available for invariants outside
these basic constraints and must explicitly declare their structural contract.

The `handlers` module supplies the registration snapshots shared by renderers
and extractors. It manages atomic add, replace, and remove operations plus
handler type and display-name collisions. Each consumer owns invocation and tree
traversal.

```rust
use markdown_definitions::WireTypeKey;
use markdown_definitions::PluginDeclaration;

#[derive(WireTypeKey)]
#[wire_type(key = "example.issue")]
struct Issue { number: u32 }

let generic = PluginDeclaration::group("Generic");
let github = generic.group("GitHub");
let links = github.plugin("Links");
assert_eq!(links.name(), "Links");
assert_eq!(links.namespace(), Some(&github));
assert_eq!(github.parent(), Some(&generic));
```

## Plugin declarations

`PluginDeclaration` and `PluginGroup` require a display name. Identity is instance-based:
two declarations with the same name are distinct. Parents are shared internally,
so child declarations retain their hierarchy after local parent variables leave
scope. Names are descriptive only; they do not form IDs or transport keys.

Builders call `validate_names(plugins)` to reject duplicated sibling names in a
shared declaration or ancestor group. Same names under different parents are
valid. A slash has no special hierarchy meaning. Builders remain responsible for
rule, handler-type, and implementation-instance collisions.

## `WireTypeKey`

`#[derive(WireTypeKey)]` requires an explicit `#[wire_type(key = "vendor.node")]`.
For a plugin with several payloads, its contract catalog assigns the keys and
implements `WireTypeKey` from one list. Generic type and const arguments are
included in a derived key; generic arguments must also be `WireTypeKey`.

Wire keys stay stable across Rust module and type renames. Codec registration
rejects key collisions, while matching keys alone do not guarantee compatible
payload semantics. Implement `NodeData`, `WireTypeKey`, and serde traits to use a
type in a native AST and register it with a codec.
