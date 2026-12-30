package ast

import "github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"

func jsonValue(v any) any {
	switch data := v.(type) {
	case *contract.ObjectFields:
		fields := make(map[string]any, len(data.Values))

		for name, i := range data.Index {
			fields[name] = jsonValue(data.Values[i])
		}

		return fields
	case []any:
		items := make([]any, len(data))

		for i, item := range data {
			items[i] = jsonValue(item)
		}

		return items
	default:
		return v
	}
}
