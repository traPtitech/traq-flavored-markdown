package integration

import (
	"context"
	"testing"
	"time"

	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestPayloadFactoryMayReenterParser(t *testing.T) {
	ctx := t.Context()

	var parser *markdown.Parser
	entered := false
	options := traqprofile.RuntimeOptions()
	options.Payloads = func(kind string) markdown.Payload {
		if !entered {
			entered = true
			nestedCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()

			nested, err := parser.ParseInline(nestedCtx, "inner")
			if err != nil || nested.Source() != "inner" {
				t.Fatalf("nested parse failed: %v", err)
			}
		}

		return traqprofile.NewPayload(kind)
	}

	runtime, err := markdown.NewRuntime(ctx, readWasm(t), options)
	if err != nil {
		t.Fatal(err)
	}
	defer runtime.Close()

	parser, err = runtime.NewParser(ctx, traqGrammar)
	if err != nil {
		t.Fatal(err)
	}

	document, err := parser.Parse(ctx, "outer")
	if err != nil || !entered || document.Source() != "outer" {
		t.Fatalf("outer parse failed: %v", err)
	}
}
