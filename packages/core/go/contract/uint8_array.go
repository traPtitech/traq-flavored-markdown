package contract

import "strconv"

// Uint8Array keeps uint8 lists numeric on the wire. encoding/json treats []uint8 as base64.
type Uint8Array []uint8

func (values Uint8Array) MarshalJSON() ([]byte, error) {
	raw := []byte{'['}

	for i, value := range values {
		if i > 0 {
			raw = append(raw, ',')
		}

		raw = strconv.AppendUint(raw, uint64(value), 10)
	}

	return append(raw, ']'), nil
}

func (values *Uint8Array) UnmarshalJSON(raw []byte) error {
	return Array(JSON(raw), values, Decode[uint8])
}
