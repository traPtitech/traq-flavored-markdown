import {
  goOperations,
  goSignatureMap
} from '../../../../tools/contracts/emitters/go/abi.ts'
import { goContracts } from '../../../../tools/contracts/emitters/go/declarations.ts'
import {
  block,
  lines,
  sourceFile
} from '../../../../tools/contracts/emitters/source.ts'
import {
  frozenConstant,
  typescriptOperations
} from '../../../../tools/contracts/emitters/typescript/abi.ts'
import { typescriptContracts } from '../../../../tools/contracts/emitters/typescript/declarations.ts'
import { parserProtocolId } from '../../../../tools/contracts/model/identity.ts'
import {
  type ParserManifest,
  wasmPageBytes
} from '../../../../tools/contracts/model/manifest.ts'
import { contractModule } from '../../../../tools/contracts/model/module.ts'
import type { OutputManifest } from '../../../../tools/workspace/generation/output-manifest.ts'

const hostLimits = {
  maxMessageBytes: 1_048_576,
  maxWasmMemoryPages: 512
}

export function addAbiBindings(plan: OutputManifest, manifest: ParserManifest) {
  const protocolId = parserProtocolId(manifest)
  const { operations, exports, parseModes } = manifest.abi
  const error = { ...manifest.abi.error, name: 'WireError' }
  const contracts = contractModule([error])

  plan.addPackageFile(
    'sdk',
    'typescript/src/generated/abi.ts',
    sourceFile(
      typescriptContracts(
        contracts,
        '// Generated from the Rust ABI contract. Do not edit.'
      ),
      frozenConstant('parseModes', parseModes),
      typescriptOperations(operations),
      frozenConstant('abiExports', exports)
    )
  )

  const hostConstants = Object.entries({ ...hostLimits, wasmPageBytes })

  plan.addPackageFile(
    'sdk',
    'typescript/src/generated/artifact.ts',
    sourceFile(
      '// Generated from the Rust ABI contract and SDK host limits. Do not edit.',
      lines(
        `export const protocolId = ${JSON.stringify(protocolId)}`,
        hostConstants.map(([name, value]) => `export const ${name} = ${value}`)
      )
    )
  )

  plan.addPackageFile(
    'sdk',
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
      `var abiExports = ${goSignatureMap(exports)}`
    )
  )

  plan.addPackageFile(
    'sdk',
    'go/generated_errors.go',
    goContracts('markdown', contracts, {
      privateTypes: true,
      publicEnumConstants: ['ErrorCode', 'ParsePhase'],
      collapseNullable: true
    })
  )
}
