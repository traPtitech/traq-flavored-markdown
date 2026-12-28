// Package ast owns immutable, validated document snapshots.
package ast

// Limits describes the default tree boundary shared with native consumers.
type Limits struct {
	SourceBytes  int
	PayloadBytes int
	Nodes        int
	Depth        int
}

func DefaultLimits() Limits {
	return Limits{SourceBytes: maxSourceBytes, PayloadBytes: maxPayloadBytes, Nodes: maxDocumentNodes, Depth: maxDocumentDepth}
}

type Span struct {
	Start uint32 `json:"start"`
	End   uint32 `json:"end"`
}

type Payload interface{ NodePayload() }
