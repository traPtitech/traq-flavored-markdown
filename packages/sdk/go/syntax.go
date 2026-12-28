package markdown

import (
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// SyntaxDocument associates source markers with nodes of the same document.
type SyntaxDocument interface {
	Document
	SyntaxFor(Node) (SourceSyntax, bool)
	DetachedMarkers() []SyntaxMarker
}

type syntaxDocument struct {
	Document
	syntax SyntaxRecords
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

			ranges := spans()

			if kind == "prefix" {
				out[i].Prefix = &SyntaxMarkerPrefix{Spans: ranges, Columns: r.Uint(), Text: r.String()}
			} else {
				out[i] = plainMarker(kind, ranges)
				if out[i] == (SyntaxMarker{}) {
					r.Err = contract.ErrBinary
					return nil
				}
			}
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
			if prefix := marker.Prefix; prefix != nil {
				maxBytes := uint64(len(source.String())) * 4
				if uint64(prefix.Columns) > maxBytes+4 || uint64(len(prefix.Text)) > maxBytes {
					return fmt.Errorf("syntax marker exceeds source limits")
				}
			}

			if err := checkSpans(marker.Spans()); err != nil {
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
