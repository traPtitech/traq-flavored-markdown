package markdown

import "slices"

// Document returns the tree indexed by these syntax records.
func (p *ParsedSyntax) Document() *Document { return p.document }

// SyntaxFor returns an independent snapshot for a node belonging to this tree.
func (p *ParsedSyntax) SyntaxFor(node Node) (SourceSyntax, bool) {
	if p == nil {
		return SourceSyntax{}, false
	}

	owned, ok := p.document.NodeAt(node.ID())
	if !ok || owned != node {
		return SourceSyntax{}, false
	}

	record := p.syntax.Nodes[node.ID()]
	if record == nil {
		return SourceSyntax{}, false
	}

	return SourceSyntax{Content: slices.Clone(record.Content), Markers: cloneMarkers(record.Markers)}, true
}

func (p *ParsedSyntax) DetachedMarkers() []SyntaxMarker {
	return cloneMarkers(p.syntax.Detached)
}

func cloneMarkers(markers []SyntaxMarker) []SyntaxMarker {
	out := slices.Clone(markers)
	for i := range out {
		marker := &out[i]
		marker.Spans = slices.Clone(marker.Spans)

		if marker.Text.Value != nil {
			marker.Text.Value = new(*marker.Text.Value)
		}
		if marker.Columns.Value != nil {
			marker.Columns.Value = new(*marker.Columns.Value)
		}
	}
	return out
}
