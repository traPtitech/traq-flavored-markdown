use crate::abi;
use crate::buffers::IO;
use markdown_runtime_protocol::abi::Error;
use std::cell::RefCell;
use traq_markdown_processing::rendering::{PlainTextOptions, PlainTextRenderer};

thread_local! { static RENDERER: RefCell<Option<PlainTextRenderer>> = const { RefCell::new(None) }; }

#[unsafe(no_mangle)]
pub extern "C" fn configure_renderer() -> u32 {
    IO.with_borrow_mut(|io| {
        let result = (|| -> Result<_, Error> {
            let source = io.source()?;
            let options: PlainTextOptions = serde_json::from_str(source).map_err(Error::request)?;
            let renderer = PlainTextRenderer::new(options).map_err(abi::processing_error)?;
            RENDERER.set(Some(renderer));
            Ok(abi::configured())
        })();

        io.reply(&result);
        io.output_len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn render() -> u32 {
    IO.with_borrow_mut(|io| {
        let result = io.document().and_then(|document| {
            RENDERER.with_borrow(|renderer| {
                renderer
                    .as_ref()
                    .ok_or_else(Error::not_configured)?
                    .render(document.as_view())
                    .map_err(abi::processing_error)
            })
        });

        io.reply(&result);
        io.output_len()
    })
}
