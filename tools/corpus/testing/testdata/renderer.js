export class traQMarkdownIt {
  render(source) {
    return { renderedText: source, embeddings: [] }
  }

  renderInline(source) {
    return this.render(source)
  }
}
