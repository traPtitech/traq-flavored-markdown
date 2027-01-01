//! Bounded document framing; the caller supplies payload decoding.
use crate::{
    CodecLimits, Error as CodecError, ErrorKind, Result as CodecResult,
    fields::{Fields, Key},
};
use markdown_ast::{AnyPayload, Document, DocumentBuilder, NodeInput, Span};

use serde::{
    Deserialize, Deserializer,
    de::{DeserializeSeed, Error, SeqAccess, Visitor},
};

use serde_json::value::RawValue;
use std::fmt;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Position {
    start: usize,
    end: usize,
}

pub(crate) fn decode(
    json: &[u8],
    limits: CodecLimits,
    decode_payload: &dyn Fn(&str, Fields<'_>) -> CodecResult<AnyPayload>,
) -> CodecResult<Document> {
    check_json_limit(json, limits)?;

    let mut fields: Fields<'_> = serde_json::from_slice(json)?;
    let source = decode_source(&mut fields, limits)?;

    let children = fields.take("children")?;
    fields.end()?;

    let parent = Span {
        start: 0,
        end: source.len(),
    };

    let mut state = State {
        decode_payload,
        source: &source,
        limits,
        count: 0,
        payload_bytes: 0,
        path: vec![],
        error: None,
    };

    let children = state.children(Some(children), parent)?;

    Ok(DocumentBuilder::from_nodes(source, children).finish_with_limits(limits.document)?)
}

fn check_json_limit(json: &[u8], limits: CodecLimits) -> CodecResult<()> {
    if json.len() > limits.json_bytes {
        return Err(limit("json_bytes", limits.json_bytes, Some(json.len())));
    }

    Ok(())
}

fn decode_source(fields: &mut Fields<'_>, limits: CodecLimits) -> CodecResult<String> {
    let source: String = fields.take_as("source")?;

    if source.len() > limits.document.source_bytes {
        return Err(limit(
            "source_bytes",
            limits.document.source_bytes,
            Some(source.len()),
        ));
    }

    Ok(source)
}

struct State<'a> {
    decode_payload: &'a dyn Fn(&str, Fields<'_>) -> CodecResult<AnyPayload>,
    source: &'a str,
    limits: CodecLimits,
    count: usize,
    payload_bytes: usize,
    path: Vec<usize>,
    error: Option<CodecError>,
}

impl State<'_> {
    fn node(
        &mut self,
        mut fields: Fields<'_>,
        parent: Span,
        previous_end: usize,
    ) -> CodecResult<NodeInput> {
        let span = self.span(&mut fields, parent, previous_end)?;

        let raw_children = fields.remove("children");
        let payload = fields
            .take_as("kind")
            .and_then(|Key(kind)| (self.decode_payload)(&kind, fields))
            .map_err(|error| error.at(&self.path, Some(span)))?;

        let total = self.payload_bytes.checked_add(payload.payload_bytes());
        self.payload_bytes = total
            .filter(|bytes| *bytes <= self.limits.document.payload_bytes)
            .ok_or_else(|| {
                limit("payload_bytes", self.limits.document.payload_bytes, total)
                    .at(&self.path, Some(span))
            })?;

        let children = self.children(raw_children, span)?;
        Ok(NodeInput::new(span, payload, children))
    }

    // Preserve the typed failure across serde's visitor boundary.
    fn reject<E: Error>(&mut self, error: CodecError) -> E {
        self.error = Some(error.at(&self.path, None));
        E::custom("invalid document node")
    }

    fn reserve_node(&mut self) -> CodecResult<()> {
        if self.count >= self.limits.document.nodes {
            return Err(limit(
                "nodes",
                self.limits.document.nodes,
                self.count.checked_add(1),
            ));
        }

        let depth = self.path.len();
        if depth > self.limits.document.depth {
            return Err(limit("depth", self.limits.document.depth, Some(depth)));
        }

        self.count += 1;
        Ok(())
    }

    fn span(
        &self,
        fields: &mut Fields<'_>,
        parent: Span,
        previous_end: usize,
    ) -> CodecResult<Span> {
        let position: Position = fields.take_as("span")?;

        let span = Span {
            start: position.start,
            end: position.end,
        };

        if !span.is_valid_child_of(parent, previous_end, self.source) {
            return Err(CodecError::new(ErrorKind::InvalidSpan {
                parent,
                previous_end,
            })
            .at(&self.path, Some(span)));
        }

        Ok(span)
    }

    fn children(&mut self, raw: Option<&RawValue>, parent: Span) -> CodecResult<Vec<NodeInput>> {
        match raw {
            Some(raw) => raw
                .deserialize_seq(Children {
                    state: self,
                    parent,
                })
                .map_err(|error| {
                    self.error
                        .take()
                        .unwrap_or_else(|| CodecError::from(error).at(&self.path, None))
                }),

            None => Ok(vec![]),
        }
    }
}

// Only validated, budgeted native nodes are allocated. Child JSON is borrowed.
// RawValue scanning can revisit ancestors; depth is capped at 64 by default.
struct Children<'a, 'b> {
    state: &'a mut State<'b>,
    parent: Span,
}

// SeqAccess invokes the seed only for an existing element. Charge it before
// allocating fields, including when the previous node exhausted the budget.
struct NodeFields<'a, 'b> {
    state: &'a mut State<'b>,
    index: usize,
}

impl<'de> DeserializeSeed<'de> for NodeFields<'_, '_> {
    type Value = Fields<'de>;

    fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<Self::Value, D::Error> {
        self.state.path.push(self.index);
        self.state
            .reserve_node()
            .map_err(|error| self.state.reject(error))?;
        Fields::deserialize(deserializer)
    }
}

impl<'de> Visitor<'de> for Children<'_, '_> {
    type Value = Vec<NodeInput>;

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("child nodes")
    }

    fn visit_seq<S: SeqAccess<'de>>(self, mut sequence: S) -> Result<Vec<NodeInput>, S::Error> {
        let mut nodes = Vec::new();
        let mut previous_end = self.parent.start;

        while let Some(fields) = sequence.next_element_seed(NodeFields {
            state: self.state,
            index: nodes.len(),
        })? {
            let node = self
                .state
                .node(fields, self.parent, previous_end)
                .map_err(|error| self.state.reject(error))?;

            self.state.path.pop();
            previous_end = node.span().end;
            nodes.push(node);
        }

        Ok(nodes)
    }
}

fn limit(resource: &'static str, limit: usize, actual: Option<usize>) -> CodecError {
    CodecError::new(ErrorKind::ResourceLimit {
        resource,
        limit,
        actual,
    })
}
