package wasm

import (
	"bytes"
	"encoding/json"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

func decodeSuccess[T any](i *Instance, raw []byte, decode func([]byte) (T, error)) (T, error) {
	result, err := decode(raw)
	if err != nil {
		var zero T
		return zero, i.poison(causedFailure(ErrorCodeTransportError, err))
	}

	return result, nil
}

func decodeReply(output []byte, operation Operation, contractID string, decodeError func(json.RawMessage) (*Error, error)) (json.RawMessage, error) {
	malformed := func() (json.RawMessage, error) { return nil, failure(ErrorCodeTransportError, "malformed Wasm reply") }

	binaryReply := true
	switch operation.Result {
	case "document":
		if len(output) >= contract.HeaderSize && contract.Header(output).Magic() == contract.DocumentMagic {
			return bytes.Clone(output), nil
		}
	case "syntax", "processing":
		if len(output) >= contract.ReplySize && contract.Reply(output).Magic() == contract.ReplyMagic {
			return bytes.Clone(output), nil
		}
	default:
		binaryReply = false
	}

	if contract.ValidateJSON(output) != nil {
		return malformed()
	}

	var reply map[string]json.RawMessage
	if json.Unmarshal(output, &reply) != nil || len(reply) != 1 {
		return malformed()
	}

	if raw, ok := reply["error"]; ok {
		if decodeError == nil {
			return malformed()
		}

		result, err := decodeError(raw)
		if err != nil || result == nil || result.Message == "" {
			return malformed()
		}

		return nil, result
	}

	raw, ok := reply["ok"]
	if !ok || binaryReply {
		return malformed()
	}

	if operation.Configuration {
		var config map[string]json.RawMessage
		var received string
		if json.Unmarshal(raw, &config) != nil || len(config) != 1 || json.Unmarshal(config["contractId"], &received) != nil || received == "" {
			return malformed()
		}

		if received != contractID {
			return nil, failure(ErrorCodeContractMismatch, "Wasm contract does not match this SDK")
		}
	}

	if operation.Result == "text" {
		var text string
		if json.Unmarshal(raw, &text) != nil {
			return malformed()
		}
	}

	if bytes.Equal(raw, []byte("null")) {
		return malformed()
	}

	return raw, nil
}
