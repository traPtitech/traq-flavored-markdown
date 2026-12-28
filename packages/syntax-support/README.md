# Shared Rust syntax conventions

`markdown-syntax` provides CommonMark-style delimiter flanking, URL encoding
and decoding, and interruption contexts used by cooperating block rules.
Plugins opt into these conventions while defining their own rules and payloads.

Use `delimiters::angle_autolink` for a link written as `<...>`. It scans the
content under the parser's work budget and records the opening and closing
markers for accepted links. The plugin decides which destinations to accept
and how to represent each link and its label.
