use super::{Result, Writer, invalid, syntax};
use crate::document::{self, Encoding};
use markdown_ast::{AnyPayload, Document};
use markdown_parser::syntax::ParsedSyntax;
use markdown_runtime_frame::{REPLY_MAGIC, reply};

pub enum ReplyDocument<'a> {
    Plain(&'a Document),
    WithSyntax(&'a ParsedSyntax),
}

pub struct ReplyEncoder {
    pub max_output: usize,
    pub encode_payload: fn(&mut Writer, &AnyPayload, &str) -> Result<Encoding>,
}

impl ReplyEncoder {
    pub fn encode_with_syntax(
        &self,
        parsed: &ParsedSyntax,
        include_source: bool,
    ) -> Result<Vec<u8>> {
        self.encode_reply(
            Some(ReplyDocument::WithSyntax(parsed)),
            include_source,
            |_| Ok(()),
        )
    }

    pub fn encode_projections<T: serde::Serialize>(
        &self,
        document: Option<ReplyDocument<'_>>,
        results: impl IntoIterator<Item = Result<T>>,
    ) -> Result<Vec<u8>> {
        self.encode_array(document, results, |out, result| out.json(&result))
    }

    /// Each consumer's first slot supplies the serialized bytes for its later slots.
    pub fn encode_repeated<T: serde::Serialize>(
        &self,
        document: Option<ReplyDocument<'_>>,
        slots: &[usize],
        mut project: impl FnMut(usize) -> Result<T>,
    ) -> Result<Vec<u8>> {
        let mut encoded: Vec<std::ops::Range<usize>> = Vec::new();

        enum Slot<T> {
            First(T),
            Repeated(usize),
        }

        let mut next = 0;
        let results = slots.iter().map(|&slot| {
            if slot < next {
                return Ok(Slot::Repeated(slot));
            }

            if slot != next {
                return Err(invalid());
            }
            next += 1;
            project(slot).map(Slot::First)
        });

        self.encode_array(document, results, |out, result| {
            let value = match result {
                Slot::First(value) => value,
                Slot::Repeated(slot) => return out.repeat(encoded[slot].clone()),
            };

            let start = out.as_slice().len();
            out.json(&value)?;
            encoded.push(start..out.as_slice().len());
            Ok(())
        })
    }

    fn encode_array<T>(
        &self,
        document: Option<ReplyDocument<'_>>,
        slots: impl IntoIterator<Item = Result<T>>,
        mut write: impl FnMut(&mut Writer, T) -> Result<()>,
    ) -> Result<Vec<u8>> {
        self.encode_reply(document, true, |out| {
            out.byte(b'[')?;

            for (index, slot) in slots.into_iter().enumerate() {
                let slot = slot?;

                if index > 0 {
                    out.byte(b',')?;
                }

                write(out, slot)?;
            }

            out.byte(b']')
        })
    }

    fn encode_reply(
        &self,
        document: Option<ReplyDocument<'_>>,
        include_source: bool,
        write_results: impl FnOnce(&mut Writer) -> Result<()>,
    ) -> Result<Vec<u8>> {
        let mut out = Writer::new(self.max_output);
        out.bytes(&[0; reply::SIZE])?;
        reply::MAGIC.put_bytes(out.as_mut_slice(), *REPLY_MAGIC);

        let syntax = match document {
            None => None,
            Some(ReplyDocument::Plain(document)) => {
                document::write(&mut out, document, include_source, self.encode_payload)?;
                None
            }
            Some(ReplyDocument::WithSyntax(parsed)) => {
                document::write(
                    &mut out,
                    parsed.document(),
                    include_source,
                    self.encode_payload,
                )?;
                Some(parsed)
            }
        };
        let document_end = out.as_slice().len();

        if let Some(parsed) = syntax {
            syntax::write(&mut out, parsed)?;
        }

        let syntax_end = out.as_slice().len();
        write_results(&mut out)?;
        let results_end = out.as_slice().len();

        reply::DOCUMENT.put(out.as_mut_slice(), document_end - reply::SIZE);
        reply::SYNTAX.put(out.as_mut_slice(), syntax_end - document_end);
        reply::RESULTS.put(out.as_mut_slice(), results_end - syntax_end);

        Ok(out.into_bytes())
    }
}
