use super::{Result, Writer};
use markdown_ast::Span;
use markdown_parser::syntax::{MarkerKind, ParsedSyntax, SyntaxMarker};
use markdown_runtime_frame::Marker;

fn spans(out: &mut Writer, values: &[Span]) -> Result<()> {
    out.count(values.len())?;

    for span in values {
        out.count(span.start)?;
        out.count(span.end)?;
    }

    Ok(())
}

fn markers(out: &mut Writer, values: &[SyntaxMarker]) -> Result<()> {
    out.count(values.len())?;

    for marker in values {
        match marker {
            SyntaxMarker::Marker {
                kind,
                spans: ranges,
            } => {
                out.byte(match kind {
                    MarkerKind::Open => Marker::Open,
                    MarkerKind::Close => Marker::Close,
                    MarkerKind::Info => Marker::Info,
                    MarkerKind::Separator => Marker::Separator,
                    MarkerKind::Definition => Marker::Definition,
                } as u8)?;

                spans(out, ranges)?;
            }

            SyntaxMarker::Prefix {
                spans: ranges,
                columns,
                text,
            } => {
                out.byte(Marker::Prefix as u8)?;
                spans(out, ranges)?;
                out.count(*columns)?;
                out.string(text)?;
            }
        }
    }

    Ok(())
}

pub(super) fn write(out: &mut Writer, syntax: &ParsedSyntax) -> Result<()> {
    for ast in syntax.document().nodes() {
        let node = syntax.syntax_for(ast);
        out.byte(u8::from(node.is_some()))?;

        if let Some(facts) = node {
            spans(out, &facts.content)?;
            markers(out, &facts.markers)?;
        }
    }

    markers(out, syntax.detached())
}
