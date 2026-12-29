// Code generated from the projection contract. DO NOT EDIT.

package wasm

func prepareParserRole(op Operation) operationRole {
	return operationRole{op: op, input: "json", result: "configuration", params: []string{"i32"}}
}

func parsePreparedRole(op Operation) operationRole {
	return operationRole{op: op, input: "text", result: "processing", params: []string{"i32", "i32"}}
}

func dropParserRole(op Operation) operationRole {
	return operationRole{op: op, input: "text", result: "configuration", params: []string{"i32"}}
}

func configureProcessorRole(op Operation) operationRole {
	return operationRole{op: op, input: "json", result: "configuration", params: []string{}}
}

func processRole(op Operation) operationRole {
	return operationRole{op: op, input: "document", result: "processing", params: []string{}}
}
