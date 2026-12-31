package ast

import (
	"encoding/binary"
	"math"
	"slices"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

// Logical payload bytes count strings and array slots. Layout names and
// zero-width fields still cost work when expanding a compact binary frame.
type payloadBudget struct {
	maximum int
	used    int
	work    int
}

func (b *payloadBudget) charge(n int) error {
	if n > b.maximum-b.used {
		return limit(".data", "payload_bytes", b.maximum, uint64(b.used)+uint64(n))
	}

	b.used += n
	return nil
}

func (b *payloadBudget) expand(r *contract.BinaryReader, n int) {
	if n > b.work {
		r.Err = malformed
		return
	}

	b.work -= n
}

func (f field) read(r *contract.BinaryReader, budget *payloadBudget) any {
	budget.expand(r, 1+len(f.name))
	if r.Err != nil {
		return nil
	}

	switch f.kind {
	case "uint":
		return float64(r.Uint())
	case "boolean":
		return r.Bool()
	case "string":
		s := r.String()
		if r.Err == nil {
			r.Err = budget.charge(len(s))
		}
		return s
	case "float":
		if b := r.Take(8); b != nil {
			number := math.Float64frombits(binary.LittleEndian.Uint64(b))
			if math.IsNaN(number) || math.IsInf(number, 0) {
				break
			}

			return number
		}
	case "literal":
		budget.expand(r, len(f.literal))
		return f.literal
	case "object":
		if len(f.members) > budget.work {
			r.Err = malformed
			return nil
		}
		values := make([]any, len(f.members))

		for i, member := range f.members {
			values[i] = member.read(r, budget)
			if r.Err != nil {
				return nil
			}
		}

		return &contract.ObjectFields{Index: f.index, Values: values}
	case "nullable":
		if r.Bool() {
			return f.members[0].read(r, budget)
		}

		return nil
	case "array":
		// Literal and empty-object items occupy zero bytes. Bound their count by the payload budget.
		count := r.Uint()
		if r.Err != nil || uint64(count) > uint64(budget.work) {
			break
		}
		if r.Err = budget.charge(int(count)); r.Err != nil {
			return nil
		}

		items := make([]any, int(count))

		for i := range items {
			items[i] = f.members[0].read(r, budget)
			if r.Err != nil {
				return nil
			}
		}

		return items
	case "variants", "choice":
		id := r.Uint()
		if uint64(id) >= uint64(len(f.variants)) {
			break
		}

		if f.kind == "choice" {
			return f.members[id].read(r, budget)
		}

		budget.expand(r, len(f.variants[id]))
		return f.variants[id]
	}

	r.Err = malformed
	return nil
}

func (f field) write(out []byte, v any, budget *payloadBudget) ([]byte, error) {
	switch f.kind {
	case "uint":
		if n, ok := v.(float64); ok && n >= 0 && n <= math.MaxUint32 && math.Trunc(n) == n {
			return binary.AppendUvarint(out, uint64(n)), nil
		}
	case "float":
		if n, ok := v.(float64); ok {
			return binary.LittleEndian.AppendUint64(out, math.Float64bits(n)), nil
		}
	case "string":
		if s, ok := v.(string); ok {
			if err := budget.charge(len(s)); err != nil {
				return nil, err
			}

			return append(binary.AppendUvarint(out, uint64(len(s))), s...), nil
		}
	case "boolean":
		if b, ok := v.(bool); ok {
			if b {
				return append(out, 1), nil
			}

			return append(out, 0), nil
		}
	case "literal":
		if v == f.literal {
			return out, nil
		}
	case "nullable":
		if v == nil {
			return append(out, 0), nil
		}

		return f.members[0].write(append(out, 1), v, budget)
	case "array":
		items, ok := v.([]any)
		if !ok {
			break
		}

		if err := budget.charge(len(items)); err != nil {
			return nil, err
		}

		out = binary.AppendUvarint(out, uint64(len(items)))

		for _, item := range items {
			var err error
			out, err = f.members[0].write(out, item, budget)
			if err != nil {
				return nil, err
			}
		}

		return out, nil
	case "object":
		object, ok := v.(*contract.ObjectFields)
		if !ok || len(object.Values) != len(f.members) {
			break
		}

		for _, m := range f.members {
			value, ok := object.Lookup(m.name)
			if !ok {
				return nil, malformed
			}

			var err error
			out, err = m.write(out, value, budget)
			if err != nil {
				return nil, err
			}
		}

		return out, nil
	case "variants", "choice":
		tag, ok := v.(string)
		if f.kind == "choice" {
			object, isObject := v.(*contract.ObjectFields)
			if !isObject {
				return nil, malformed
			}

			value, _ := object.Lookup(f.discriminator)
			tag, ok = value.(string)
		}

		index := slices.Index(f.variants, tag)
		if !ok || index < 0 {
			break
		}

		out = binary.AppendUvarint(out, uint64(index))
		if f.kind == "choice" {
			return f.members[index].write(out, v, budget)
		}

		return out, nil
	}

	return nil, malformed
}
