use super::ParseError;
use markdown_ast::ValidationLimits;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct ParseLimits {
    /// Source and tree limits shared with codecs and AST consumers.
    pub document: ValidationLimits,
    /// Parser-specific work budget, including failed rule attempts.
    pub work: usize,
    /// Maximum intermediate tokens, independent of the final AST size.
    pub tokens: usize,
    /// Maximum syntax nesting while scanning blocks, brackets, and destinations.
    pub nesting: usize,
}

impl Default for ParseLimits {
    fn default() -> Self {
        Self {
            document: ValidationLimits::default(),
            work: 2_000_000,
            tokens: 16_384,
            nesting: 64,
        }
    }
}

/// Work spent by an unsuccessful rule is still charged to this parse.
pub struct Budget {
    limits: ParseLimits,
    tokens: usize,
    nodes: usize,
    reserved_payload: usize,
    work: usize,
}

impl Budget {
    pub(super) fn new(limits: ParseLimits) -> Self {
        Self {
            limits,
            tokens: 0,
            nodes: 0,
            reserved_payload: 0,
            work: 0,
        }
    }

    pub fn spend(&mut self, work: usize) -> Result<(), ParseError> {
        ParseResource::Work.charge(&mut self.work, work, self.limits)
    }

    pub(super) fn remaining_work(&self) -> usize {
        self.limits.work.saturating_sub(self.work)
    }

    /// Reserve expanded bytes before copying a confirmed match, e.g. a shared
    /// link target. Final validation independently counts all payload fields.
    pub fn reserve_payload(&mut self, bytes: usize) -> Result<(), ParseError> {
        let total = self.reserved_payload.checked_add(bytes);
        self.reserved_payload = total
            .filter(|&n| n <= self.limits.document.payload_bytes)
            .ok_or_else(|| ParseError::limit(ParseResource::PayloadBytes, self.limits, total))?;
        Ok(())
    }

    pub fn token(&mut self) -> Result<(), ParseError> {
        ParseResource::Tokens.charge(&mut self.tokens, 1, self.limits)
    }

    /// Charge a final AST node before it is inserted into an output vector.
    pub fn node(&mut self) -> Result<(), ParseError> {
        self.reserve_nodes(1)
    }

    pub(super) fn reserve_nodes(&mut self, count: usize) -> Result<(), ParseError> {
        ParseResource::Nodes.charge(&mut self.nodes, count, self.limits)
    }

    pub fn nesting(&self, depth: usize) -> Result<(), ParseError> {
        if depth > self.limits.nesting {
            return Err(ParseError::limit(
                ParseResource::Nesting,
                self.limits,
                Some(depth),
            ));
        }

        Ok(())
    }
}

/// A native parser budget, independent of transport error names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum ParseResource {
    SourceBytes,
    PayloadBytes,
    Nodes,
    Depth,
    Work,
    Tokens,
    Nesting,
}

impl ParseResource {
    fn charge(
        self,
        current: &mut usize,
        amount: usize,
        limits: ParseLimits,
    ) -> Result<(), ParseError> {
        *current = current
            .checked_add(amount)
            .ok_or_else(|| ParseError::limit(self, limits, None))?;

        if *current > self.limit(limits) {
            return Err(ParseError::limit(self, limits, Some(*current)));
        }

        Ok(())
    }

    pub(super) fn limit(self, limits: ParseLimits) -> usize {
        match self {
            Self::SourceBytes => limits.document.source_bytes,
            Self::PayloadBytes => limits.document.payload_bytes,
            Self::Nodes => limits.document.nodes,
            Self::Depth => limits.document.depth,
            Self::Work => limits.work,
            Self::Tokens => limits.tokens,
            Self::Nesting => limits.nesting,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::SourceBytes => "source_bytes",
            Self::PayloadBytes => "payload_bytes",
            Self::Nodes => "nodes",
            Self::Depth => "depth",
            Self::Work => "work",
            Self::Tokens => "tokens",
            Self::Nesting => "nesting",
        }
    }
}
