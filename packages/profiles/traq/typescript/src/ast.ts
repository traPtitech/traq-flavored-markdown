import { createAst } from '@traq-flavored-markdown/sdk/spi'

import { schema } from './nodes.js'

export const ast = createAst(schema)
