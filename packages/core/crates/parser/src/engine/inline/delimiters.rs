// Pairing follows markdown-it 14.3.0; see THIRD_PARTY_NOTICES.md.
use super::token::{Delimiter, Token, TokenKind};
use crate::{ParseError, engine::Budget};

pub(super) fn balance(
    tokens: &mut [Token],
    delimiters: &mut [Delimiter],
    budget: &mut Budget,
) -> Result<(), ParseError> {
    pair_delimiters(delimiters, budget)?;
    mark_pairs(tokens, delimiters, budget)
}

fn pair_delimiters(delimiters: &mut [Delimiter], budget: &mut Budget) -> Result<(), ParseError> {
    let mut lower_bounds = std::collections::HashMap::<((usize, u8), u8), isize>::new();
    let mut jumps = vec![0; delimiters.len()];
    let (mut run_start, mut previous_token) = (0, None);

    for closer_index in 0..delimiters.len() {
        budget.spend(1)?;

        if delimiters[run_start].key != delimiters[closer_index].key
            || previous_token != delimiters[closer_index].token.checked_sub(1)
        {
            run_start = closer_index;
        }

        previous_token = Some(delimiters[closer_index].token);

        if !delimiters[closer_index].run.close {
            continue;
        }

        let closing = delimiters[closer_index];
        let class = (closing.policy.cache_class)(closing.run);
        let bottom = lower_bounds.entry((closing.key, class)).or_insert(-1);
        let minimum = *bottom;
        let mut opener = run_start as isize - jumps[run_start] as isize - 1;
        let mut new_min = opener;

        while opener > minimum {
            budget.spend(1)?;

            let opener_index = opener as usize;
            let opening = delimiters[opener_index];

            if opening.key == closing.key
                && opening.run.open
                && opening.closer.is_none()
                && (closing.policy.accepts)(opening.run, closing.run)
            {
                let jump = if opener_index > 0 && !delimiters[opener_index - 1].run.open {
                    jumps[opener_index - 1] + 1
                } else {
                    0
                };

                jumps[closer_index] = closer_index - opener_index + jump;
                jumps[opener_index] = jump;

                delimiters[closer_index].run.open = false;
                delimiters[opener_index].closer = Some(closer_index);
                delimiters[opener_index].run.close = false;

                new_min = -1;
                previous_token = None;

                break;
            }

            opener -= jumps[opener_index] as isize + 1;
        }

        if new_min != -1 {
            *bottom = new_min;
        }
    }

    Ok(())
}

fn mark_pairs(
    tokens: &mut [Token],
    delimiters: &[Delimiter],
    budget: &mut Budget,
) -> Result<(), ParseError> {
    let mut opener = delimiters.len();

    while opener > 0 {
        budget.spend(1)?;
        opener -= 1;

        let Some(closer) = delimiters[opener].closer else {
            continue;
        };

        let policy = delimiters[opener].policy;
        let combined = policy.combined.filter(|_| {
            opener > 0
                && closer + 1 < delimiters.len()
                && delimiters[opener - 1].closer == Some(closer + 1)
                && delimiters[opener - 1].key == delimiters[opener].key
                && delimiters[opener - 1].token + 1 == delimiters[opener].token
                && delimiters[closer].token + 1 == delimiters[closer + 1].token
        });

        let open_token = delimiters[opener].token;
        let close_token = delimiters[closer].token;

        let make = combined.unwrap_or(policy.single);

        tokens[open_token].kind = TokenKind::Open(make);
        tokens[close_token].kind = TokenKind::Close;

        if combined.is_some() {
            tokens[open_token].start = tokens[delimiters[opener - 1].token].start;
            tokens[close_token].end = tokens[delimiters[closer + 1].token].end;
            tokens[delimiters[opener - 1].token].kind = TokenKind::Empty;
            tokens[delimiters[closer + 1].token].kind = TokenKind::Empty;
            opener -= 1;
        }
    }

    Ok(())
}
