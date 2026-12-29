// Code generated from the projection contract. DO NOT EDIT.

package markdown

type documentOutput uint8

const (
	noDocument documentOutput = iota
	documentOnly
	documentWithSyntax
)

var documentModes = [...]string{"omit", "plain", "withSyntax"}
