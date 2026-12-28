// Code generated from the projection contract. DO NOT EDIT.

package wasm

func prepareParserRole(op Operation) operationRole {
	return operationRole{op, "json", "configuration", 1}
}

func parsePreparedRole(op Operation) operationRole {
	return operationRole{op, "text", "processing", 2}
}

func dropParserRole(op Operation) operationRole {
	return operationRole{op, "text", "configuration", 1}
}

func configureProcessorRole(op Operation) operationRole {
	return operationRole{op, "json", "configuration", 0}
}

func processRole(op Operation) operationRole {
	return operationRole{op, "document", "processing", 0}
}
