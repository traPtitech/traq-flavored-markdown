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
	source   string
	records  recordTable
	transfer encodedFrame
}

func (f *Frame) NodeCount() int { return len(f.records) }
func (f *Frame) Source() string { return f.source }

// Bind runs the host's payload and child policies without holding a Wasm session.
func (f *Frame) Bind(factory func(string) Payload) (*Document, error) {
	if f == nil || f.transfer.owner == nil {
		return nil, malformed
	}

	types, err := f.records.bind(factory)
	if err != nil {
		return nil, err
	}

	return &Document{records: f.records, source: f.source, payloadTypes: types, transfer: f.transfer}, nil
}

type frameDecoder struct {
	*Frame
	layout         *Layout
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
	frame, err := l.readFrame(raw, original)
	if err != nil {
		return nil, err
	}

	frame.transfer = l.retain(raw, frame.source)
	return frame, nil
}

func (l *Layout) readFrame(raw []byte, original string) (*Frame, error) {
	if len(raw) < headerSize || contract.Header(raw).Magic() != contract.DocumentMagic || l == nil || l.identity == nil {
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
		Frame: &Frame{source: source, records: make(recordTable, 0, count)}, layout: l,
		table: table, payload: payload,
		budget: payloadBudget{maximum: l.limits.PayloadBytes, work: maxPayloadBytes},
	}

	if err := d.children(-1, int(count), Span{End: uint32(len(source))}, 1); err != nil {
		return nil, err
	}

	if d.offset != len(payload) {
		return nil, malformed
	}

	return d.Frame, nil
}

func (d *frameDecoder) children(parent, end int, bounds Span, depth int) error {
	if depth > d.layout.limits.Depth && len(d.records) < end {
		return d.records.nodeError(len(d.records), limit("$", "depth", d.layout.limits.Depth, uint64(depth)))
	}

	previous := bounds.Start

	for len(d.records) < end {
		id := len(d.records)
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
			return d.records.nodeError(id, invalidSpan(span, fmt.Sprintf("$.nodes[%d]", id)))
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
			return d.records.nodeError(id, err)
		}

		d.offset = next
		d.records = append(d.records, record{parent: parent, end: stop, kind: kind.name, span: span, data: raw})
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
