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

fn host_pattern() -> String {
    format!(r"{DOMAIN_LABEL}(?:\.{DOMAIN_LABEL})*")
}

fn url_pattern(host: &str) -> String {
    format!(
        r"(?:(?:https?|ftp)://|(?P<relative>//))(?:[^\s@/\[\]()<>]{{1,50}}@)?(?P<host>{host}|\[[0-9a-f:.]+\])(?::(?P<port>[0-9]{{1,5}}))?"
    )
}

pub(super) fn bare_pattern(tld_pattern: Option<&str>) -> Regex {
    let host = host_pattern();
    let url = url_pattern(&host);
    let local = r"[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}";
    let mail_host = r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?";
    let mut pattern = format!(
        r"(?i){url}|(?P<mail>mailto:)?(?P<email>{local}@(?P<email_host>{mail_host}(?:\.{mail_host})+))"
    );

    if let Some(tld_pattern) = tld_pattern {
        pattern.push_str(&format!(
            r"|(?P<bare_host>{host}\.(?-u:{tld_pattern}))(?::(?P<bare_port>[0-9]{{1,5}}))?"
        ));
    }

    Regex::new(&pattern).expect("valid linkify pattern")
}

pub(super) fn bare_at(
    text: &str,
    position: usize,
    budget: &mut Budget,
) -> Result<Option<Match>, ParseError> {
    static PATTERN: LazyLock<Regex> = LazyLock::new(|| {
        let url = url_pattern(&host_pattern());
        Regex::new(&format!("(?i)^{url}")).expect("valid inline URL pattern")
    });

    let tail = &text[position..];
    let Some(prefix) = ["http://", "https://", "ftp://", "//"]
        .into_iter()
        .find(|prefix| {
            tail.get(..prefix.len())
                .is_some_and(|value| value.eq_ignore_ascii_case(prefix))
        })
    else {
        return Ok(None);
    };

    let relative = prefix == "//";
    if text[..position]
        .chars()
        .next_back()
        .is_some_and(|ch| blocks_url(ch, relative))
    {
        return Ok(None);
    }

    // Bound failed authority searches too. A slash after the scheme can only
    // start a path, whose own scanner accounts for discarded lookahead.
    let authority = tail[prefix.len()..]
        .split(|ch: char| ch.is_whitespace() || ch.is_control() || "/()<>".contains(ch))
        .next()
        .unwrap_or_default();
    let length = prefix.len() + authority.len();
    budget.spend(length)?;

    if relative {
        let host = authority.split(['?', '#']).next().unwrap_or_default();

        if !host.contains(['.', '[']) {
            return Ok(None);
        }
    }

    let Some(candidate) = PATTERN.captures(&tail[..length]) else {
        return Ok(None);
    };

    finish_match(text, candidate, position, |work| budget.spend(work))
}

fn blocks_url(ch: char, relative: bool) -> bool {
    ch.is_ascii_alphanumeric()
        || if relative {
            "+-/:;.&\\".contains(ch)
        } else {
            matches!(ch, '+' | '[')
        }
}

fn valid_authority(host: &str, port: Option<regex::Match<'_>>) -> bool {
    host.split('.')
        .all(|part| part.encode_utf16().count() <= 63)
        && port.is_none_or(|port| port.as_str().parse::<u16>().is_ok())
}

pub(super) fn text_match(
    text: &str,
    candidate: regex::Captures<'_>,
    spend: impl FnMut(usize) -> Result<(), ParseError>,
) -> Result<Option<Match>, ParseError> {
    let email = candidate.name("email");

    // Case-insensitive regex matching also accepts Unicode aliases of ASCII
    // letters. Bare email syntax uses the ASCII CommonMark character set.
    if email.is_some_and(|email| !email.as_str().is_ascii()) {
        return Ok(None);
    }

    let email = email.is_some();

    if text[..candidate.get_match().start()]
        .chars()
        .next_back()
        .is_some_and(|ch| {
            if email {
                ch.is_ascii_alphanumeric() || ".!#$%&'*+/=?^_`{|}~-@".contains(ch)
            } else if candidate.name("bare_host").is_some() {
                ch.is_ascii_alphanumeric() || ".-+_@/:<\\".contains(ch)
            } else {
                blocks_url(ch, candidate.name("relative").is_some())
            }
        })
    {
        return Ok(None);
    }

    finish_match(text, candidate, 0, spend)
}

fn finish_match(
    text: &str,
    candidate: regex::Captures<'_>,
    offset: usize,
    mut spend: impl FnMut(usize) -> Result<(), ParseError>,
) -> Result<Option<Match>, ParseError> {
    let matched = candidate.get_match();
    let start = offset + matched.start();
    let email = candidate.name("email").is_some();
    let relative = candidate.name("relative").is_some();
    let bare_host = candidate.name("bare_host");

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

    let port = candidate
        .name("port")
        .or_else(|| candidate.name("bare_port"));

    if !valid_authority(host, port) {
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
        spend(text[end..].len() - tail.len())?;

        if tail.starts_with('-') || !TERMINATOR.is_match(tail) {
            return Ok(None);
        }
    }

    let end = if email {
        end
    } else {
        path_end(text, end, spend)?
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
    if !valid_authority(host, matched.name("port")) {
        return None;
    }

    Some(LinkDestination {
        kind,
        url: https_destination(host, &value[host.len()..]),
    })
}

fn https_destination(host: &str, suffix: &str) -> String {
    encode(&format!("https://{}{suffix}", host.to_ascii_lowercase()))
}
