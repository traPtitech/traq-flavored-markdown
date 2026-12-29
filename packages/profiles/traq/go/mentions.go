package traqprofile

import (
	"encoding/hex"
	"strings"
)

func referenceID(raw string) ([16]byte, bool) {
	var id [16]byte

	if strings.HasPrefix(raw, "{") && strings.HasSuffix(raw, "}") {
		raw = raw[1 : len(raw)-1]
	} else {
		raw = strings.TrimPrefix(raw, "urn:uuid:")
	}

	if len(raw) == 36 && raw[8] == '-' && raw[13] == '-' && raw[18] == '-' && raw[23] == '-' {
		raw = raw[:8] + raw[9:13] + raw[14:18] + raw[19:23] + raw[24:]
	}

	if len(raw) != 32 {
		return id, false
	}

	_, err := hex.Decode(id[:], []byte(raw))
	return id, err == nil
}

// MentionsUser matches direct and group mentions by UUID, skipping invalid IDs independently.
func MentionsUser(mentions, groupMentions []string, userID string, groupIDs []string) bool {
	if user, ok := referenceID(userID); ok {
		for _, raw := range mentions {
			if id, valid := referenceID(raw); valid && id == user {
				return true
			}
		}
	}

	if len(groupMentions) == 0 || len(groupIDs) == 0 {
		return false
	}

	mentioned := make(map[[16]byte]bool, len(groupMentions))

	for _, raw := range groupMentions {
		if id, ok := referenceID(raw); ok {
			mentioned[id] = true
		}
	}

	for _, raw := range groupIDs {
		if id, ok := referenceID(raw); ok && mentioned[id] {
			return true
		}
	}

	return false
}
