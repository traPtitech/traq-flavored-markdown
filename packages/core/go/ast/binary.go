package ast

import (
	"encoding/json"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

const headerSize = contract.HeaderSize
const recordSize = contract.RecordSize

// Frame holds structurally validated data before applying host payload factories.
type Frame struct {
	source  string
	nodes   []frameNode
	layout  *Layout
	encoded string
}

type frameNode struct {
	end  int
	kind string
	span Span
	data payloadData
}

func (f *Frame) NodeCount() int { return len(f.nodes) }
func (f *Frame) Source() string { return f.source }

func (f *Frame) nodeError(id int, err error) error {
	return atNode(err, id, func(i int) int { return f.nodes[i].end })
}

func (d *Document) nodeError(id int, err error) error {
	return atNode(err, id, func(i int) int { return d.records[i].end })
}

// Bind runs the host's payload and child policies without holding a Wasm session.
func (f *Frame) Bind(factory func(string) Payload) (*Document, error) {
	if f == nil || f.layout == nil || factory == nil {
		return nil, malformed
	}

	d := decoder{factory: factory, source: f.source, records: make([]record, 0, len(f.nodes))}
	if _, err := d.bindChildren(f, -1, len(f.nodes)); err != nil {
		return nil, err
	}

	return &Document{records: d.records, source: f.source, layout: f.layout, frame: f.encoded}, nil
}

func (d *decoder) bindChildren(frame *Frame, parent, end int) ([]nodeShape, error) {
	var shapes []nodeShape
	for len(d.records) < end {
		id := len(d.records)
		node := frame.nodes[id]
		path := fmt.Sprintf("$.nodes[%d]", id)
		payload, err := d.push(parent, node.kind, node.span, node.data, path)
		if err != nil {
			return nil, frame.nodeError(id, err)
		}

		children, err := d.bindChildren(frame, id, node.end)
		if err != nil {
			return nil, err
		}

		shape, err := d.close(id, payload, children, path)
		if err != nil {
			return nil, frame.nodeError(id, err)
		}
		shapes = append(shapes, shape)
	}
	return shapes, nil
}

type frameDecoder struct {
	*Frame
	table, payload []byte
	offset         int
	budget         payloadBudget
}

// Decode validates the preorder table and reconstructs the source omitted by parse replies.
func (l *Layout) Decode(raw []byte, original string, factory func(string) Payload) (*Document, error) {
	frame, err := l.ReadFrame(raw, original)
	if err != nil {
		return nil, err
	}

	return frame.Bind(factory)
}

// ReadFrame checks the wire format and negotiated limits without invoking host code.
func (l *Layout) ReadFrame(raw []byte, original string) (*Frame, error) {
	if len(raw) < headerSize || contract.Header(raw).Magic() != contract.DocumentMagic || l == nil {
		return nil, malformed
	}

	header := contract.Header(raw)
	count := header.Count()
	if count > uint32(l.limits.Nodes) {
		return nil, limit("$", "nodes", l.limits.Nodes, uint64(count))
	}

	r := contract.BinaryReader{Data: raw[headerSize:]}
	table := r.Take(int(count) * recordSize)
	payload := r.Take(int(header.Payload()))
	sourceLen := header.Source()
	source := original

	if sourceLen != contract.ExternalSource {
		if sourceLen > uint32(l.limits.SourceBytes) {
			return nil, limit("$", "source_bytes", l.limits.SourceBytes, uint64(sourceLen))
		}

		source = string(r.Take(int(sourceLen)))
	}

	if r.Finish() != nil {
		return nil, malformed
	}

	if len(source) > l.limits.SourceBytes {
		return nil, limit("$", "source_bytes", l.limits.SourceBytes, uint64(len(source)))
	}

	if err := ValidateSource(source); err != nil {
		return nil, err
	}

	d := frameDecoder{
		Frame: &Frame{source: source, nodes: make([]frameNode, 0, count), layout: l},
		table: table, payload: payload,
		budget: payloadBudget{maximum: l.limits.PayloadBytes, work: maxJSONBytes},
	}

	if err := d.children(-1, int(count), Span{End: uint32(len(source))}, 1); err != nil {
		return nil, err
	}

	if d.offset != len(payload) {
		return nil, malformed
	}

	// Sessions with the same layout can forward the validated records verbatim.
	if sourceLen == contract.ExternalSource {
		frame := make([]byte, len(raw), len(raw)+len(source))
		copy(frame, raw)
		contract.Header(frame).SetSource(uint32(len(source)))
		raw = append(frame, source...)
	}

	d.encoded = string(raw)
	return d.Frame, nil
}

func (d *frameDecoder) children(parent, end int, bounds Span, depth int) error {
	if depth > d.layout.limits.Depth && len(d.nodes) < end {
		return d.nodeError(len(d.nodes), limit("$", "depth", d.layout.limits.Depth, uint64(depth)))
	}

	previous := bounds.Start

	for len(d.nodes) < end {
		id := len(d.nodes)
		entry := contract.Record(d.table[id*recordSize:])
		index := int(entry.Kind())
		parentID := int(entry.Parent())
		if parentID == contract.RootID {
			parentID = -1
		}

		stop := int(entry.End())
		flags := entry.Flags()
		span := Span{Start: entry.StartByte(), End: entry.EndByte()}
		if index >= len(d.layout.kinds) || parentID != parent || stop <= id || stop > end || entry.Offset() != uint32(d.offset) {
			return malformed
		}

		if !validSpan(d.source, span, bounds, previous) {
			return d.nodeError(id, invalidSpan(span, fmt.Sprintf("$.nodes[%d]", id)))
		}

		previous = span.End
		next := len(d.payload)
		if len(entry) > recordSize {
			next = int(entry[recordSize:].Offset())
		}

		if next < d.offset || next > len(d.payload) {
			return malformed
		}

		kind := d.layout.kinds[index]
		raw, err := d.data(kind, flags, span, d.payload[d.offset:next])
		if err != nil {
			return d.nodeError(id, err)
		}

		d.offset = next
		d.nodes = append(d.nodes, frameNode{end: stop, kind: kind.name, span: span, data: raw})
		if err := d.children(id, stop, span, depth+1); err != nil {
			return err
		}
	}

	return nil
}

func (d *frameDecoder) data(kind field, flags uint16, span Span, raw []byte) (payloadData, error) {
	if flags == contract.SourceText {
		if kind.name != d.layout.sourceText.Kind || len(raw) != 0 {
			return payloadData{}, malformed
		}
		return d.scalar(d.layout.sourceText.Field, d.source[span.Start:span.End])
	}
	if flags != 0 {
		return payloadData{}, malformed
	}

	r := contract.BinaryReader{Data: raw}
	if kind.kind == "object" {
		switch len(kind.members) {
		case 0:
			return payloadData{simple: &scalar{}}, r.Finish()
		case 1:
			member := kind.members[0]
			if member.kind == "string" && member.name != "" {
				text := r.String()
				if err := r.Finish(); err != nil {
					return payloadData{}, err
				}
				return d.scalar(member.name, text)
			}
		}
	}

	value := kind.read(&r, &d.budget)
	if r.Err != nil {
		return payloadData{}, r.Err
	}
	if err := r.Finish(); err != nil {
		return payloadData{}, err
	}

	encoded, err := json.Marshal(value)
	return payloadData{raw: encoded}, err
}

func (d *frameDecoder) scalar(key, value string) (payloadData, error) {
	if err := d.budget.charge(len(value)); err != nil {
		return payloadData{}, err
	}
	return payloadData{simple: &scalar{key, value}}, nil
}

// Owns reports whether this layout decoded the document's frame.
func (l *Layout) Owns(view View) bool {
	if l == nil || view == nil {
		return false
	}

	d := view.tree()
	return d != nil && d.layout == l
}

// EncodeFor verifies both the wire layout and the receiving host's payload policies.
func (l *Layout) EncodeFor(view View, factory func(string) Payload) (string, error) {
	frame, err := l.Encode(view)
	if err != nil {
		return "", err
	}

	d := view.tree()
	checked, err := l.Decode([]byte(frame), d.source, factory)
	if err != nil {
		return "", err
	}

	for id, node := range d.records {
		if checked.records[id].payloadType != node.payloadType {
			return "", d.nodeError(id, invalid("$.data", "payload type does not match "+node.kind))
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
	if !d.IsValid() || l == nil {
		return "", malformed
	}

	if d.layout == l {
		return d.frame, nil
	}

	if len(d.source) > l.limits.SourceBytes {
		return "", limit("$", "source_bytes", l.limits.SourceBytes, uint64(len(d.source)))
	}
	if len(d.records) > l.limits.Nodes {
		return "", limit("$", "nodes", l.limits.Nodes, uint64(len(d.records)))
	}

	base := headerSize + recordSize*len(d.records)
	out := make([]byte, base)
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
			return "", d.nodeError(id, limit("$", "depth", l.limits.Depth, uint64(len(ancestors)+1)))
		}
		if node.end > id+1 {
			ancestors = append(ancestors, node.end)
		}

		index, ok := l.ids[node.kind]
		if !ok {
			return "", d.nodeError(id, invalid("$.kind", "unsupported node: "+node.kind))
		}

		entry := contract.Record(out[headerSize+id*recordSize:])
		entry.SetKind(index)
		entry.SetParent(uint16(node.parent))
		entry.SetEnd(uint16(node.end))
		entry.SetStartByte(node.span.Start)
		entry.SetEndByte(node.span.End)
		entry.SetOffset(uint32(len(out) - base))
		var data map[string]any
		if err := json.Unmarshal(node.data.json(), &data); err != nil {
			return "", err
		}

		if node.kind == l.sourceText.Kind && len(data) == 1 && data[l.sourceText.Field] == d.source[node.span.Start:node.span.End] {
			if err := budget.charge(int(node.span.End - node.span.Start)); err != nil {
				return "", d.nodeError(id, err)
			}

			entry.SetFlags(contract.SourceText)
			continue
		}

		var err error
		out, err = l.kinds[index].write(out, data, &budget)
		if err != nil {
			return "", d.nodeError(id, err)
		}
	}

	contract.Header(out).SetPayload(uint32(len(out) - base))
	return string(append(out, d.source...)), nil
}
