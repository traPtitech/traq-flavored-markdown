use traq_markdown::{
    MessageExtractorOptions, PlainTextRendererOptions, Runtime, ast, extract_message, plain_text,
    v1,
};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let origin = "https://q.example.test";
    let alice_id = "00000000-0000-0000-0000-000000000003";
    let group_id = "00000000-0000-0000-0000-000000000002";
    let team = format!(r#"!{{"type":"group","raw":"@team","id":"{group_id}"}}"#);
    let source =
        format!("**Release notes** {team}\n\n{origin}/files/00000000-0000-0000-0000-000000000001");

    let runtime = Runtime::new();
    let grammar = runtime.compile(&v1())?;
    let output = (
        plain_text(PlainTextRendererOptions {
            origin: origin.into(),
            ..Default::default()
        }),
        extract_message(MessageExtractorOptions {
            origin: origin.into(),
        }),
    );

    let parser = grammar.with_output(&output)?;
    let (text, message) = parser.parse(&source)?;

    let document = grammar.with_output(ast())?.parse(&source)?;
    let processor = runtime.prepare(output)?;

    assert_eq!(processor.process(&document)?.0, text);

    println!("Message Markdown: {}", message.message_markdown);
    println!("Attachments: {:?}", message.attachments);
    println!("Plain text: {text}");
    println!(
        "Mentions Alice: {}",
        message.references.mentions_user(alice_id, [group_id])
    );

    Ok(())
}
