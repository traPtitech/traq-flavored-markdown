export { analyzeMessage, endsWithStandaloneLink } from './messages/analysis.js'
export type {
  MessageAnalysis,
  MessageLink,
  MessageResourceLink
} from './messages/analysis.js'
export { parseResourceLink } from './messages/resource-links.js'
export type { ResourceLink } from './messages/resource-links.js'
export {
  bindReferenceEmbedding,
  encodeReference,
  mentionsUser,
  type ReferenceEmbeddingCandidate,
  type ReferenceEmbeddingPlan
} from './messages/reference-embedding.js'
