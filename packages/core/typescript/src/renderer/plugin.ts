import {
  type DefinedNode,
  type NodeDefinition,
  isOwnedDefinition
} from '../nodes.js'
import { assertSynchronous } from '../validation.js'
import {
  type Attributes,
  type Html,
  type HtmlContent,
  asHtml,
  mergeAttributes
} from './content.js'
import type { NodeContext } from './context.js'
import type { Node, RenderContext } from './types.js'

export type RenderSetup = (handlers: RenderHandlers) => void

type Implementation<D extends NodeDefinition> = (
  node: DefinedNode<D>,
  context: RenderContext
) => HtmlContent

type Wrapper<D extends NodeDefinition> = (
  node: DefinedNode<D>,
  context: RenderContext,
  next: () => Html
) => HtmlContent

type ExtraAttributes<D extends NodeDefinition> =
  Attributes | ((node: DefinedNode<D>, context: RenderContext) => Attributes)

export interface RenderHandlers {
  add<D extends NodeDefinition>(definition: D, handler: Implementation<D>): void
  replace<D extends NodeDefinition>(
    definition: D,
    handler: Implementation<D>
  ): void
  wrap<D extends NodeDefinition>(definition: D, handler: Wrapper<D>): void
  attributes<D extends NodeDefinition>(
    definition: D,
    extra: ExtraAttributes<D>
  ): void
}

type Render = (node: Node, context: NodeContext) => Html
type Decorator = (next: Render) => Render
type Registration = {
  readonly definition: NodeDefinition
} & (
  | { readonly kind: 'add' | 'replace'; readonly render: Render }
  | { readonly kind: 'decorate'; readonly decorate: Decorator }
)

const registrations = Symbol('render registrations')

export interface RenderPlugin {
  readonly [registrations]: readonly Registration[]
}

/** Capture each setup once, before a renderer chooses its implementations. */
export function defineRenderPlugin(configure: RenderSetup): RenderPlugin {
  const changes: Registration[] = []
  let open = true

  function check(definition: NodeDefinition) {
    if (!open) throw new TypeError('Renderer configuration has finished')
    if (!isOwnedDefinition(definition)) {
      throw new TypeError('Expected a definition from defineNode')
    }
  }

  function checkHandler(definition: NodeDefinition, callback: unknown) {
    check(definition)
    if (typeof callback !== 'function') {
      throw new TypeError('Expected a handler for ' + definition.kind)
    }
  }

  function implementation<D extends NodeDefinition>(
    kind: 'add' | 'replace',
    definition: D,
    handler: Implementation<D>
  ) {
    checkHandler(definition, handler)

    changes.push({
      kind,
      definition,
      render: (node, context) =>
        asHtml(handler(node as DefinedNode<D>, context))
    })
  }

  const handlers: RenderHandlers = {
    add: (definition, handler) => implementation('add', definition, handler),
    replace: (definition, handler) =>
      implementation('replace', definition, handler),
    wrap<D extends NodeDefinition>(definition: D, handler: Wrapper<D>) {
      checkHandler(definition, handler)

      changes.push({
        kind: 'decorate',
        definition,
        decorate: next => (node, ctx) =>
          asHtml(handler(node as DefinedNode<D>, ctx, () => next(node, ctx)))
      })
    },
    attributes<D extends NodeDefinition>(
      definition: D,
      extra: ExtraAttributes<D>
    ) {
      check(definition)
      const attributes =
        typeof extra === 'function' ? extra : constantAttributes(extra)

      changes.push({
        kind: 'decorate',
        definition,
        decorate: next => (node, ctx) =>
          next(
            node,
            ctx.withAttributes(() => attributes(node as DefinedNode<D>, ctx))
          )
      })
    }
  }

  try {
    assertSynchronous(
      configure(Object.freeze(handlers)),
      'Renderer configuration must be synchronous'
    )
  } finally {
    open = false
  }

  for (const change of changes) Object.freeze(change)

  return Object.freeze({ [registrations]: Object.freeze(changes) })
}

function constantAttributes(values: Attributes) {
  const attributes = mergeAttributes({}, values)
  return () => attributes
}

interface Binding {
  readonly definition: NodeDefinition
  base?: Render
  replacement?: Render
  readonly decorators: Decorator[]
}

export type RendererConfig =
  RenderSetup | RenderPlugin | readonly RenderPlugin[]

function pluginsOf(config: RendererConfig): readonly RenderPlugin[] {
  if (typeof config === 'function') return [defineRenderPlugin(config)]
  return registrations in config ? [config] : config
}

export function compileHandlers(config: RendererConfig) {
  const bindings = new Map<string, Binding>()

  for (const plugin of pluginsOf(config)) {
    if (!plugin?.[registrations]) {
      throw new TypeError('Expected a plugin from defineRenderPlugin')
    }

    for (const change of plugin[registrations]) {
      const { definition } = change
      const { kind } = definition
      let binding = bindings.get(kind)

      if (!binding) {
        binding = { definition, decorators: [] }
        bindings.set(kind, binding)
      } else if (binding.definition !== definition) {
        throw new TypeError('Conflicting node definition: ' + kind)
      }

      switch (change.kind) {
        case 'add':
          if (binding.base) throw new TypeError('Duplicate handler: ' + kind)
          binding.base = change.render
          break
        case 'replace':
          binding.replacement = change.render
          break
        case 'decorate':
          binding.decorators.push(change.decorate)
          break
      }
    }
  }

  const handlers = new Map<
    string,
    { definition: NodeDefinition; render: Render }
  >()

  for (const [kind, binding] of bindings) {
    const { definition, base, replacement, decorators } = binding
    if (!base) throw new TypeError('Missing handler: ' + kind)

    let render = replacement ?? base
    for (const decorate of decorators) render = decorate(render)

    handlers.set(kind, { definition, render })
  }

  return handlers
}
