# traQ Markdown editor services

`@traq-flavored-markdown/editor-traq` connects the traQ Markdown profile to
`@traq-flavored-markdown/editor-core`. The host supplies a parser and a
renderer, and manages their lifetimes.

Use `createMarkdownServices` to analyze source text and render inline previews.
Use `createTraqReferences` to read and write traQ references in drafts.
For individual edits, `analyzeForEditing` derives line and container information
from a document parsed with `ast.withSyntax()`.
