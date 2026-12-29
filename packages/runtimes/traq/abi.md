# traQ runtime ABI

Use this guide when connecting a host to the Wasm or native C runtime.
For application code, see the [runtime examples](README.md#process-a-message).
For field encodings and validation rules, see the [binary format](binary.md).

## Document transport

The Wasm and C APIs exchange [binary documents](binary.md). Node IDs index the
preorder table and the optional syntax section. The runtime publishes the
ordered payload layout with its contract metadata. See the [measurements](binary.md#measurements)
for the change in transfer size and parsing time.

### Prepared outputs in the Wasm processing extension

One Wasm instance owns a compiled grammar. Each host parser keeps an immutable
copy of its output settings and a positive signed 32-bit ID within that grammar.
The host serializes calls on the instance through response validation.

1. `prepare_parser(id)` takes `{"document":"withSyntax","jobs":[{"kind":"plainText","options":{}}]}`
   as UTF-8 JSON. A successful preparation installs the plan and returns the
   contract ID. A failed replacement leaves the previous plan usable.
2. `parse_prepared(id, mode)` takes raw Markdown and returns a
   [TFMR reply](binary.md#composite-reply). On `not_configured` after eviction
   or instance recovery, prepare the same ID again and retry once.
3. `drop_parser(id)` consumes an empty input and releases the cached plan.
   Dropping an evicted plan succeeds. A successful grammar configuration
   replaces the entire cache.

For existing documents, use a separate instance. `configure_processor()` takes
a JSON object containing only the ordered `jobs` array. Each `process()` call
takes one TFMB frame and returns a TFMR reply containing only the results.
The host keeps the original document and any matching syntax markers.

Each plan supports 256 distinct native job configurations. Repeated settings
share a prepared consumer and retain their requested positions in the results.
Exceeding the limit reports `resource_limit` for `projection_jobs` at the first
excess job. The same limit applies to prepared C parsers and processors.

The cache retains the most recently used plans up to 32 entries, 1 MiB of
total request sizes and 256 summed distinct-job counts. The host can retain
more parsers since each parser owns the settings needed for recovery.

## Native C ABI

Build the native static and dynamic libraries from the repository root with
`cargo build --locked --profile native -p traq-markdown-c-api`. The library name
is `traq_markdown`. The [C header](include/traq_markdown.h) and
[C example](crates/c-api/tests/smoke.c) describe the API and its ownership rules.
The native profile enables unwinding so entry points can report caught panics
as `internal_error`. The workspace's regular release profile aborts on panic.

1. Compare `TFM_ABI_ID` from the C header with the NUL-terminated string from
   `tfm_abi_id()` using `strcmp`. Stop with an ABI mismatch error if the IDs
   differ. For a dynamically loaded library, first require the `tfm_abi_id`
   symbol. After a match, call `tfm_contract()` to read `contractId`, the
   grammar catalog and limits. Bindings built for a specific wire contract
   must check `contractId` before opening any handle.
2. Call `tfm_grammar_create(NULL, 0, &grammar)` for traQ v1. For a custom grammar,
   pass the UTF-8 bytes and length of a rule order and plugin selection.
   For text, blank lines and paragraphs only, use
   `{"order":"commonmark","plugins":[{"plugin":"commonmark/core"}]}`.
   Success returns `{"ok":null}` and writes a new handle. Failure clears the handle.
3. Pass the grammar, a Markdown byte range and either `TFM_MODE_DOCUMENT` or
   `TFM_MODE_INLINE` to `tfm_parse` for a standalone document or to
   `tfm_parse_with_syntax` for a document with syntax. Both accept raw UTF-8
   including embedded NUL bytes. Spans count UTF-8 bytes.
4. Read exactly `buffer.len` bytes from `buffer.data`. Standalone documents
   start with `TFMB`. Syntax and projection replies start with `TFMR`.
   JSON responses contain one `ok` or `error` field.
   Release each buffer once with `tfm_buffer_free(buffer)`, including errors and
   responses from creation and contract queries.
5. After all calls using the grammar finish, release it once with
   `tfm_grammar_free(grammar)`. Results remain valid until individually freed.

### Prepare and reuse a parser

To request several results from one parse, call
`tfm_parser_create(grammar, options, options_len, &parser)` with UTF-8 JSON
options such as

```json
{
  "document": "withSyntax",
  "jobs": [
    { "kind": "plainText", "options": {} },
    { "kind": "extract", "options": { "origin": "https://q.example.test" } },
    { "kind": "planReferenceEmbedding" },
    { "kind": "unembedReferences" }
  ]
}
```

Creation validates the options and returns `{"ok":null}` with an independent
parser handle. Failure clears the handle. Each parser keeps its compiled
grammar and output settings, so the caller can free the grammar after preparation.

Call `tfm_parse_prepared(parser, source, source_len, mode)` with raw Markdown
as often as needed. The runtime parses once per call and returns the JSON results
array in job order in the last section of a [TFMR reply](binary.md#composite-reply).
An empty job list returns `[]`. The `document` mode determines which sections accompany the results.

| Mode         | Additional sections        |
| ------------ | -------------------------- |
| `omit`       | None                       |
| `plain`      | Document                   |
| `withSyntax` | Document and source syntax |

All operations use the limits reported by
`tfm_contract()`, including separate bounds for request bytes, Markdown source
bytes and serialized response bytes.

All native handles support concurrent reads. Inputs are borrowed until the
call returns. Release the parser once with `tfm_parser_free(parser)` after all
calls using that parser finish.

### Process an existing document

Call `tfm_processor_create(options, options_len, &processor)` with a JSON object
containing the ordered jobs. For example, this plan extracts the original
Markdown and renders plain text from the same tree.

```json
{
  "jobs": [
    { "kind": "extract", "options": { "origin": "https://q.example.test" } },
    { "kind": "plainText", "options": { "whitespace": "preserve" } }
  ]
}
```

Pass a standalone
[TFMB](binary.md) document to `tfm_process(processor, document, document_len)`.
The processor evaluates the supplied tree and returns just the results section
of a TFMR reply. The host retains the original tree and any syntax records.
Release the handle with `tfm_processor_free(processor)` after its last call.

### ABI and wire identity

`TFM_ABI_ID` is the SHA-256 of the C declarations generated from the Rust FFI.
`tfm_abi_id()` uses the C calling convention and returns a pointer valid for the
lifetime of the loaded library. Use it before calling any operation that passes
or returns `TfmBuffer`.

`contractId` is the SHA-256 of the wire contract for the native operations,
including the frame definition, payload layouts, request and response schemas,
node contracts, grammar catalog and native limits. Exchange frames within a
single build.
