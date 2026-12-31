import path from 'node:path'

import {
  kotlinFrame,
  tsFrame
} from '../../../tools/contracts/emitters/frame.ts'
import { goContracts } from '../../../tools/contracts/emitters/go/declarations.ts'
import { kotlinContracts } from '../../../tools/contracts/emitters/kotlin/contracts.ts'
import { typescriptContracts } from '../../../tools/contracts/emitters/typescript/declarations.ts'
import { readManifest } from '../../../tools/contracts/io/io.ts'
import {
  type ParserManifest,
  parseParserManifest
} from '../../../tools/contracts/model/manifest.ts'
import { contractModule } from '../../../tools/contracts/model/module.ts'
import {
  OutputManifest,
  applyOutputManifest
} from '../../../tools/workspace/generation/output-manifest.ts'
import {
  kotlinSource,
  packagePath,
  repositoryRoot
} from '../../../tools/workspace/paths.ts'
import { abiFiles } from './codegen/abi.ts'
import { addProjectionBindings } from './codegen/projection.ts'
import { exportParserContract } from './parser-contract.ts'

function sdkOutputManifest(manifest: ParserManifest) {
  const schemas = [manifest.grammarCatalog, ...Object.values(manifest.schemas)]
  const protocol = contractModule(schemas)
  const files = abiFiles(manifest)
  files.set(
    'typescript/src/generated/protocol.ts',
    typescriptContracts(protocol)
  )
  files.set(
    'go/generated_protocol.go',
    goContracts('markdown', protocol, {
      externalNames: new Set(['ParsePhase'])
    })
  )

  const plan = new OutputManifest()
  plan.add(
    'sdk',
    kotlinSource('sdk', 'sdk/GeneratedProtocol.kt'),
    kotlinContracts(
      'sdk',
      contractModule([
        ...schemas,
        { ...manifest.abi.error, name: 'MarkdownError' }
      ]),
      {
        ids: ['CatalogGroupIndex', 'CatalogPluginIndex', 'CatalogRuleIndex'],
        spans: ['SyntaxSpan', 'ErrorSpan'],
        wireTypes: ['ErrorSpan'],
        internal: ['GrammarConfiguration', 'PluginSelection', 'SyntaxRecords']
      }
    )
  )

  plan.add(
    'sdk',
    kotlinSource('sdk', 'sdk/internal/GeneratedFrame.kt'),
    kotlinFrame(manifest.documentFormat)
  )
  files.set(
    'typescript/src/generated/frame.ts',
    tsFrame(manifest.documentFormat)
  )

  for (const [name, source] of files) {
    plan.add('sdk', packagePath('sdk', name), source)
  }

  return plan
}

export async function planSdkBindings(input?: string) {
  const contracts = input ?? (await exportParserContract())
  const manifest = await readManifest(contracts, parseParserManifest)
  const plan = sdkOutputManifest(manifest)
  await addProjectionBindings(plan, contracts)

  console.log(
    `Generated ${plan.outputs.size} SDK bindings from the Rust parser contract`
  )

  return plan
}

if (Bun.main === Bun.fileURLToPath(import.meta.url)) {
  const [input, ...rest] = Bun.argv.slice(2)

  if (rest.length) {
    throw new Error(
      'usage: bun packages/sdk/scripts/generate-bindings.ts [contracts-dir]'
    )
  }

  await applyOutputManifest(
    repositoryRoot,
    await planSdkBindings(input ? path.resolve(input) : undefined)
  )
}
