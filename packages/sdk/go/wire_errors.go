package markdown

import (
	"encoding/json"
	"errors"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
)

func decodeWireError(raw json.RawMessage) (*Error, error) {
	var value wireError
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil, err
	}

	result := &Error{
		Code:        ErrorCode(value.Code),
		Message:     value.Message,
		Resource:    wireValue(value.Resource),
		Limit:       value.Limit,
		Actual:      value.Actual,
		Path:        wireValue(value.Path),
		NodePath:    wireValue(value.NodePath),
		Offset:      value.Offset,
		Phase:       ParsePhase(wireValue(value.Phase)),
		Rule:        wireValue(value.Rule),
		PayloadType: wireValue(value.PayloadType),
	}

	if result.Code == ErrorCodeResourceLimit && (result.Resource == "" || result.Limit == nil) {
		return nil, errors.New("resource_limit requires resource and limit")
	}

	if value.Span != nil {
		result.Span = &ast.Span{Start: value.Span.Start, End: value.Span.End}
	}

	return result, nil
}

func wireValue[T any](value *T) T {
	if value == nil {
		var zero T
		return zero
	}

	return *value
}
