package markdown

import (
	"context"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/binding"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// ParsedSyntax contains the document and its source facts in AST preorder.
type ParsedSyntax struct {
	Document *Document
	Syntax   SyntaxRecords
}

// ParseWithSyntax parses Markdown and collects source facts.
func (p *Parser) ParseWithSyntax(ctx context.Context, source string) (*ParsedSyntax, error) {
	return p.parseWithSyntax(ctx, source, parseDocumentMode)
}

// ParseInlineWithSyntax parses inline Markdown and collects source facts.
func (p *Parser) ParseInlineWithSyntax(ctx context.Context, source string) (*ParsedSyntax, error) {
	return p.parseWithSyntax(ctx, source, parseInlineMode)
}

func (p *Parser) parseWithSyntax(ctx context.Context, source string, mode uint64) (*ParsedSyntax, error) {
	var instance *binding.Instance
	var payloads PayloadFactory
	if p != nil {
		instance = p.instance
		payloads = p.payloads
	}

	return binding.CallDecoded(ctx, instance, operationParseWithSyntax, source, func(raw []byte) (*ParsedSyntax, error) {
		return decodeParsedSyntax(raw, payloads)
	}, mode)
}

func decodeParsedSyntax(raw []byte, payloads PayloadFactory) (*ParsedSyntax, error) {
	object, err := contract.Object(raw)
	if err != nil {
		return nil, err
	}

	if len(object) != 2 || object["document"] == nil || object["syntax"] == nil {
		return nil, fmt.Errorf("expected document and syntax")
	}

	document, err := DecodeDocument(object["document"], payloads)
	if err != nil {
		return nil, err
	}

	syntax, err := decodeJSON[SyntaxRecords](object["syntax"])
	if err != nil {
		return nil, err
	}

	if err := validateSyntax(document, syntax); err != nil {
		return nil, err
	}

	return &ParsedSyntax{Document: document, Syntax: syntax}, nil
}

func validateSyntax(document *Document, syntax SyntaxRecords) error {
	nodes := (*ast.Document)(document).Children()
	count := 0

	for len(nodes) > 0 {
		last := len(nodes) - 1
		children := nodes[last].Children()
		nodes = append(nodes[:last], children...)
		count++
	}

	if len(syntax.Nodes) != count {
		return fmt.Errorf("syntax record count differs from AST node count")
	}

	source, err := ast.NewSourceText(document.Source())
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
