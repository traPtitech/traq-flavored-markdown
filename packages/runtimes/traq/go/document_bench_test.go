package traqruntime

import (
	"strings"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func BenchmarkDocument(b *testing.B) {
	ctx := b.Context()
	runtime, err := NewRuntime(ctx)
	if err != nil {
		b.Fatal(err)
	}
	defer runtime.Close()

	grammar, err := runtime.Compile(ctx, traqprofile.V1())
	if err != nil {
		b.Fatal(err)
	}
	defer grammar.Close()

	parser, err := grammar.WithOutput(ctx, markdown.AST())
	if err != nil {
		b.Fatal(err)
	}

	defer parser.Close()
	syntax, err := grammar.WithOutput(ctx, markdown.AST().WithSyntax())
	if err != nil {
		b.Fatal(err)
	}
	defer syntax.Close()

	source := strings.Repeat("## 日😀\n\n> **bold** and [link](https://example.com) :stamp:\n\n- a\n- b\n\n", 40)

	b.Run("AST", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			if _, err := parser.Parse(ctx, source); err != nil {
				b.Fatal(err)
			}
		}
	})

	b.Run("DecodePayload", func(b *testing.B) {
		doc, err := parser.Parse(ctx, source)
		if err != nil {
			b.Fatal(err)
		}

		outputs := make([]markdown.Payload, doc.NodeCount())

		for node := range doc.Nodes() {
			outputs[node.ID()] = traqprofile.NewPayload(node.Kind())
		}

		b.ReportAllocs()

		for b.Loop() {
			for node := range doc.Nodes() {
				if err := node.DecodePayload(outputs[node.ID()]); err != nil {
					b.Fatal(err)
				}
			}
		}
	})

	b.Run("Syntax", func(b *testing.B) {
		b.ReportAllocs()

		for b.Loop() {
			if _, err := syntax.Parse(ctx, source); err != nil {
				b.Fatal(err)
			}
		}
	})
}
