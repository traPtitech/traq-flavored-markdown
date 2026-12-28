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

func plainMarker(kind string, spans []SyntaxSpan) SyntaxMarker {
	switch kind {
	case "open":
		return SyntaxMarker{Open: &SyntaxMarkerOpen{Spans: spans}}
	case "close":
		return SyntaxMarker{Close: &SyntaxMarkerClose{Spans: spans}}
	case "info":
		return SyntaxMarker{Info: &SyntaxMarkerInfo{Spans: spans}}
	case "separator":
		return SyntaxMarker{Separator: &SyntaxMarkerSeparator{Spans: spans}}
	case "definition":
		return SyntaxMarker{Definition: &SyntaxMarkerDefinition{Spans: spans}}
	default:
		return SyntaxMarker{}
	}
}

func (m SyntaxMarker) parts() (string, []SyntaxSpan) {
	switch {
	case m.Open != nil:
		return "open", m.Open.Spans
	case m.Close != nil:
		return "close", m.Close.Spans
	case m.Info != nil:
		return "info", m.Info.Spans
	case m.Separator != nil:
		return "separator", m.Separator.Spans
	case m.Definition != nil:
		return "definition", m.Definition.Spans
	case m.Prefix != nil:
		return "prefix", m.Prefix.Spans
	default:
		return "", nil
	}
}

func (m SyntaxMarker) Kind() string {
	kind, _ := m.parts()
	return kind
}

func (m SyntaxMarker) Spans() []SyntaxSpan {
	_, spans := m.parts()
	return spans
}

func cloneMarkers(markers []SyntaxMarker) []SyntaxMarker {
	out := slices.Clone(markers)

	for i, marker := range markers {
		if marker.Prefix != nil {
			prefix := *marker.Prefix
			prefix.Spans = slices.Clone(prefix.Spans)
			out[i].Prefix = &prefix
		} else {
			kind, spans := marker.parts()
			out[i] = plainMarker(kind, slices.Clone(spans))
		}
	}

	return out
}
