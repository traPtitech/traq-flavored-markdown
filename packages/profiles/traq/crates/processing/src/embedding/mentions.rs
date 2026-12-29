use markdown_traq_contracts::ReferenceKind;

const MAX_USER_CHARS: usize = 32;
const MAX_GROUP_CHARS: usize = 30;
const TRAILING_PUNCTUATION: &str = ".,!?;:。、！？：；)]}）】」』〉》";

pub(super) fn collect(tail: &str, mut emit: impl FnMut(ReferenceKind, &str)) {
    let end = tail
        .find(|c: char| c.is_whitespace() || matches!(c, '@' | '＠'))
        .unwrap_or(tail.len());
    let whole = &tail[..end];
    let trimmed = whole.trim_end_matches(|c| TRAILING_PUNCTUATION.contains(c));

    // Punctuation can belong to a group name, so let the directory decide first.
    if whole != trimmed {
        lookup(whole, &mut emit);
    }

    if trimmed.is_empty() {
        return;
    }

    lookup(trimmed, &mut emit);

    // Japanese suffixes can follow a user name. A dotted name must resolve as a whole.
    if !trimmed.contains('.') {
        let prefix = trimmed.bytes().take_while(|&byte| user_char(byte)).count();

        if (1..=MAX_USER_CHARS).contains(&prefix) && prefix < trimmed.len() {
            emit(ReferenceKind::User, &trimmed[..prefix]);
        }
    }
}

fn lookup(name: &str, emit: &mut impl FnMut(ReferenceKind, &str)) {
    if name.len() <= MAX_USER_CHARS && name.bytes().all(user_char) {
        emit(ReferenceKind::User, name);
    }

    if name.chars().count() <= MAX_GROUP_CHARS && !name.contains(['#', '＃', ':', '：']) {
        emit(ReferenceKind::Group, name);
    }
}

fn user_char(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-')
}
