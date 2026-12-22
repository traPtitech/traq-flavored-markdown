package markdown

import (
	"context"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// ParsedSyntax contains the document and its source facts in AST preorder.
type ParsedSyntax struct {
	document *Document
	syntax   SyntaxRecords
}

// ParseWithSyntax parses Markdown and collects source facts.
func (p *Parser) ParseWithSyntax(ctx context.Context, source string) (*ParsedSyntax, error) {
	return p.parseFrame(ctx, source, parseDocumentMode, operationParseWithSyntax)
}

// ParseInlineWithSyntax parses inline Markdown and collects source facts.
func (p *Parser) ParseInlineWithSyntax(ctx context.Context, source string) (*ParsedSyntax, error) {
	return p.parseFrame(ctx, source, parseInlineMode, operationParseWithSyntax)
}

func readSyntax(raw []byte, count int) (SyntaxRecords, error) {
	r := contract.BinaryReader{Data: raw}
	spans := func() []SyntaxSpan {
		out := make([]SyntaxSpan, r.Count())

		for i := range out {
			out[i] = SyntaxSpan{Start: r.Uint(), End: r.Uint()}
		}

		return out
	}

	markers := func() []SyntaxMarker {
		out := make([]SyntaxMarker, r.Count())

		for i := range out {
			kind := contract.MarkerKind(r.Byte())
			if kind == "" || r.Err != nil {
				r.Err = contract.ErrBinary
				return nil
			}

			marker := SyntaxMarker{Kind: SyntaxMarkerKind(kind), Spans: spans()}
			if marker.Kind == SyntaxMarkerKindPrefix {
				marker.Columns = contract.NullableField[uint32]{Present: true, Value: new(r.Uint())}
				marker.Text = contract.NullableField[string]{Present: true, Value: new(r.String())}
			}

			out[i] = marker
		}

		return out
	}

	nodes := make([]*SourceSyntax, count)

	for i := range nodes {
		if r.Bool() {
			nodes[i] = &SourceSyntax{Content: spans(), Markers: markers()}
		}
	}

	syntax := SyntaxRecords{Nodes: nodes, Detached: markers()}
	return syntax, r.Finish()
}

func validateSyntax(frame *ast.Frame, syntax SyntaxRecords) error {
	if len(syntax.Nodes) != frame.NodeCount() {
		return fmt.Errorf("syntax record count differs from AST node count")
	}

	source, err := ast.NewSourceText(frame.Source())
	if err != nil {
		return err
	}

	checkSpans := func(spans []SyntaxSpan) error {
		for _, span := range spans {
			if _, err := source.Slice(ast.Span{Start: span.Start, End: span.End}); err != nil {
				return err
			}
		}

		return nil
	}

	checkMarkers := func(markers []SyntaxMarker) error {
		for _, marker := range markers {
			columns := marker.Columns.Value
			text := marker.Text.Value
			if marker.Kind == SyntaxMarkerKindPrefix && (columns == nil || text == nil) {
				return fmt.Errorf("prefix marker is missing columns or text")
			}

			maxBytes := len(source.String()) * 4
			if (columns != nil && *columns > uint32(maxBytes+4)) || (text != nil && len(*text) > maxBytes) {
				return fmt.Errorf("syntax marker exceeds source limits")
			}

			if err := checkSpans(marker.Spans); err != nil {
				return err
			}
		}

		return nil
	}

	for _, node := range syntax.Nodes {
		if node == nil {
			continue
		}

		if err := checkSpans(node.Content); err != nil {
			return err
		}

		if err := checkMarkers(node.Markers); err != nil {
			return err
		}
	}

	return checkMarkers(syntax.Detached)
}
