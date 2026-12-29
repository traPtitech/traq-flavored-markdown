use markdown_traq_contracts::ReferenceKind;

const MAX_USER_CHARS: usize = 32;
const MAX_GROUP_CHARS: usize = 30;

/// Longest prefix first. A user wins a tie with a group of the same name.
pub(super) fn emit_candidates(tail: &str, mut emit: impl FnMut(ReferenceKind, &str)) {
    let mut length = 0;
    let mut end = 0;

    for ch in tail.chars().take(MAX_USER_CHARS.max(MAX_GROUP_CHARS)) {
        if ch.is_whitespace() || matches!(ch, '@' | '＠' | '#' | '＃' | ':' | '：') {
            break;
        }

        end += ch.len_utf8();
        length += 1;
    }

    let name = &tail[..end];
    let user_end = name
        .bytes()
        .take_while(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
        .count();

    for (start, ch) in name.char_indices().rev() {
        let prefix = &name[..start + ch.len_utf8()];

        if length <= MAX_USER_CHARS && prefix.len() <= user_end {
            emit(ReferenceKind::User, prefix);
        }

        if length <= MAX_GROUP_CHARS {
            emit(ReferenceKind::Group, prefix);
        }

        length -= 1;
    }
}
