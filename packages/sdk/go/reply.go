package markdown

import (
	"encoding/json"
	"fmt"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

type documentOutput uint8

const (
	noDocument documentOutput = iota
	documentOnly
	documentWithSyntax
)

// A parse reply is validated under the session lock, before binding host payloads.
type parseReply struct {
	frame  *ast.Frame
	syntax SyntaxRecords
	parts  []json.RawMessage
}

func readDocument(layout *ast.Layout, raw []byte, source string) (*ast.Frame, error) {
	frame, err := layout.ReadFrame(raw, source)
	if err != nil {
		return nil, err
	}

	if frame.Source() != source {
		return nil, contract.ErrBinary
	}

	return frame, nil
}

// A nil resultCount means no projection was requested. Even a zero-job projection returns an array.
func readParseReply(layout *ast.Layout, raw []byte, source string, output documentOutput, resultCount *int) (parseReply, error) {
	if len(raw) < contract.ReplySize || contract.Reply(raw).Magic() != contract.ReplyMagic {
		return parseReply{}, fmt.Errorf("invalid TFMR header")
	}

	header := contract.Reply(raw)
	r := contract.BinaryReader{Data: raw[contract.ReplySize:]}
	document := r.Take(int(header.Document()))
	syntax := r.Take(int(header.Syntax()))
	results := r.Take(int(header.Results()))

	hasDocument, hasSyntax, hasResults := len(document) != 0, len(syntax) != 0, len(results) != 0
	if r.Finish() != nil || hasDocument != (output != noDocument) ||
		hasSyntax != (output == documentWithSyntax) || hasResults != (resultCount != nil) {
		return parseReply{}, fmt.Errorf("unexpected TFMR sections")
	}

	var reply parseReply
	var err error

	if hasDocument {
		reply.frame, err = readDocument(layout, document, source)
		if err != nil {
			return parseReply{}, err
		}
	}

	if hasSyntax {
		reply.syntax, err = readSyntax(syntax, reply.frame.NodeCount())
		if err != nil {
			return parseReply{}, err
		}

		if err := validateSyntax(reply.frame, reply.syntax); err != nil {
			return parseReply{}, err
		}
	}

	if resultCount != nil {
		if err := contract.ValidateJSON(results); err != nil {
			return parseReply{}, err
		}

		reply.parts, err = decodeJSON[[]json.RawMessage](results)
		if err != nil || reply.parts == nil || len(reply.parts) != *resultCount {
			return parseReply{}, fmt.Errorf("malformed Wasm document projections")
		}
	}

	return reply, nil
}
