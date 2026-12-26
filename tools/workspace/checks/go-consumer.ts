import path from 'node:path'

import { readPackageManifest } from '../infrastructure/npm-manifest.ts'
import { captureProcess } from '../infrastructure/process.ts'
import { withTempDirectory } from '../infrastructure/temp-directory.ts'
import { publishedGoModule } from '../package-graph.ts'
import { repositoryRoot } from '../paths.ts'
import { goVersion } from '../release/version.ts'

async function go(directory: string, args: string[], remote: boolean) {
  return captureProcess('go', args, directory, {
    env: {
      ...Bun.env,
      GOWORK: 'off',
      ...(remote ? { GOPROXY: 'direct' } : {})
    }
  })
}

async function checkGoConsumer(version: string, remote = false) {
  goVersion(version)
  const { path: module } = publishedGoModule
  await withTempDirectory('markdown-go-consumer-', async directory => {
    const replacement = remote
      ? ''
      : `\nreplace ${module} => ${JSON.stringify(repositoryRoot.replaceAll('\\', '/'))}\n`
    await Bun.write(
      path.join(directory, 'go.mod'),
      `module example.com/markdown-go-consumer\n\ngo 1.27.0\n\nrequire ${module} ${version}\n${replacement}`
    )
    await Bun.write(
      path.join(directory, 'consumer_test.go'),
      `package consumer\n\nimport _ "${module}/packages/sdk/go"\n`
    )

    await go(directory, ['mod', 'tidy'], remote)

    const standalone = await go(
      directory,
      ['list', '-deps', '-test', './...'],
      remote
    )
    if (
      standalone
        .split(/\r?\n/)
        .some(pkg =>
          ['plugins', 'profiles', 'runtimes'].some(layer =>
            pkg.startsWith(`${module}/packages/${layer}/`)
          )
        )
    ) {
      throw new Error('The standalone Go SDK resolves plugin packages')
    }

    await Bun.write(
      path.join(directory, 'consumer_test.go'),
      `package consumer

import (
    "testing"

    "${module}"
    commonmark "${module}/packages/plugins/commonmark/go"
)

func TestBundledRuntime(t *testing.T) {
    ctx := t.Context()
    runtime, err := tfm.NewRuntime(ctx)
    if err != nil {
        t.Fatal(err)
    }
    release := func(close func() error) {
        t.Cleanup(func() {
            if err := close(); err != nil {
                t.Error(err)
            }
        })
    }
    release(runtime.Close)

    grammar, err := runtime.Compile(ctx, tfm.V1())
    if err != nil {
        t.Fatal(err)
    }
    release(grammar.Close)

    plain := tfm.PlainText(tfm.PlainTextRendererOptions{})
    strong := tfm.AST().WithSyntax().Map(func(document tfm.SyntaxDocument) (bool, error) {
        node := document.Children()[0]
        _, found := document.SyntaxFor(node)
        _, ok, err := tfm.PayloadAs[commonmark.Strong](node)
        return found && ok, err
    })

    output := tfm.Combine(plain, strong, func(text string, ok bool) (string, error) {
        if !ok {
            t.Error("missing strong payload or syntax")
        }
        return text, nil
    })
    parser, err := grammar.WithOutput(ctx, output)
    if err != nil {
        t.Fatal(err)
    }
    release(parser.Close)

    const source = "**outside workspace**"
    text, err := parser.ParseInline(ctx, source)
    if err != nil || text != "outside workspace" {
        t.Fatalf("render: %q %v", text, err)
    }

    reader, err := grammar.WithOutput(ctx, tfm.AST().WithSyntax())
    if err != nil {
        t.Fatal(err)
    }
    release(reader.Close)

    doc, err := reader.ParseInline(ctx, source)
    if err != nil {
        t.Fatal(err)
    }

    processor, err := runtime.Prepare(ctx, output)
    if err != nil {
        t.Fatal(err)
    }
    release(processor.Close)
    if result, err := processor.Process(ctx, doc); err != nil || result != text {
        t.Fatalf("process: %q %v", result, err)
    }
}
`
    )

    await go(directory, ['mod', 'tidy'], remote)
    if (remote) {
      const resolved = await go(
        directory,
        ['list', '-m', '-f', '{{.Version}}', module],
        true
      )
      if (resolved.trim() !== version) {
        throw new Error('Go consumer resolved wrong version')
      }
    }

    await go(directory, ['test', '-count=1', './...'], remote)
  })

  console.log(
    `External Go consumer passed with GOWORK=off (${remote ? 'published tag' : 'local release candidate'})`
  )
}

export async function main() {
  const [version, flag, ...rest] = Bun.argv.slice(2)
  if (rest.length || (flag && flag !== '--remote')) {
    throw new Error(
      'usage: bun tools/workspace/checks/go-consumer.ts [v<version> [--remote]]'
    )
  }

  const releaseVersion =
    version ??
    `v${(await readPackageManifest(path.join(repositoryRoot, 'package.json'))).version}`

  await checkGoConsumer(releaseVersion, flag === '--remote')
}

if (Bun.main === Bun.fileURLToPath(import.meta.url)) await main()
