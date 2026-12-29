use super::{Error, ErrorCode, Result, invalid};

pub struct Writer {
    bytes: Vec<u8>,
    limit: usize,
}

impl Writer {
    pub fn new(limit: usize) -> Self {
        Self {
            bytes: Vec::new(),
            limit,
        }
    }

    pub fn as_slice(&self) -> &[u8] {
        &self.bytes
    }

    pub fn as_mut_slice(&mut self) -> &mut [u8] {
        &mut self.bytes
    }

    pub fn into_bytes(self) -> Vec<u8> {
        self.bytes
    }

    pub fn json(&mut self, value: &impl serde::Serialize) -> Result<()> {
        let remaining = self.limit - self.bytes.len();
        markdown_codec::write_json(&mut self.bytes, value, remaining)
            .map_err(|error| Error::encoding(error, self.limit))
    }

    fn check_capacity(&self, length: usize) -> Result<()> {
        if length > self.limit - self.bytes.len() {
            return Err(Error::limit(
                "output_bytes",
                self.limit,
                self.bytes.len().checked_add(length),
            ));
        }

        Ok(())
    }

    pub(crate) fn reserve_zeroed(&mut self, length: usize) -> Result<()> {
        self.check_capacity(length)?;
        self.bytes.resize(self.bytes.len() + length, 0);
        Ok(())
    }

    pub fn repeat(&mut self, range: std::ops::Range<usize>) -> Result<()> {
        if self.bytes.get(range.clone()).is_none() {
            return Err(Error::new(
                ErrorCode::InternalError,
                "invalid reply byte range",
            ));
        }

        self.check_capacity(range.len())?;
        self.bytes.extend_from_within(range);
        Ok(())
    }

    pub fn bytes(&mut self, bytes: &[u8]) -> Result<()> {
        self.check_capacity(bytes.len())?;
        self.bytes.extend_from_slice(bytes);
        Ok(())
    }

    pub fn byte(&mut self, byte: u8) -> Result<()> {
        self.bytes(&[byte])
    }

    pub fn count(&mut self, n: usize) -> Result<()> {
        self.var(u32::try_from(n).map_err(|_| invalid())?)
    }

    pub fn var(&mut self, mut n: u32) -> Result<()> {
        while n >= 128 {
            self.byte(n as u8 | 128)?;
            n >>= 7;
        }

        self.byte(n as u8)
    }

    pub fn string(&mut self, value: &str) -> Result<()> {
        self.count(value.len())?;
        self.bytes(value.as_bytes())
    }
}
