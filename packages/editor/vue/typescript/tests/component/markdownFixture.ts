import { markdownServices } from '../../../../engine/typescript/tests/helpers/markdown.js'
import {
  markdownReferenceCodec,
  markdownReferenceNormalization
} from '../../../../engine/typescript/tests/helpers/markdownReferences.js'
import { makeInput as make } from './fixture.js'

export * from './fixture.js'

export const makeInput = (options: Parameters<typeof make>[0] = {}) =>
  make({
    ...options,
    config: {
      markdown: markdownServices,
      references: {
        codec: markdownReferenceCodec,
        normalize: markdownReferenceNormalization,
        label: reference => reference.label
      },
      ...options.config
    }
  })
