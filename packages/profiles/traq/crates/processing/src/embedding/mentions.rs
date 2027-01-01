use markdown_traq_contracts::ReferenceKind;

const MAX_USER_CHARS: usize = 32;
const MAX_GROUP_CHARS: usize = 30;

/// Each successive prefix removes at least one character of the longest match.
pub const MAX_PREFIXES_PER_TARGET: usize = if MAX_USER_CHARS > MAX_GROUP_CHARS {
    MAX_USER_CHARS
} else {
    MAX_GROUP_CHARS
};

fn user_byte(byte: &u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-')
}

pub(super) fn longest(tail: &str) -> &str {
    let user = tail
        .bytes()
        .take(MAX_USER_CHARS)
        .take_while(user_byte)
        .count();
    let group = tail
        .chars()
        .take(MAX_GROUP_CHARS)
        .take_while(|ch| !ch.is_whitespace() && !matches!(ch, '@' | '＠' | '#' | '＃' | ':' | '：'))
        .map(char::len_utf8)
        .sum::<usize>();

    &tail[..user.max(group)]
}

/// A user wins a tie with a group of the same name.
pub(super) fn prefixes(name: &str) -> impl Iterator<Item = (&str, &'static [ReferenceKind])> {
    use ReferenceKind::{Group, User};

    let user_end = name.bytes().take_while(user_byte).count();
    let mut length = name.chars().count();

    name.char_indices().rev().map(move |(start, ch)| {
        let end = start + ch.len_utf8();
        let kinds: &'static [ReferenceKind] = if end > user_end {
            &[Group]
        } else if length > MAX_GROUP_CHARS {
            &[User]
        } else {
            &[User, Group]
        };

        length -= 1;
        (&name[..end], kinds)
    })
}
