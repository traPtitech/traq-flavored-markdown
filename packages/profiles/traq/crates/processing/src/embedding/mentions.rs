use markdown_traq_contracts::ReferenceKind;

pub(super) fn collect(tail: &str, mut emit: impl FnMut(ReferenceKind, &str)) {
    // Name grammar only: Markdown boundaries were determined by the parser.
    let length = tail
        .chars()
        .take_while(|c| !c.is_whitespace() && !matches!(c, '@' | '＠' | '.'))
        .take(32)
        .map(char::len_utf8)
        .sum::<usize>();

    if tail[length..].starts_with('.') {
        return;
    }

    let name = tail[..length].trim_end_matches(':');
    if name.is_empty() {
        return;
    }

    emit(ReferenceKind::User, name);
    emit(ReferenceKind::Group, name);

    let prefix = name
        .bytes()
        .take_while(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
        .count();

    if prefix > 0 && prefix < name.len() {
        emit(ReferenceKind::User, &name[..prefix]);
    }
}
