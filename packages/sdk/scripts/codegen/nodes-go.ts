import {
  block,
  lines,
  sections,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { nodeGroup } from '../../../../tools/contracts/model/groups.ts'

export function goNodes(manifest: {
  nodes: Record<string, { group: string }>
}) {
  const groups = [
    ...new Set(Object.values(manifest.nodes).map(node => node.group))
  ]

  for (const group of groups) nodeGroup(group)

  return sourceFile(
    '// Code generated from Rust contract ownership. DO NOT EDIT.',
    'package markdown',
    block(
      'import (',
      lines(
        '"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"',
        '"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"',
        groups.map(
          group =>
            `${group} "github.com/traPtitech/traq-flavored-markdown/packages/${nodeGroup(group).goPackage}"`
        )
      ),
      ')'
    ),
    lines(
      '// MutableDocument is an editable Markdown document draft.',
      'type MutableDocument = ast.MutableDocument',
      '// MutableNode is an editable node in a document draft.',
      'type MutableNode = ast.MutableNode',
      '// Span is a half-open source byte range.',
      'type Span = ast.Span',
      '// Payload is the interface implemented by generated node payloads.',
      'type Payload = ast.Payload',
      '// ValidationError provides AST validation details through errors.As.',
      'type ValidationError = ast.ValidationError',
      '// SourceEdit replaces a UTF-8 byte range in the authored Markdown.',
      'type SourceEdit = ast.SourceEdit'
    ),
    lines(
      '// DecodeDocument validates and owns a JSON document.',
      'func DecodeDocument(raw []byte) (*Document,error) { document, err := ast.DecodeDocument(raw, newPayload); return (*Document)(document), binding.DocumentError(err) }'
    ),
    lines(
      '// NewDocument validates and snapshots a mutable draft.',
      'func NewDocument(document *MutableDocument) (*Document,error) { result, err := ast.NewDocument(document, newPayload); return (*Document)(result), binding.DocumentError(err) }'
    ),
    block(
      'func newPayload(kind string) ast.Payload {',
      sections(
        'extensions.header_row' in manifest.nodes &&
          block(
            'if kind == "extensions.table_header_row" {',
            'kind = extensions.HeaderRowName'
          ),
        groups.map(group =>
          block(
            `if value := ${group}.NewPayload(kind); value != nil {`,
            'return value'
          )
        ),
        'return nil'
      )
    )
  )
}
