use super::path::path_end;
use markdown_commonmark_contracts::{LinkDestination, LinkDestinationKind};
use markdown_parser::{ParseError, rules::Budget};
use markdown_syntax::url::{encode, label};
use regex::Regex;
use std::sync::LazyLock;

const DOMAIN_LABEL: &str =
    r"[^\p{P}\p{Z}\p{C}<>｜](?:(?:[^\p{P}\p{Z}\p{C}<>｜]|-)*[^\p{P}\p{Z}\p{C}<>｜])?";

pub(super) struct Match {
    pub start: usize,
    pub end: usize,
    pub destination: LinkDestination,
    pub label: String,
}

pub(super) fn bare_pattern(tld_pattern: Option<&str>) -> Regex {
    let host = format!(r"{DOMAIN_LABEL}(?:\.{DOMAIN_LABEL})*");
    let local = r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}";
    let mail_host = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";
    let mut pattern = format!(
        r"(?i)(?:(?:https?|ftp)://|(?P<relative>//))(?:[^\s@/\[\]()<>]{{1,50}}@)?(?P<host>{host}|\[[0-9a-f:.]+\])(?P<port>:[0-9]{{1,5}})?|(?P<mail>mailto:)?(?P<email>{local}@(?P<email_host>{mail_host}(?:\.{mail_host})+))"
    );

    if let Some(tld_pattern) = tld_pattern {
        pattern.push_str(&format!(
            r"|(?P<bare_host>{host}\.(?-u:{tld_pattern}))(?P<bare_port>:[0-9]{{1,5}})?"
        ));
    }

    Regex::new(&pattern).expect("valid linkify pattern")
}

pub(super) fn bare_at(
    text: &str,
    position: usize,
    budget: &mut Budget,
) -> Result<Option<Match>, ParseError> {
    static PATTERN: LazyLock<Regex> = LazyLock::new(|| bare_pattern(None));

    // Bound failed authority searches too. A slash after the scheme can only
    // start a path, whose own scanner accounts for discarded lookahead.
    let tail = &text[position..];
    let Some((scheme, rest)) = tail.split_once("//") else {
        return Ok(None);
    };

    let authority = rest
        .split(|ch: char| ch.is_whitespace() || ch.is_control() || "/()<>".contains(ch))
        .next()
        .unwrap_or_default();
    let length = scheme.len() + 2 + authority.len();
    budget.spend(length)?;

    if scheme.is_empty() {
        let host = authority.split(['?', '#']).next().unwrap_or_default();

        if !host.contains(['.', '[']) {
            return Ok(None);
        }
    }

    let Some(candidate) = PATTERN.captures(&tail[..length]) else {
        return Ok(None);
    };

    if candidate.get_match().start() != 0 {
        return Ok(None);
    }

    bare_match(text, candidate, position, budget)
}

pub(super) fn bare_urls(
    text: &str,
    pattern: &Regex,
    budget: &mut Budget,
) -> Result<Vec<Match>, ParseError> {
    let mut occupied = 0;
    let mut matches = vec![];

    for candidate in pattern.captures_iter(text) {
        let authority = candidate.get_match();
        if authority.start() < occupied {
            continue;
        }

        budget.spend(authority.len())?;

        if let Some(found) = bare_match(text, candidate, 0, budget)? {
            occupied = found.end;
            matches.push(found);
        }
    }

    Ok(matches)
}

fn bare_match(
    text: &str,
    candidate: regex::Captures<'_>,
    offset: usize,
    budget: &mut Budget,
) -> Result<Option<Match>, ParseError> {
    let matched = candidate.get_match();
    let start = offset + matched.start();
    let email = candidate.name("email");
    let relative = candidate.name("relative").is_some();
    let bare_host = candidate.name("bare_host");

    // Case-insensitive regex matching also accepts Unicode aliases of ASCII
    // letters. Bare email syntax uses the ASCII CommonMark character set.
    if email.is_some_and(|email| !email.as_str().is_ascii()) {
        return Ok(None);
    }

    let email = email.is_some();

    if text[..start].chars().next_back().is_some_and(|ch| {
        ch.is_ascii_alphanumeric()
            || if email {
                ".!#$%&'*+/=?^_`{|}~-@".contains(ch)
            } else if relative {
                "+-/:;.&\\".contains(ch)
            } else if bare_host.is_some() {
                ".-+_@/:<\\".contains(ch)
            } else {
                matches!(ch, '+' | '[')
            }
    }) {
        return Ok(None);
    }

    let Some(host) = candidate
        .name("host")
        .or_else(|| candidate.name("email_host"))
        .or(bare_host)
    else {
        return Ok(None);
    };

    let host_start = offset + host.start();
    let host = host.as_str();
    if relative && !host.contains('.') && !host.starts_with('[') {
        return Ok(None);
    }

    if host.starts_with('[')
        && host[1..host.len() - 1]
            .parse::<std::net::Ipv6Addr>()
            .is_err()
    {
        return Ok(None);
    }

    if host.split('.').any(|part| part.encode_utf16().count() > 63) {
        return Ok(None);
    }

    let port = candidate
        .name("port")
        .or_else(|| candidate.name("bare_port"));

    if port.is_some_and(|port| port.as_str()[1..].parse::<u16>().is_err()) {
        return Ok(None);
    }

    let end = offset + matched.end();

    static TERMINATOR: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?:[\p{P}\p{Z}\p{C}<>｜]|$)").expect("valid regular expression")
    });

    let prose_after_port =
        port.is_some() && text[end..].chars().next().is_some_and(|ch| !ch.is_ascii());
    if (!TERMINATOR.is_match(&text[end..]) && !prose_after_port)
        || text[end..].starts_with(['-', '_'])
        || bare_host.is_some() && text[end..].starts_with('@')
    {
        return Ok(None);
    }

    if text[end..].starts_with('.') {
        let tail = text[end..].trim_start_matches('.');
        budget.spend(text[end..].len() - tail.len())?;

        if tail.starts_with('-') || !TERMINATOR.is_match(tail) {
            return Ok(None);
        }
    }

    let end = if email {
        end
    } else {
        path_end(text, end, |work| budget.spend(work))?
    };
    let raw = &text[start..end];

    let (kind, url) = if relative {
        (
            LinkDestinationKind::SchemeRelative,
            encode(&format!(
                "https:{}{}{}",
                &text[start..host_start],
                host.to_ascii_lowercase(),
                &text[host_start + host.len()..end]
            )),
        )
    } else if bare_host.is_some() {
        (
            LinkDestinationKind::BareDomain,
            https_destination(host, &text[start + host.len()..end]),
        )
    } else if email && candidate.name("mail").is_none() {
        (LinkDestinationKind::Email, encode(&format!("mailto:{raw}")))
    } else {
        (LinkDestinationKind::Absolute, encode(raw))
    };

    Ok(Some(Match {
        start,
        end,
        destination: LinkDestination { kind, url },
        label: if email || bare_host.is_some() {
            raw.into()
        } else {
            label(raw)
        },
    }))
}

pub(super) fn destination(value: &str) -> Option<LinkDestination> {
    static AUTHORITY: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(&format!(
            r"^(?P<host>{DOMAIN_LABEL}(?:\.{DOMAIN_LABEL})+)(?::(?P<port>[0-9]{{1,5}}))?$"
        ))
        .expect("valid angle-domain authority pattern")
    });

    let (kind, value) = match value.strip_prefix("//") {
        Some(value) => (LinkDestinationKind::SchemeRelative, value),
        None => (LinkDestinationKind::BareDomain, value),
    };
    let authority_end = value.find(['/', '?', '#']).unwrap_or(value.len());
    let authority = &value[..authority_end];
    let matched = AUTHORITY.captures(authority)?;
    let host = matched.name("host")?.as_str();
    if host.split('.').any(|part| part.encode_utf16().count() > 63) {
        return None;
    }

    if let Some(port) = matched.name("port") {
        port.as_str().parse::<u16>().ok()?;
    }

    Some(LinkDestination {
        kind,
        url: https_destination(host, &value[host.len()..]),
    })
}

fn https_destination(host: &str, suffix: &str) -> String {
    encode(&format!("https://{}{suffix}", host.to_ascii_lowercase()))
}
