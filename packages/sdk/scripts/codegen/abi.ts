import {
  goOperations,
  goSignatures
} from '../../../../tools/contracts/emitters/go/abi.ts'
import { goContracts } from '../../../../tools/contracts/emitters/go/declarations.ts'
import {
  block,
  lines,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import { typescriptContracts } from '../../../../tools/contracts/emitters/typescript/declarations.ts'
import { parserProtocolId } from '../../../../tools/contracts/model/identity.ts'
import {
  type ParserManifest,
  wasmPageBytes
} from '../../../../tools/contracts/model/manifest.ts'
import { contractModule } from '../../../../tools/contracts/model/module.ts'

const hostLimits = {
  maxMessageBytes: 1_048_576,
  maxWasmMemoryPages: 512
}

export function abiFiles(manifest: ParserManifest) {
  const protocolId = parserProtocolId(manifest)
  const operations = Object.fromEntries(
    Object.entries(manifest.abi.operations).map(([name, operation]) => [
      name,
      { name, ...operation }
    ])
  )
  const { exports, parseModes } = manifest.abi
  const error = { ...manifest.abi.error, name: 'WireError' }
  const contracts = contractModule([error])
  const files = new Map<string, string>()

  files.set(
    'typescript/src/generated/abi.ts',
    sourceFile(
      typescriptContracts(
        contracts,
        '// Generated from the Rust ABI contract. Do not edit.'
      ),
      `export const parseModes = Object.freeze(${JSON.stringify(parseModes)} as const)`,
      `export const operations = Object.freeze(${JSON.stringify(operations)} as const)`,
      `export const abiExports = Object.freeze(${JSON.stringify(exports)} as const)`
    )
  )

  const hostConstants = Object.entries({ ...hostLimits, wasmPageBytes })

  files.set(
    'typescript/src/generated/artifact.ts',
    sourceFile(
      '// Generated from the Rust ABI contract and SDK host limits. Do not edit.',
      lines(
        `export const protocolId = ${JSON.stringify(protocolId)}`,
        hostConstants.map(([name, value]) => `export const ${name} = ${value}`)
      )
    )
  )

  files.set(
    'go/generated_artifact.go',
    sourceFile(
      '// Code generated from the Rust ABI contract and SDK host limits. DO NOT EDIT.',
      'package markdown',
      'import binding "github.com/traPtitech/traq-flavored-markdown/packages/sdk/go/internal/wasm"',
      lines(
        `const protocolID = ${JSON.stringify(protocolId)}`,
        block(
          'const (',
          [
            `parseDocumentMode uint64 = ${parseModes.document}`,
            `parseInlineMode uint64 = ${parseModes.inline}`,
            ...hostConstants.map(([name, value]) => `${name} = ${value}`)
          ],
          ')'
        ),
        goOperations(operations)
      ),
      block(
        'var abiExports = map[string]binding.Signature{',
        goSignatures(exports)
      )
    )
  )

  files.set(
    'go/generated_errors.go',
    goContracts('markdown', contracts, {
      privateTypes: true,
      publicEnumConstants: ['ErrorCode', 'ParsePhase'],
      collapseNullable: true
    })
  )

  return files
}
