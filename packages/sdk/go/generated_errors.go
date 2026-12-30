// Code generated from Rust contracts. DO NOT EDIT.

package markdown

import (
	"encoding/json"
	"fmt"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
	binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"
)

// wireError represents the WireError contract.
type wireError struct {
	Actual      *uint32     `json:"actual,omitempty"`
	Code        errorCode   `json:"code"`
	Limit       *uint32     `json:"limit,omitempty"`
	Message     string      `json:"message"`
	NodePath    *[]uint32   `json:"nodePath,omitempty"`
	Offset      *uint32     `json:"offset,omitempty"`
	Path        *string     `json:"path,omitempty"`
	PayloadType *string     `json:"payloadType,omitempty"`
	Phase       *parsePhase `json:"phase,omitempty"`
	Resource    *string     `json:"resource,omitempty"`
	Rule        *string     `json:"rule,omitempty"`
	Span        *errorSpan  `json:"span,omitempty"`
}

func (value *wireError) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *wireError) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded wireError

	if err := contract.Fields(object, "actual", "code", "limit", "message", "nodePath", "offset", "path", "payloadType", "phase", "resource", "rule", "span"); err != nil {
		return err
	}

	if raw, present := object.Lookup("actual"); present {
		if err := (func(raw contract.Value, value **uint32) error {
			return contract.Nullable(raw, value, func(raw contract.Value, value *uint32) error {
				if err := contract.Decode(raw, value); err != nil {
					return err
				}

				if *value < 0 || *value > 4294967295 {
					return fmt.Errorf("number outside schema range")
				}

				return nil
			})
		})(raw, &decoded.Actual); err != nil {
			return fmt.Errorf("field %q: %w", "actual", err)
		}
	}

	if raw, present := object.Lookup("code"); present {
		if err := (contract.Decode[errorCode])(raw, &decoded.Code); err != nil {
			return fmt.Errorf("field %q: %w", "code", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "code")
	}

	if raw, present := object.Lookup("limit"); present {
		if err := (func(raw contract.Value, value **uint32) error {
			return contract.Nullable(raw, value, func(raw contract.Value, value *uint32) error {
				if err := contract.Decode(raw, value); err != nil {
					return err
				}

				if *value < 0 || *value > 4294967295 {
					return fmt.Errorf("number outside schema range")
				}

				return nil
			})
		})(raw, &decoded.Limit); err != nil {
			return fmt.Errorf("field %q: %w", "limit", err)
		}
	}

	if raw, present := object.Lookup("message"); present {
		if err := (contract.Decode[string])(raw, &decoded.Message); err != nil {
			return fmt.Errorf("field %q: %w", "message", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "message")
	}

	if raw, present := object.Lookup("nodePath"); present {
		if err := (func(raw contract.Value, value **[]uint32) error {
			return contract.Nullable(raw, value, func(raw contract.Value, value *[]uint32) error {
				if err := contract.Array(raw, value, func(raw contract.Value, value *uint32) error {
					if err := contract.Decode(raw, value); err != nil {
						return err
					}

					if *value < 0 || *value > 4294967295 {
						return fmt.Errorf("number outside schema range")
					}

					return nil
				}); err != nil {
					return err
				}

				return nil
			})
		})(raw, &decoded.NodePath); err != nil {
			return fmt.Errorf("field %q: %w", "nodePath", err)
		}
	}

	if raw, present := object.Lookup("offset"); present {
		if err := (func(raw contract.Value, value **uint32) error {
			return contract.Nullable(raw, value, func(raw contract.Value, value *uint32) error {
				if err := contract.Decode(raw, value); err != nil {
					return err
				}

				if *value < 0 || *value > 4294967295 {
					return fmt.Errorf("number outside schema range")
				}

				return nil
			})
		})(raw, &decoded.Offset); err != nil {
			return fmt.Errorf("field %q: %w", "offset", err)
		}
	}

	if raw, present := object.Lookup("path"); present {
		if err := (func(raw contract.Value, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.Path); err != nil {
			return fmt.Errorf("field %q: %w", "path", err)
		}
	}

	if raw, present := object.Lookup("payloadType"); present {
		if err := (func(raw contract.Value, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.PayloadType); err != nil {
			return fmt.Errorf("field %q: %w", "payloadType", err)
		}
	}

	if raw, present := object.Lookup("phase"); present {
		if err := (func(raw contract.Value, value **parsePhase) error {
			return contract.Nullable(raw, value, contract.Decode[parsePhase])
		})(raw, &decoded.Phase); err != nil {
			return fmt.Errorf("field %q: %w", "phase", err)
		}
	}

	if raw, present := object.Lookup("resource"); present {
		if err := (func(raw contract.Value, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.Resource); err != nil {
			return fmt.Errorf("field %q: %w", "resource", err)
		}
	}

	if raw, present := object.Lookup("rule"); present {
		if err := (func(raw contract.Value, value **string) error {
			return contract.Nullable(raw, value, contract.Decode[string])
		})(raw, &decoded.Rule); err != nil {
			return fmt.Errorf("field %q: %w", "rule", err)
		}
	}

	if raw, present := object.Lookup("span"); present {
		if err := (func(raw contract.Value, value **errorSpan) error {
			return contract.Nullable(raw, value, contract.Decode[errorSpan])
		})(raw, &decoded.Span); err != nil {
			return fmt.Errorf("field %q: %w", "span", err)
		}
	}

	*value = decoded
	return nil
}

// errorCode represents the ErrorCode contract.
type errorCode string

const (
	errorCodeInvalidUTF8       errorCode = "invalid_utf8"
	errorCodeInvalidRequest    errorCode = "invalid_request"
	errorCodeInvalidGrammar    errorCode = "invalid_grammar"
	errorCodeInvalidRuleOutput errorCode = "invalid_rule_output"
	errorCodeInvalidEdit       errorCode = "invalid_edit"
	errorCodeInvalidDocument   errorCode = "invalid_document"
	errorCodeMissingSyntax     errorCode = "missing_syntax"
	errorCodeInvalidMode       errorCode = "invalid_mode"
	errorCodeNotConfigured     errorCode = "not_configured"
	errorCodeResourceLimit     errorCode = "resource_limit"
	errorCodeInternalError     errorCode = "internal_error"
)

func (value *errorCode) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *errorCode) DecodeContract(raw contract.Value) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "invalid_utf8", "invalid_request", "invalid_grammar", "invalid_rule_output", "invalid_edit", "invalid_document", "missing_syntax", "invalid_mode", "not_configured", "resource_limit", "internal_error"); err != nil {
		return err
	}

	*value = errorCode(decoded)
	return nil
}

func (value errorCode) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "invalid_utf8", "invalid_request", "invalid_grammar", "invalid_rule_output", "invalid_edit", "invalid_document", "missing_syntax", "invalid_mode", "not_configured", "resource_limit", "internal_error"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
}

// errorSpan represents the ErrorSpan contract.
type errorSpan struct {
	End   uint32 `json:"end"`
	Start uint32 `json:"start"`
}

func (value *errorSpan) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *errorSpan) DecodeContract(raw contract.Value) error {
	object, err := contract.Object(raw)
	if err != nil {
		return err
	}

	var decoded errorSpan

	if err := contract.Fields(object, "end", "start"); err != nil {
		return err
	}

	if raw, present := object.Lookup("end"); present {
		if err := (func(raw contract.Value, value *uint32) error {
			if err := contract.Decode(raw, value); err != nil {
				return err
			}

			if *value < 0 || *value > 4294967295 {
				return fmt.Errorf("number outside schema range")
			}

			return nil
		})(raw, &decoded.End); err != nil {
			return fmt.Errorf("field %q: %w", "end", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "end")
	}

	if raw, present := object.Lookup("start"); present {
		if err := (func(raw contract.Value, value *uint32) error {
			if err := contract.Decode(raw, value); err != nil {
				return err
			}

			if *value < 0 || *value > 4294967295 {
				return fmt.Errorf("number outside schema range")
			}

			return nil
		})(raw, &decoded.Start); err != nil {
			return fmt.Errorf("field %q: %w", "start", err)
		}
	} else {
		return fmt.Errorf("missing required field %q", "start")
	}

	*value = decoded
	return nil
}

// parsePhase represents the ParsePhase contract.
type parsePhase string

const (
	parsePhaseBlock  parsePhase = "block"
	parsePhaseInline parsePhase = "inline"
	parsePhaseText   parsePhase = "text"
)

func (value *parsePhase) UnmarshalJSON(raw []byte) error {
	return value.DecodeContract(contract.JSON(raw))
}

func (value *parsePhase) DecodeContract(raw contract.Value) error {
	var decoded string
	if err := contract.Decode(raw, &decoded); err != nil {
		return err
	}

	if err := contract.Enum(decoded, "block", "inline", "text"); err != nil {
		return err
	}

	*value = parsePhase(decoded)
	return nil
}

func (value parsePhase) MarshalJSON() ([]byte, error) {
	if err := contract.Enum(string(value), "block", "inline", "text"); err != nil {
		return nil, err
	}

	return json.Marshal(string(value))
}

// ErrorCode identifies a native or host-side Markdown failure.
type ErrorCode = binding.ErrorCode

// ParsePhase identifies the parser stage that raised an error.
type ParsePhase = binding.ParsePhase

const (
	ErrorCodeInvalidUTF8       = ErrorCode("invalid_utf8")
	ErrorCodeInvalidRequest    = ErrorCode("invalid_request")
	ErrorCodeInvalidGrammar    = ErrorCode("invalid_grammar")
	ErrorCodeInvalidRuleOutput = ErrorCode("invalid_rule_output")
	ErrorCodeInvalidEdit       = ErrorCode("invalid_edit")
	ErrorCodeInvalidDocument   = ErrorCode("invalid_document")
	ErrorCodeMissingSyntax     = ErrorCode("missing_syntax")
	ErrorCodeInvalidMode       = ErrorCode("invalid_mode")
	ErrorCodeNotConfigured     = ErrorCode("not_configured")
	ErrorCodeResourceLimit     = ErrorCode("resource_limit")
	ErrorCodeInternalError     = ErrorCode("internal_error")
	ErrorCodeDisposed          = binding.ErrorCodeDisposed
	ErrorCodeTransportError    = binding.ErrorCodeTransportError
	ErrorCodeContractMismatch  = binding.ErrorCodeContractMismatch
	ErrorCodeCanceled          = binding.ErrorCodeCanceled
	ErrorCodeDeadlineExceeded  = binding.ErrorCodeDeadlineExceeded
	ParsePhaseBlock            = ParsePhase("block")
	ParsePhaseInline           = ParsePhase("inline")
	ParsePhaseText             = ParsePhase("text")
)

func decodeWireError(raw json.RawMessage) (*binding.Error, error) {
	var value wireError
	if err := json.Unmarshal(raw, &value); err != nil {
		return nil, err
	}

	result := &binding.Error{Code: ErrorCode(value.Code), Message: value.Message, Offset: value.Offset, Limit: value.Limit, Actual: value.Actual}

	if value.Resource != nil {
		result.Resource = *value.Resource
	}

	if value.Path != nil {
		result.Path = *value.Path
	}

	if value.Rule != nil {
		result.Rule = *value.Rule
	}

	if value.PayloadType != nil {
		result.PayloadType = *value.PayloadType
	}

	if result.Code == ErrorCodeResourceLimit && (result.Resource == "" || result.Limit == nil) {
		return nil, fmt.Errorf("resource_limit requires resource and limit")
	}

	if value.NodePath != nil {
		result.NodePath = *value.NodePath
	}

	if value.Phase != nil {
		result.Phase = ParsePhase(*value.Phase)
	}

	if value.Span != nil {
		result.Span = &ast.Span{Start: value.Span.Start, End: value.Span.End}
	}

	return result, nil
}
