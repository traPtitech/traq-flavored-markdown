# Binary document transport

Each TFMB frame carries one immutable Markdown document. The parser, renderer,
extractor and editor use the same zero-based preorder IDs. A node owns the
half-open range from its ID through its exclusive subtree end. Advancing by
one visits the next node in preorder. Advancing to the subtree end skips
all descendants. A node at that position is a sibling if it has the same
parent. Each document has its own ID space.

Frames are transient values for a runtime and bindings built together.
The [Rust frame definition](../../protocol/crates/frame/src/lib.rs) determines
field offsets, sizes, marker tags and payload layout limits. Core, parser
and artifact manifests carry the same ordered declaration to Go, Kotlin and
TypeScript. The contract hash includes this definition and the ordered payload
layouts. The processing service and the artifact exporter share a
[payload layout resolver](../../../tools/contracts/rust/src/layout.rs).
The four-byte tag distinguishes documents, composite replies and JSON envelopes.

## Document frame

All fixed-width integers are unsigned little-endian. The first 16 bytes
describe the sections that follow in table order.

| Offset | Size | Field                                                                              |
| ------ | ---- | ---------------------------------------------------------------------------------- |
| 0      | 4    | ASCII `TFMB`                                                                       |
| 4      | 4    | Node count N, followed after the header by N records of 20 bytes each              |
| 8      | 4    | Payload section length in bytes                                                    |
| 12     | 4    | Original UTF-8 source length in bytes, or `0xffffffff` to reuse the request source |

The total must match the received byte length exactly. Wasm parse replies
reuse the request source. Native replies and projections include it.
A standalone frame for extraction or rendering includes the source.

## Composite reply

Syntax and projection operations return TFMR. The 16-byte header gives
the byte lengths of three consecutive sections. A zero length omits that
section. The header and sections must consume the complete response.

| Offset | Size | Field                           |
| ------ | ---- | ------------------------------- |
| 0      | 4    | ASCII `TFMR`                    |
| 4      | 4    | Complete TFMB document length   |
| 8      | 4    | Binary syntax table length      |
| 12     | 4    | UTF-8 JSON results array length |

Syntax requires the document whose preorder IDs it uses. A syntax-only
request includes both sections. Each projection request returns a results
array in job order, including `[]` for an empty job list. It can request the
document and its syntax in the same parse. A request for native results alone
uses only the last section. Configuration and error replies use UTF-8 JSON
envelopes. The output budget covers the header and all sections together.

### Reference embedding

The `planReferenceEmbedding` result contains `targets` in source order.
Each target stores the UTF-8 byte offset `start`, the longest original spelling
`raw` including its marker, and a list of 1 to 32 `prefixes`. Each entry contains the
exclusive UTF-8 byte offset `end`, the normalized lookup `name`, one or two ordered
reference `kinds` and a `count` from 1 to 32. The first entry spans the entire
spelling. Expanded end offsets decrease strictly within a target.

For each offset from zero through `count - 1`, subtract the offset from
`end` and drop that many trailing ASCII bytes from `name`. Try all kinds
in order before advancing to the next offset. For example, a target
`@AB` at byte zero with `end = 3`, `name = "ab"`, `count = 2` and kinds
`[user, group]` yields user and group lookups for `ab`, then for `a`.

Rust normalizes each prefix separately. It starts a new entry whenever
the kinds change or removing one ASCII byte from both spellings would
give the wrong result. For example, `ΟΣΑ` and `ΟΣ` normalize to `οσα`
and `ος`. Hosts validate the original spelling, all byte boundaries and
the normalized suffixes before invoking the resolver. A successful
lookup consumes its range and skips the remaining alternatives.

### Worked example

For the inline source `**猫**`, a projection that requests the document,
syntax and one plain-text job returns 105 bytes. Each group of four bytes
in the header below is one field.

```text
54 46 4d 52    3f 00 00 00    13 00 00 00    07 00 00 00
TFMR           document 63    syntax 19      results 7
```

The document starts at byte 16. Its own 16-byte TFMB header precedes two
20-byte records and the seven source bytes. The strong node spans `[0, 7)`
and its text child references the source at `[2, 5)`. The syntax table at
byte 79 locates the opening and closing markers at `[0, 2)` and `[5, 7)`.
The last seven bytes at offset 98 encode `["猫"]`. Requesting just the
plain-text result reduces this reply to 23 bytes.

## Records

| Offset | Size | Field                                       |
| ------ | ---- | ------------------------------------------- |
| 0      | 2    | Kind index into the runtime's `layout`      |
| 2      | 2    | Parent ID or `0xffff` for a root            |
| 4      | 2    | Exclusive subtree end                       |
| 6      | 2    | Flags                                       |
| 8      | 4    | Inclusive source byte start                 |
| 12     | 4    | Exclusive source byte end                   |
| 16     | 4    | Byte offset relative to the payload section |

The first payload starts at offset zero. The following record's offset or
the payload section length terminates each payload. Empty payloads share an
offset. Flag zero selects the declared layout. Flag one is valid only for
`commonmark.text` with an empty payload. Its value is the exact UTF-8 slice
of the source. Escapes and entities whose text differs use flag zero.

Check the enclosing subtree, depth and sibling order as each record arrives.
Spans must lie on UTF-8 boundaries inside their parent and siblings must be
disjoint and ordered. Validate typed payloads and child policies before
exposing a document. The bundled runtime limits source to 65,536 bytes,
node count to 16,384, depth to 64 and each ABI message to 1 MiB.
Use the negotiated limits for custom artifacts.

## Payloads

The Rust resolver assigns kind, field and variant indices. The
[host generator](../../../tools/contracts/model/binary.ts) checks the resulting
tables against the node schemas. Use the layout in the loaded runtime's
contract metadata. Adding a kind can shift the indices.

Each catalog holds up to 65,536 kinds with zero-based 16-bit IDs. Kind names
and object field names must be nonempty and unique within their respective
tables. Each enum has at least one value and all values are distinct strings.

A payload layout has at most 32 levels, counting the root as one. Array
elements, nullable values, record fields and choice branches each add a level.
A choice with a literal tag therefore takes at least three levels. Schema
references resolve at the depth of the referring field.

Lengths, counts, variant indices and unsigned integers use canonical unsigned
LEB128 bounded to 32 bits. Strings store a byte length and UTF-8 bytes.
Booleans and presence tags are one byte, zero or one. Floating-point numbers
use finite IEEE 754 binary64 in little-endian order.

- Objects concatenate values in field order. Literal strings are implicit.
- Enums store the variant index. A tagged choice stores the selected index
  followed by the selected object's fields. Each branch has one literal
  field. The field name is shared across branches and the nonempty values
  uniquely identify them.
- Nullable fields store a presence tag and the value when present.
- Arrays store a count followed by each element.

### Rust payload bindings

The processing service binds the plugin catalog to the generated layout once.
A Rust type ID selects a numeric kind for encoding. A kind indexes the matching
typed decoder. Both operations use the same layout exported to the host SDKs.

Use named Serde structs for objects, unit variants for string enums and
internally tagged enums for choices. Emit the tag first. The encoder places
field bytes in contract order even when the Rust declaration order differs.
The decoder borrows the input as it reads fields and charges array lengths
against the document's shared element budget.

## Syntax

Read one presence tag for each node ID. A present entry contains an array
of content spans followed by an array of markers. An array of detached
markers follows the last entry. These include definitions with no AST node.

Spans store absolute start and end byte positions as unsigned LEB128.
Each marker stores a byte tag followed by a span array. Tags zero through
five designate open, close, prefix, info, separator and definition in that
order. A prefix additionally carries the column count and text string.

## Measurements

Run the native release benchmarks from the repository root to compare short
messages, nested formatting and documents with links and stamps. Each case
checks the document round trip before measuring TFMB encoding, TFMB decoding
and TFMR encoding with syntax.

```sh
cargo test --release --locked -p traq-markdown-wasm --test benchmarks -- --ignored --nocapture --test-threads=1
```

### Same-build transport and payload decoding

These historical samples compare the packaged runtime at `830d2ff7` with
the binary transport before the TFMR split on the same 720-node input.

| Metric per call                |  Previous |   Current |
| ------------------------------ | --------: | --------: |
| Go AST                         |   7.49 ms |   5.91 ms |
| Go AST allocated bytes         | 2,050,444 | 1,214,351 |
| Go AST allocations             |    30,704 |    21,023 |
| Go with syntax                 |   8.95 ms |   6.84 ms |
| Go with syntax allocated bytes | 2,138,534 | 1,302,113 |
| Go with syntax allocations     |    33,065 |    23,384 |
| TypeScript AST                 |   2.37 ms |   2.44 ms |
| TypeScript with syntax         |   4.11 ms |   4.01 ms |

Go uses the median of three runs of 50 calls. Generated Go decoders handle
empty objects and single required unconstrained strings directly. Other
payloads use JSON validation. Rust reads inline text directly. TypeScript
skips creating a payload reader for source slices. Alternating both SDKs
in Bun for nine batches of 50 calls after 20 warmups gave small timing
differences in opposite directions. The Wasm module grew by 437 bytes
to 2,468,632 bytes.

### Historical JSON comparison

The test input repeats a heading, quoted emphasis, link, stamp and list
40 times, yielding 2,920 UTF-8 bytes and 720 nodes. The following measurements
are local samples on Windows x64, Intel Core i7-13620H, Bun 1.4.2 and Go 1.26.4.
They compare the previous packaged runtime at `7417f10f` with the binary build at `830d2ff7`.
Initialization and compilation are excluded.

| Measurement                  |        JSON |      Binary |
| ---------------------------- | ----------: | ----------: |
| Wasm module                  | 2,425,749 B | 2,468,195 B |
| Wasm parse reply             |    73,341 B |    16,184 B |
| Wasm parse reply with syntax |   133,595 B |    23,940 B |
| Wasm parse call              |    0.949 ms |    0.684 ms |
| Wasm parse call with syntax  |    1.422 ms |    0.819 ms |
| TypeScript SDK AST           |     3.04 ms |     2.51 ms |
| TypeScript SDK with syntax   |     5.38 ms |     4.14 ms |
| Go SDK AST                   |    20.23 ms |     6.56 ms |
| Go SDK with syntax           |    35.31 ms |     7.44 ms |

The Wasm call includes writing the input and obtaining a response view.
SDK timings include decoding and validating the document. Bun timings use
the median of five batches of 50 calls after 15 warmups. Go timings use
the median of three 50-call runs. The same Go benchmark was copied into
the baseline source archive for comparison. Go AST allocations fell from
about 7.11 MB to 2.05 MB per call. The Go host used the generated
JSON validators for individual payloads. Rust uses intermediate Serde values
for complex payloads. These costs are included.

A separate native release run compared both codecs on the same finished Rust
document, including source bytes. JSON used 73,334 bytes and the binary format used
19,104 bytes. Over 200 iterations, encoding averaged 220 µs and 109 µs
respectively. Decoding averaged 919 µs and 158 µs. These results describe
one workload. Small messages, different node mixes and other engines may
give different results.

Run the benchmarks from the repository root after building the runtime.

```sh
cargo test -p traq-markdown-wasm --release benchmark_pipeline_stages -- --ignored --nocapture
bun packages/runtimes/traq/scripts/benchmark-sdk.ts
go test ./packages/runtimes/traq/go -run '^$' -bench '^BenchmarkDocument$' -count 3 -benchtime 50x
```
