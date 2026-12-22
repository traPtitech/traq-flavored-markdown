package markdown

import "slices"

// SyntaxFor returns an independent snapshot for a node belonging to this tree.
func (p *syntaxDocument) SyntaxFor(node Node) (SourceSyntax, bool) {
	if p == nil {
		return SourceSyntax{}, false
	}

	owned, ok := p.NodeAt(node.ID())
	if !ok || owned != node {
		return SourceSyntax{}, false
	}

	record := p.syntax.Nodes[node.ID()]
	if record == nil {
		return SourceSyntax{}, false
	}

	return SourceSyntax{Content: slices.Clone(record.Content), Markers: cloneMarkers(record.Markers)}, true
}

func (p *syntaxDocument) DetachedMarkers() []SyntaxMarker {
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
