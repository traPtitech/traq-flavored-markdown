package ast

import "encoding/json"

// PayloadJSON returns a copy of the wire payload.
func (n Node) PayloadJSON() []byte {
	raw, err := json.Marshal(jsonValue(n.record().data.expanded()))
	if err != nil {
		panic(err)
	}

	return raw
}

func (d Document) JSON() []byte {
	if !d.IsValid() {
		return nil
	}

	raw, _ := json.Marshal(struct {
		Source   string `json:"source"`
		Children []Node `json:"children"`
	}{d.source, append([]Node{}, d.Children()...)})
	return raw
}

func (d Document) MarshalJSON() ([]byte, error) {
	if !d.IsValid() {
		return nil, invalid("$", "document is required")
	}

	return d.JSON(), nil
}

// DecodeDocument imports a JSON document into preorder storage.
func DecodeDocument(raw []byte, factory func(string) Payload) (Document, error) {
	return decodeOwnedDocument(raw, factory)
}

func (n Node) MarshalJSON() ([]byte, error) {
	return json.Marshal(struct {
		Kind     string          `json:"kind"`
		Span     Span            `json:"span"`
		Data     json.RawMessage `json:"data"`
		Children []Node          `json:"children,omitempty"`
	}{n.Kind(), n.Span(), n.PayloadJSON(), n.Children()})
}
