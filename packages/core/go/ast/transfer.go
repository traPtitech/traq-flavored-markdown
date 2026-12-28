package ast

import (
	"encoding/json"
	"strings"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// One nonzero-sized token per compiled layout. A retained document needs
// neither the field graph nor the host runtime to identify its wire format.
type layoutIdentity struct{ _ byte }

type encodedFrame struct {
	owner *layoutIdentity
	data  string
}

func (l *Layout) retain(raw []byte, source string) encodedFrame {
	if contract.Header(raw).Source() != contract.ExternalSource {
		return encodedFrame{owner: l.identity, data: string(raw)}
	}

	var header [headerSize]byte
	copy(header[:], raw)
	contract.Header(header[:]).SetSource(uint32(len(source)))

	var frame strings.Builder
	frame.Grow(len(raw) + len(source))
	frame.Write(header[:])
	frame.Write(raw[headerSize:])
	frame.WriteString(source)
	return encodedFrame{owner: l.identity, data: frame.String()}
}

// Owns reports whether this layout decoded the document's frame.
func (l *Layout) Owns(view View) bool {
	if l == nil || l.identity == nil || view == nil {
		return false
	}

	d := view.tree()
	return d != nil && d.transfer.owner == l.identity
}

// EncodeFor verifies both the wire layout and the receiving host's payload policies.
func (l *Layout) EncodeFor(view View, factory func(string) Payload) (string, error) {
	frame, err := l.Encode(view)
	if err != nil {
		return "", err
	}

	d := view.tree()
	records := d.records
	if d.transfer.owner != l.identity {
		// Re-read the target layout before host code runs, including its
		// expansion budget and choice of scalar or JSON payload decoding.
		target, err := l.readFrame([]byte(frame), d.source)
		if err != nil {
			return "", err
		}

		records = target.records
	}

	types, err := records.bind(factory)
	if err != nil {
		return "", err
	}

	for id, node := range d.records {
		if types[id] != d.payloadTypes[id] {
			return "", d.records.nodeError(id, invalid("$.data", "payload type does not match "+node.kind))
		}
	}

	return frame, nil
}

// Encode returns an immutable binary frame suitable for passing to Wasm.
func (l *Layout) Encode(view View) (string, error) {
	if view == nil {
		return "", malformed
	}

	d := view.tree()
	if !d.IsValid() || l == nil || l.identity == nil {
		return "", malformed
	}

	if d.transfer.owner == l.identity {
		return d.transfer.data, nil
	}

	if len(d.source) > l.limits.SourceBytes {
		return "", limit("$", "source_bytes", l.limits.SourceBytes, uint64(len(d.source)))
	}
	if len(d.records) > l.limits.Nodes {
		return "", limit("$", "nodes", l.limits.Nodes, uint64(len(d.records)))
	}

	base := headerSize + recordSize*len(d.records)
	out := make([]byte, base, base+len(d.source))
	contract.Header(out).SetMagic(contract.DocumentMagic)
	contract.Header(out).SetCount(uint32(len(d.records)))
	contract.Header(out).SetSource(uint32(len(d.source)))

	budget := payloadBudget{maximum: l.limits.PayloadBytes}
	var ancestors []int

	for id, node := range d.records {
		for len(ancestors) > 0 && ancestors[len(ancestors)-1] == id {
			ancestors = ancestors[:len(ancestors)-1]
		}
		if len(ancestors) >= l.limits.Depth {
			return "", d.records.nodeError(id, limit("$", "depth", l.limits.Depth, uint64(len(ancestors)+1)))
		}
		if node.end > id+1 {
			ancestors = append(ancestors, node.end)
		}

		index, ok := l.ids[node.kind]
		if !ok {
			return "", d.records.nodeError(id, invalid("$.kind", "unsupported node: "+node.kind))
		}

		entry := contract.Record(out[headerSize+id*recordSize:])
		entry.SetKind(index)
		entry.SetParent(uint16(node.parent))
		entry.SetEnd(uint16(node.end))
		entry.SetStartByte(node.span.Start)
		entry.SetEndByte(node.span.End)
		entry.SetOffset(uint32(len(out) - base))

		var err error
		out, err = l.writePayload(out, l.kinds[index], node.data, d.source[node.span.Start:node.span.End], entry, &budget)
		if err != nil {
			return "", d.records.nodeError(id, err)
		}
	}

	contract.Header(out).SetPayload(uint32(len(out) - base))
	return string(append(out, d.source...)), nil
}

// A scalar already has the shape of an object with zero or one field. The
// receiver still decides how that field is encoded and charged.
func (l *Layout) writePayload(out []byte, kind field, data payloadData, source string, entry contract.Record, budget *payloadBudget) ([]byte, error) {
	if scalar := data.simple; scalar != nil && kind.kind == "object" {
		if len(kind.members) == 0 && scalar.key == "" {
			return out, nil
		}

		if len(kind.members) != 1 || kind.members[0].name != scalar.key {
			return nil, malformed
		}

		if kind.name != l.sourceText.Kind || scalar.value != source {
			return kind.members[0].write(out, scalar.value, budget)
		}
	} else {
		var fields map[string]any
		if scalar != nil {
			// A tagged choice can also accept a single literal discriminator.
			fields = map[string]any{scalar.key: scalar.value}
		} else if err := json.Unmarshal(data.raw, &fields); err != nil {
			return nil, err
		}

		if kind.name != l.sourceText.Kind || len(fields) != 1 || fields[l.sourceText.Field] != source {
			return kind.write(out, fields, budget)
		}
	}

	entry.SetFlags(contract.SourceText)
	return out, budget.charge(len(source))
}
