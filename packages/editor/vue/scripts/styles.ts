for (const file of ['base.css', 'theme.css', 'style.css']) {
  await Bun.write('dist/' + file, Bun.file('../engine/dist/' + file))
}
