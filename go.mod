module github.com/traPtitech/traq-flavored-markdown

go 1.27.0

require github.com/tetratelabs/wazero v1.12.0

require golang.org/x/sys v0.49.0 // indirect

ignore (
	./target
	./tools/corpus/comparison/go-app
	node_modules
	test-results
)
