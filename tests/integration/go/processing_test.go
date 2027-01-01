package integration

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"

	"github.com/traPtitech/traq-flavored-markdown/packages/core/go/ast"
	"github.com/traPtitech/traq-flavored-markdown/packages/profiles/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/runtimes/traq/go"
	"github.com/traPtitech/traq-flavored-markdown/packages/sdk/go"
)

func TestASTConsumers(t *testing.T) {
	ctx := t.Context()
	runtime := newRuntime(t)
	grammar := compileGrammar(t, runtime, traqprofile.V1())
	parser := withOutput(t, grammar, markdown.AST())

	parse := func(source string) markdown.Document {
		t.Helper()
		doc, err := parser.Parse(ctx, source)

		if err != nil {
			t.Fatal(err)
		}

		return doc
	}

	extract := prepare(t, runtime, traqruntime.ExtractMessage(traqruntime.MessageExtractorOptions{Origin: "https://q.example.test"}))
	render := prepare(t, runtime, traqruntime.PlainText(traqruntime.PlainTextRendererOptions{Origin: "https://q.example.test"}))
	plain := prepare(t, runtime, traqruntime.PlainText(traqruntime.PlainTextRendererOptions{}))

	raw, err := os.ReadFile("../../fixtures/traq/processing-plain-text.json")

	if err != nil {
		t.Fatal(err)
	}

	var fixtures []struct {
		Name      string
		Source    string
		PlainText string `json:"plainText"`
	}

	if err := json.Unmarshal(raw, &fixtures); err != nil {
		t.Fatal(err)
	}

	if len(fixtures) != 787 {
		t.Fatal(len(fixtures))
	}

	for _, fixture := range fixtures {
		text, err := render.Process(ctx, parse(fixture.Source))

		if err != nil || text != fixture.PlainText {
			t.Fatalf("%s: got %q, want %q: %v", fixture.Name, text, fixture.PlainText, err)
		}
	}

	const id = "00000000-0000-0000-0000-000000000001"
	const user = `!{"type":"user","id":"` + id + `","raw":"@alice"}`

	document := parse("**" + user + "** !!" + user + "!! `" + user + "`")
	original := documentJSON(t, document)

	result, err := extract.Process(ctx, document)

	if err != nil {
		t.Fatal(err)
	}

	text, err := render.Process(ctx, document)

	if err != nil || text != "@alice ██████ "+user || !reflect.DeepEqual(result.References.Mentions, []string{id, id}) || !strings.HasPrefix(result.MessageMarkdown, "**@alice**") {
		t.Fatalf("%+v %q %v", result, text, err)
	}

	after := documentJSON(t, document)

	if string(after) != string(original) {
		t.Fatal("consumers changed document")
	}

	t.Run("adjacent edits are applied to the original source", func(t *testing.T) {
		doc, err := parser.ParseInline(ctx, user+" "+user)

		if err != nil {
			t.Fatal(err)
		}

		result, err := extract.Process(ctx, doc)
		if err != nil || result.MessageMarkdown != "@alice @alice" {
			t.Fatalf("source edits: %+v %v", result, err)
		}
	})

	url := "https://q.example.test/files/" + id

	if text, err := plain.Process(ctx, parse(url)); err != nil || text != url {
		t.Fatalf("%q %v", text, err)
	}

	common := traqprofile.CommonMark()
	for _, test := range []struct {
		grammar    markdown.Grammar
		commonmark bool
	}{{common, true}, {traqprofile.V1(), false}, {common, true}} {
		compiled := compileGrammar(t, runtime, test.grammar)
		p := withOutput(t, compiled, markdown.AST())

		doc, err := p.Parse(ctx, user+" !!secret!!")

		if err != nil {
			t.Fatal(err)
		}

		r, err := extract.Process(ctx, doc)

		if err != nil {
			t.Fatal(err)
		}

		text, err := render.Process(ctx, doc)

		if err != nil {
			t.Fatal(err)
		}

		if test.commonmark {
			if len(r.References.Mentions) != 0 || text != user+" !!secret!!" {
				t.Fatalf("%+v %q", r, text)
			}
		} else if len(r.References.Mentions) != 1 || text != "@alice ██████" {
			t.Fatalf("%+v %q", r, text)
		}

		compiled.Close()
	}

	for _, invalid := range []markdown.Document{nil, ast.Document{}, &ast.Document{}} {
		if _, err := render.Process(ctx, invalid); err == nil {
			t.Fatal("rendered invalid AST")
		}

		if _, err := extract.Process(ctx, invalid); err == nil {
			t.Fatal("extracted invalid AST")
		}
	}

	if _, err := runtime.Prepare(ctx, traqruntime.ExtractMessage(traqruntime.MessageExtractorOptions{Origin: strings.Repeat("x", 2049)})); err == nil {
		t.Fatal("accepted oversized origin")
	}

	if _, err := runtime.Prepare(ctx, traqruntime.PlainText(traqruntime.PlainTextRendererOptions{Origin: strings.Repeat("x", 2049)})); err == nil {
		t.Fatal("accepted oversized origin")
	}

	large := parse(strings.Repeat("x", 60000))

	if r, err := extract.Process(ctx, large); err != nil || r.MessageMarkdown != large.Source() {
		t.Fatalf("large AST: %v", err)
	}

	if text, err := render.Process(ctx, large); err != nil || text != large.Source() {
		t.Fatalf("large AST: %v", err)
	}

	canceled, cancel := context.WithCancel(ctx)
	cancel()

	if _, err := extract.Process(canceled, document); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}

	if _, err := render.Process(canceled, document); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}

	var wg sync.WaitGroup

	for range 8 {
		wg.Add(1)

		go func() {
			defer wg.Done()

			for range 8 {
				if r, err := extract.Process(ctx, document); err != nil || !reflect.DeepEqual(r, result) {
					t.Errorf("concurrent extraction: %v", err)
					return
				}

				if text, err := render.Process(ctx, document); err != nil || text != "@alice ██████ "+user {
					t.Errorf("concurrent rendering: %v", err)
					return
				}
			}
		}()
	}

	wg.Wait()
	extract.Close()
	extract.Close()

	if _, err := extract.Process(ctx, document); err == nil {
		t.Fatal("closed extraction processor accepted document")
	}

	if _, err := render.Process(ctx, document); err != nil {
		t.Fatal(err)
	}

	render.Close()
	render.Close()

	if _, err := render.Process(ctx, document); err == nil {
		t.Fatal("closed text processor accepted document")
	}

	if _, err := plain.Process(ctx, document); err != nil {
		t.Fatal(err)
	}

	runtime.Close()

	if _, err := plain.Process(ctx, document); err == nil {
		t.Fatal("runtime left text processor open")
	}

	if _, err := runtime.Prepare(ctx, traqruntime.ExtractMessage(traqruntime.MessageExtractorOptions{})); err == nil {
		t.Fatal("closed runtime accepted creation")
	}

	if _, err := runtime.Prepare(ctx, traqruntime.PlainText(traqruntime.PlainTextRendererOptions{})); err == nil {
		t.Fatal("closed runtime accepted creation")
	}
}
