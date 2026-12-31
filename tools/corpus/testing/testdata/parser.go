package message

type Parsed string

func SetOrigin(string) {}

func Parse(source string) Parsed {
	return Parsed(source)
}

func (source Parsed) NotificationText() string {
	return string(source)
}
