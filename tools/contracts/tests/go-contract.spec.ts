import path from 'node:path'

import { write } from 'bun'
import { expect, test } from 'bun:test'

import {
  OutputManifest,
  applyOutputManifest
} from '../../workspace/generation/output-manifest.ts'
import { withTempDirectory } from '../../workspace/infrastructure/temp-directory.ts'
import { repositoryRoot } from '../../workspace/paths.ts'
import { goOperations } from '../emitters/go/abi.ts'
import { emitGoDeclarations } from '../emitters/go/declarations.ts'
import { goNodes } from '../emitters/go/nodes.ts'
import { planGo } from '../emitters/go/plan.ts'
import { goFile } from '../emitters/go/source.ts'
import { runCommand } from '../io/io.ts'
import {
  type ContractField,
  type ContractShape,
  type ResolvedSchema
} from '../model/ir.ts'
import type { Operation } from '../model/manifest.ts'
import { contractModule } from '../model/module.ts'
import { nodeModule } from '../model/nodes.ts'
import { object, ref, schema, uint } from './fixtures.ts'

test('Go operation names must stay distinct after capitalization', () => {
  const operation: Operation = {
    export: 'parse',
    input: 'text',
    params: ['i32'],
    result: 'document',
    configuration: false
  }

  expect(() => goOperations({ parse: operation, Parse: operation })).toThrow(
    'Conflicting Go identifier operationParse'
  )
})

function declarations(...schemas: ResolvedSchema[]) {
  return emitGoDeclarations(planGo(contractModule(schemas)))
}

async function writeModule(directory: string) {
  const root = repositoryRoot.replaceAll('\\', '/')

  const manifest = await Bun.file(path.join(root, 'go.mod')).text()
  const version = /^go (.+)$/m.exec(manifest)?.[1]
  if (!version) throw new Error('Missing Go version')

  await write(
    path.join(directory, 'go.mod'),
    'module example.com/contract\ngo ' +
      version +
      '\nrequire github.com/traPtitech/traq-flavored-markdown v0.0.0\nreplace github.com/traPtitech/traq-flavored-markdown => ' +
      JSON.stringify(root) +
      '\n'
  )
}

test('the output writer supports generic methods from the workspace Go toolchain', async () => {
  await withTempDirectory('gofmt-', async root => {
    const file = 'example.go'
    const source =
      'package example\ntype S struct{}\nfunc (s S) Map[T any](v T)T{return v}'

    await applyOutputManifest(
      root,
      new OutputManifest().add('sdk', file, source)
    )

    expect(await Bun.file(path.join(root, file)).text()).toContain(
      'func (s S) Map[T any](v T) T { return v }'
    )
  })
})

test('named scalar contracts preserve strict decoding and bounded round trips', async () => {
  const scalars = declarations(
    schema('Identity', { kind: 'string', minLength: 1, maxLength: 2 }),
    schema('Count', uint('uint8', 1, 3)),
    schema('Enabled', { kind: 'boolean' })
  )

  await withTempDirectory('go-scalars-', async directory => {
    await writeModule(directory)

    await write(`${directory}/contract.go`, goFile('contract', scalars))

    await write(
      `${directory}/contract_test.go`,
      `package contract
import ("encoding/json"; "testing")
func TestScalars(t *testing.T) {
 for _, value := range []any{Identity("日😀"), Count(3), Enabled(false)} {
  if _, err := json.Marshal(value); err != nil { t.Fatal(err) }
 }
 for _, value := range []any{Identity(""), Identity("abc"), Identity(string([]byte{0xff})), Count(0), Count(4)} {
  if _, err := json.Marshal(value); err == nil { t.Fatalf("accepted invalid scalar %#v", value) }
 }
 var identity Identity
 if err := json.Unmarshal([]byte("\\"日😀\\""), &identity); err != nil || string(identity) != "日😀" { t.Fatalf("lost identity: %v", err) }
 for _, raw := range []string{"null", "1", "\\"\\"", "\\"abc\\"", "\\"\\\\ud800\\""} {
  if json.Unmarshal([]byte(raw), &identity) == nil { t.Fatalf("accepted invalid identity %s", raw) }
 }
 var enabled Enabled
 if json.Unmarshal([]byte("null"), &enabled) == nil { t.Fatal("accepted null boolean") }
}
`
    )

    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)

test('string enums retain their values in named Go types', () => {
  const { source } = declarations(
    schema('LookupKind', { kind: 'enum', values: ['user', 'group'] }),
    schema('StampAnimation', { kind: 'enum', values: ['rotate', 'rotate-inv'] })
  )

  expect(source).toContain('type LookupKind string')
  expect(source).toContain('LookupKindGroup LookupKind = "group"')
  expect(source).toContain(
    'StampAnimationRotateInv StampAnimation = "rotate-inv"'
  )
})

test('Go emission carries imports and rejects colliding generated names', () => {
  const definition = declarations(
    schema('Mode', { kind: 'enum', values: ['fmt.Error', 'ast.Node'] })
  )

  expect([...definition.imports].sort()).toEqual(['contract', 'json'])
  expect(goFile('contract', definition)).not.toContain('"fmt"')

  expect(() =>
    declarations(
      schema(
        'Collision',
        object({ url: { kind: 'string' }, URL: { kind: 'string' } }, [
          'url',
          'URL'
        ])
      )
    )
  ).toThrow('Conflicting Go identifier URL')

  expect(() =>
    declarations(
      schema('Mode', { kind: 'enum', values: ['value'] }),
      schema('ModeValue', { kind: 'string' })
    )
  ).toThrow('Conflicting Go identifier ModeValue')
})

test('private Go types share their namespace with imports in use', () => {
  const module = contractModule([schema('Contract', object({}))])
  expect(() =>
    emitGoDeclarations(planGo(module, { privateTypes: true }))
  ).toThrow('Conflicting Go identifier contract')
})

test('Go node receivers reserve their methods on the concrete type', () => {
  const structure = { role: 'inline', children: { kind: 'leaf' } } as const
  const payload = {
    name: 'Message',
    shape: object({ nodeKind: { kind: 'string' } })
  }
  const entry = (name: string) => ({
    schema: schema(name, ref('Message'), [payload]),
    structure
  })
  expect(() => goNodes(nodeModule({ message: entry('Notice') }))).toThrow(
    'Conflicting Go identifier NodeKind'
  )
})

test('Go unions reserve JSON methods alongside their variant names', () => {
  for (const tag of ['marshal_json', 'unmarshal_json']) {
    const event = schema('Event', {
      kind: 'union',
      discriminator: 'kind',
      variants: [object({ kind: { kind: 'literal', value: tag } })]
    })
    expect(() => declarations(event)).toThrow('Conflicting Go identifier')
  }
})

test('generated Go contracts enforce object and enum schemas while decoding', async () => {
  const envelope = schema(
    'Envelope',
    object(
      {
        kind: ref('LookupKind'),
        nested: ref('Nested'),
        entries: { kind: 'array', items: { kind: 'string' } },
        constructor: ref('LookupKind'),
        optional: { kind: 'boolean' }
      },
      ['optional', 'constructor']
    ),
    [
      {
        name: 'LookupKind',
        shape: {
          kind: 'enum',
          values: ['user', 'group', 'constructor', 'toString']
        }
      },
      { name: 'Nested', shape: object({ count: uint('uint8') }) }
    ]
  )

  const source = goFile('contract', declarations(envelope))

  const cases = [
    [
      '{"kind":"constructor","nested":{"count":0},"entries":[],"constructor":"toString"}',
      true
    ],
    [
      '{"kind":"user","nested":{"count":0},"entries":[],"constructor":"unknown"}',
      false
    ],
    ['{"kind":"user","nested":{"count":255},"entries":[]}', true],
    [
      '{"kind":"user","nested":{"count":255},"entries":[],"optional":false}',
      true
    ],
    ['{"kind":"other","nested":{"count":1},"entries":[]}', false],
    ['{"nested":{"count":1},"entries":[]}', false],
    ['{"kind":"user","nested":{},"entries":[]}', false],
    ['{"kind":"user","nested":{"count":256},"entries":[]}', false],
    ['{"kind":"user","nested":{"count":1,"extra":1},"entries":[]}', false],
    ['{"kind":"user","nested":{"count":1},"entries":[],"extra":1}', false],
    ['{"kind":"user","nested":{"count":1},"entries":null}', false],
    ['{"kind":"user","nested":{"count":1},"entries":[],"optional":null}', false]
  ] as const

  const testSource =
    'package contract\nimport ("encoding/json"; "testing")\n' +
    'func TestDecode(t *testing.T) {\n' +
    cases
      .map(
        ([raw, valid]) =>
          `if err := json.Unmarshal([]byte(${JSON.stringify(raw)}), new(Envelope)); (err == nil) != ${valid} { t.Errorf("decode %q: %v", ${JSON.stringify(raw)}, err) }`
      )
      .join('\n') +
    '\n}\n' +
    `func TestEnumMarshal(t *testing.T) {
      for _, value := range []LookupKind{LookupKindUser, LookupKindGroup, LookupKindConstructor, LookupKindToString} {
        if _, err := json.Marshal(value); err != nil { t.Fatalf("valid enum %q: %v", value, err) }
      }
      if _, err := json.Marshal(LookupKind("other")); err == nil { t.Fatal("accepted invalid enum") }
      if _, err := json.Marshal(LookupKind("")); err == nil { t.Fatal("accepted empty enum") }
    }
    `

  await withTempDirectory('go-contract-', async directory => {
    await writeModule(directory)
    await write(`${directory}/contract.go`, source)
    await write(`${directory}/contract_test.go`, testSource)
    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)

for (const tag of ['type', 'kind']) {
  test(`tagged Rust unions round-trip in Go with ${tag} as the discriminator`, async () => {
    const stamp = schema('StampData', object({ kind: ref('StampKind') }), [
      {
        name: 'StampKind',
        shape: {
          kind: 'union',
          discriminator: tag,
          variants: [
            object({
              [tag]: { kind: 'literal', value: 'normal' },
              name: { kind: 'string' }
            }),
            ref('ColorAlias')
          ]
        }
      },
      { name: 'ColorAlias', shape: ref('ColorVariant') },
      {
        name: 'ColorVariant',
        shape: object({
          [tag]: ref('TagAlias'),
          name: { kind: 'string' },
          rgb: uint()
        })
      },
      { name: 'TagAlias', shape: ref('HexColorTag') },
      { name: 'HexColorTag', shape: { kind: 'literal', value: 'hex_color' } }
    ])

    const source = goFile('contract', declarations(stamp))
    expect(source).toContain('type ColorAlias = ColorVariant')
    expect(source).toContain('type TagAlias = HexColorTag')

    const nodes = nodeModule({
      'example::StampData': {
        schema: stamp,
        structure: { role: 'inline', children: { kind: 'leaf' } }
      }
    })
    expect(goNodes(nodes, 'traq')).toContain('type StampKindHexColor struct')

    const color = JSON.stringify({ [tag]: 'hex_color', name: 'x', rgb: 7 })
    const testSource = `package contract
import ("encoding/json"; "testing")
func TestStampKind(t *testing.T) {
 for _, raw := range []string{
  "{\\"kind\\":{\\"${tag}\\":\\"invalid\\",\\"name\\":\\"x\\"}}",
  "{\\"kind\\":{\\"${tag}\\":\\"normal\\"}}",
  "{\\"kind\\":{\\"${tag}\\":\\"normal\\",\\"name\\":\\"x\\",\\"rgb\\":0}}",
  "{\\"kind\\":{\\"${tag}\\":\\"hex_color\\",\\"name\\":\\"x\\",\\"rgb\\":4294967296}}",
 } {
  if err := json.Unmarshal([]byte(raw), new(StampData)); err == nil { t.Errorf("accepted %s", raw) }
 }
 var alias ColorAlias
 if err := json.Unmarshal([]byte(${JSON.stringify(color)}), &alias); err != nil { t.Fatal(err) }
 var original ColorVariant = alias
 if original.RGB != 7 { t.Fatalf("lost referenced color: %#v", original) }
 if _, err := json.Marshal(TagAlias("invalid")); err == nil { t.Fatal("accepted invalid tag alias") }

 var stamp StampData
 if err := json.Unmarshal([]byte("{\\"kind\\":{\\"${tag}\\":\\"hex_color\\",\\"name\\":\\"x\\",\\"rgb\\":0}}"), &stamp); err != nil { t.Fatal(err) }
 if stamp.Kind.HexColor == nil || stamp.Kind.HexColor.RGB != 0 { t.Fatalf("unexpected variant: %#v", stamp.Kind) }
 raw, err := json.Marshal(stamp)
 if err != nil { t.Fatal(err) }
 if string(raw) != "{\\"kind\\":{\\"${tag}\\":\\"hex_color\\",\\"name\\":\\"x\\",\\"rgb\\":0}}" { t.Fatalf("wrong round trip: %s", raw) }
}
`

    await withTempDirectory('go-union-', async directory => {
      await writeModule(directory)
      await write(`${directory}/contract.go`, source)
      await write(`${directory}/contract_test.go`, testSource)
      await runCommand(['go', 'test', './...'], directory)
    })
  }, 60_000)
}

test('Go rejects nullable root aliases without a decoder receiver', () => {
  expect(() =>
    declarations(
      schema('Choice', ref('Optional'), [
        {
          name: 'Optional',
          shape: { kind: 'nullable', inner: { kind: 'string' } }
        }
      ])
    )
  ).toThrow('Unsupported nullable Go root: Choice')
})

test('Go aliases preserve nullable presence and array constraints in JSON and binary', async () => {
  const request = schema(
    'Request',
    object(
      {
        selected: ref('Selection'),
        scores: ref('Scores'),
        history: ref('History')
      },
      ['selected']
    ),
    [
      { name: 'Selection', shape: ref('MaybeScore') },
      {
        name: 'MaybeScore',
        shape: { kind: 'nullable', inner: uint('uint8', 0, 10) }
      },
      {
        name: 'Scores',
        shape: { kind: 'array', items: uint('uint8', 0, 10), maxItems: 2 }
      },
      { name: 'History', shape: { kind: 'array', items: ref('Selection') } }
    ]
  )

  const nodes = nodeModule({
    row: {
      schema: schema('Row', ref('RowData'), [
        { name: 'RowData', shape: object({ cells: ref('Cells') }) },
        { name: 'Cells', shape: { kind: 'array', items: { kind: 'string' } } }
      ]),
      structure: {
        role: 'block',
        children: {
          kind: 'sequence',
          prefix: [],
          rest: 'item',
          arityField: 'cells'
        }
      }
    }
  })

  const module = contractModule([request])
  const source = goFile('example', emitGoDeclarations(planGo(module)))
  const collapsed = emitGoDeclarations(
    planGo(module, { collapseNullable: true })
  )

  expect(collapsed.source).toContain('Selected Selection ')
  expect(collapsed.source).not.toContain('NullableField')

  await withTempDirectory('go-aliases-', async directory => {
    await writeModule(directory)
    await write(path.join(directory, 'contract.go'), source)
    await write(path.join(directory, 'nodes.go'), goNodes(nodes, 'example'))
    await write(
      path.join(directory, 'contract_test.go'),
      String.raw`package example

import (
    "encoding/json"
    "testing"

    "github.com/traPtitech/traq-flavored-markdown/packages/core/go/contract"
)

func TestNodeAlias(t *testing.T) {
    row, ok := NewPayload("row").(*Row)
    if !ok || row.NodeKind() != "row" { t.Fatal("wrong node receiver") }

    if err := json.Unmarshal([]byte("{\"cells\":[\"a\",\"b\"]}"), row); err != nil { t.Fatal(err) }
    if row.ChildArity() != 2 { t.Fatal("wrong arity") }
}

func TestAliases(t *testing.T) {
    for _, input := range []string{
        "{\"scores\":[1],\"history\":[null,0]}",
        "{\"selected\":null,\"scores\":[],\"history\":[]}",
        "{\"selected\":0,\"scores\":[0,10],\"history\":[0]}",
    } {
        var request Request
        if err := json.Unmarshal([]byte(input), &request); err != nil { t.Fatal(err) }

        raw, err := json.Marshal(request)
        if err != nil || string(raw) != input { t.Errorf("%s became %s: %v", input, raw, err) }
    }

    for _, input := range []string{"[11]", "[0,1,2]", "null", "\"AA==\""} {
        if json.Unmarshal([]byte(input), new(Scores)) == nil { t.Errorf("accepted %s", input) }
    }

    if _, err := json.Marshal(Scores{12}); err == nil { t.Error("encoded invalid score") }
    if json.Unmarshal([]byte("[null,11]"), new(History)) == nil { t.Error("lost nested bound") }

    data := &contract.ObjectFields{
        Index: map[string]int{"selected":0, "scores":1, "history":2},
        Values: []any{nil, []any{float64(2)}, []any{nil, float64(1)}},
    }

    var request Request
    if err := request.DecodeContract(contract.Binary(data)); err != nil { t.Fatal(err) }
    if !request.Selected.Present || request.Selected.Value != nil || request.Scores[0] != 2 || request.History[0] != nil || *request.History[1] != 1 {
        t.Fatalf("bad binary decode: %#v", request)
    }

    data.Values[0] = float64(11)
    if request.DecodeContract(contract.Binary(data)) == nil { t.Error("accepted out-of-range selection") }
}
`
    )
    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)

test('array defaults distinguish nil from empty and uint8 lists stay numeric', async () => {
  const input = schema('Samples', {
    kind: 'object',
    fields: [
      {
        name: 'levels',
        required: false,
        shape: { kind: 'array', items: uint('uint8', 0, 200) },
        default: [7]
      },
      {
        name: 'labels',
        required: false,
        shape: { kind: 'array', items: { kind: 'string' } },
        default: ['test']
      }
    ]
  })

  await withTempDirectory('go-arrays-', async directory => {
    await writeModule(directory)
    await write(
      path.join(directory, 'contract.go'),
      goFile('contract', declarations(input))
    )

    await write(
      path.join(directory, 'contract_test.go'),
      String.raw`package contract
import ("encoding/json";"testing")
func TestArrayDefaults(t *testing.T) {
 raw,err:=json.Marshal(Samples{})
 if err!=nil || string(raw)!="{}" {t.Errorf("nil lists must select defaults: %s %v",raw,err)}
 for _,input:= range []string{"{\"levels\":[],\"labels\":[]}","{\"levels\":[0,200],\"labels\":[\"x\"]}"} {
   var sample Samples
   if err:=json.Unmarshal([]byte(input),&sample);err!=nil {t.Fatal(err)}
   raw,err:=json.Marshal(sample)
   if err!=nil || string(raw)!=input {t.Errorf("round trip %s: %s %v",input,raw,err)}
 }
 var sample Samples
 if err:=json.Unmarshal([]byte("{}"),&sample);err!=nil || len(sample.Levels)!=1 || sample.Levels[0]!=7 || len(sample.Labels)!=1 || sample.Labels[0]!="test" {t.Fatalf("missing defaults: %#v %v",sample,err)}
 for _,input:= range []string{"{\"levels\":[201]}","{\"levels\":\"AA==\"}","{\"labels\":null}"}{
   if json.Unmarshal([]byte(input),new(Samples))==nil { t.Errorf("accepted %s",input) }
 }
}
`
    )

    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)

test('request defaults preserve explicit null and valid zero values', async () => {
  const withDefault = (
    name: string,
    shape: ContractShape,
    value: unknown
  ): ContractField => ({ name, required: false, shape, default: value })

  const whitespace: ContractShape = {
    kind: 'enum',
    values: ['collapse', 'preserve']
  }
  const request = schema(
    'Request',
    {
      kind: 'object',
      fields: [
        withDefault('origin', { kind: 'string' }, ''),
        withDefault('label', { kind: 'string' }, 'fallback'),
        withDefault('enabled', { kind: 'boolean' }, true),
        withDefault(
          'notify',
          { kind: 'nullable', inner: { kind: 'boolean' } },
          false
        ),
        withDefault('whitespace', ref('Whitespace'), 'collapse'),
        withDefault('emptyChoice', ref('EmptyChoice'), 'fallback'),
        withDefault('inline', whitespace, 'collapse'),
        withDefault('literal', { kind: 'literal', value: 'fixed' }, 'fixed'),
        withDefault('count', uint('uint16', 0, 10), 2),
        withDefault('attempts', uint('uint8', 1, 10), 3),
        withDefault('title', { kind: 'string', minLength: 1 }, 'default'),
        {
          name: 'percentage',
          required: true,
          shape: { kind: 'number', min: 0, max: 100 }
        },
        {
          name: 'nullable',
          required: false,
          shape: { kind: 'nullable', inner: { kind: 'string' } }
        }
      ]
    },
    [
      { name: 'Whitespace', shape: whitespace },
      { name: 'EmptyChoice', shape: { kind: 'enum', values: ['', 'fallback'] } }
    ]
  )

  await withTempDirectory('go-defaults-', async directory => {
    await writeModule(directory)

    await write(
      `${directory}/contract.go`,
      goFile('contract', declarations(request))
    )

    await write(
      `${directory}/contract_test.go`,
      `package contract
import ("bytes"; "encoding/json"; "testing")
func TestRequest(t *testing.T) {
 var value Request
 if err := json.Unmarshal([]byte("{\\"percentage\\":12.5}"), &value); err != nil { t.Fatal(err) }
 if value.Notify == nil || *value.Notify { t.Fatalf("missing nullable default: %#v", value.Notify) }
 for _, literal := range []string{"null", "false", "true"} {
  input := []byte("{\\"percentage\\":0,\\"notify\\":" + literal + "}")
  var request Request
  if err := json.Unmarshal(input, &request); err != nil { t.Fatal(err) }
  encoded, err := json.Marshal(request)
  if err != nil { t.Fatal(err) }
  var result Request
  if err := json.Unmarshal(encoded, &result); err != nil { t.Fatal(err) }
  got, err := json.Marshal(result.Notify)
  if err != nil || string(got) != literal { t.Fatalf("notify: %s became %s after %s", literal, got, encoded) }
 }
 if value.Count != 2 || value.Percentage != 12.5 || value.Nullable.Present || !value.Enabled || value.Label != "fallback" || value.Whitespace != WhitespaceCollapse || value.EmptyChoice != EmptyChoiceFallback || value.Inline != "collapse" || value.Literal != "fixed" { t.Fatalf("wrong defaults: %#v", value) }
 if err := json.Unmarshal([]byte("{\\"percentage\\":0,\\"count\\":0,\\"nullable\\":null,\\"enabled\\":false,\\"label\\":\\"\\",\\"emptyChoice\\":\\"\\",\\"whitespace\\":\\"preserve\\"}"), &value); err != nil { t.Fatal(err) }
 if value.Count != 0 || !value.Nullable.Present || value.Nullable.Value != nil || value.Enabled || value.Label != "" || value.EmptyChoice != EmptyChoiceEmpty || value.Whitespace != WhitespacePreserve { t.Fatalf("lost zero or null: %#v", value) }
 raw, err := json.Marshal(value); if err != nil { t.Fatal(err) }
 if !bytes.Contains(raw, []byte("\\"count\\":0")) { t.Fatalf("lost explicit zero: %s", raw) }
 var roundTrip Request
 if err := json.Unmarshal(raw, &roundTrip); err != nil { t.Fatal(err) }
 if roundTrip.Count != 0 || roundTrip.Enabled || roundTrip.Label != "" || roundTrip.EmptyChoice != EmptyChoiceEmpty || roundTrip.Whitespace != WhitespacePreserve { t.Fatalf("lost explicit zero values: %s", raw) }
 if !roundTrip.Nullable.Present || roundTrip.Nullable.Value != nil { t.Fatalf("lost explicit null: %s", raw) }
 provided := "provided"
 value.Nullable.Present = false
 value.Nullable.Value = &provided
 raw, err = json.Marshal(value); if err != nil { t.Fatal(err) }
 if err := json.Unmarshal(raw, &roundTrip); err != nil { t.Fatal(err) }
 if !roundTrip.Nullable.Present || roundTrip.Nullable.Value == nil || *roundTrip.Nullable.Value != provided { t.Fatalf("lost present value: %s", raw) }
 raw, err = json.Marshal(Request{Percentage:12.5}); if err != nil { t.Fatal(err) }
 if bytes.Contains(raw, []byte("\\"whitespace\\"")) || bytes.Contains(raw, []byte("\\"inline\\"")) || bytes.Contains(raw, []byte("\\"literal\\"")) { t.Fatalf("serialized invalid enum or literal zero: %s", raw) }
 if err := json.Unmarshal(raw, &roundTrip); err != nil { t.Fatal(err) }
 if roundTrip.Attempts != 3 || roundTrip.Title != "default" { t.Fatalf("serialized invalid zero values: %s", raw) }
 if roundTrip.Whitespace != WhitespaceCollapse || roundTrip.Inline != "collapse" || roundTrip.Literal != "fixed" || roundTrip.EmptyChoice != EmptyChoiceEmpty || roundTrip.Enabled || roundTrip.Label != "" || roundTrip.Count != 0 { t.Fatalf("wrong omitted defaults: %#v", roundTrip) }
 for _, raw := range []string{"{\\"percentage\\":100.1}", "{\\"percentage\\":-1}", "{\\"percentage\\":5,\\"count\\":11}", "{\\"percentage\\":null}"} {
  if json.Unmarshal([]byte(raw), new(Request)) == nil { t.Fatalf("accepted %s", raw) }
 }
}
`
    )

    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)

test('direct generated decoders reject duplicate keys and lossy Unicode repairs', async () => {
  const text = schema('Text', object({ value: { kind: 'string' } }))

  const invalid = [
    String.raw`{"value":"a","value":"b"}`,
    String.raw`{"value":"a","\u0076alue":"b"}`,
    String.raw`{"value":"\ud800"}`,
    String.raw`{"value":"\udc00"}`,
    String.raw`{"value":"\ud800x"}`,
    String.raw`{"value":"\ud800\u0041"}`,
    String.raw`{"value":"x"} {"value":"y"}`
  ]

  const valid = [
    String.raw`{"value":"\ud83d\ude00"}`,
    String.raw`{"value":"\\ud800"}`,
    String.raw`{"value":"\ufffd"}`
  ]

  await withTempDirectory('go-strict-json-', async directory => {
    await writeModule(directory)

    await write(
      `${directory}/contract.go`,
      goFile('contract', declarations(text))
    )

    await write(
      `${directory}/contract_test.go`,
      `package contract
import "testing"
func TestDirectDecoder(t *testing.T) {
 for _, raw := range []string{${invalid.map(value => JSON.stringify(value)).join(',')}} {
  if err := new(Text).UnmarshalJSON([]byte(raw)); err == nil { t.Fatalf("accepted invalid JSON %s", raw) }
 }
 for _, raw := range []string{${valid.map(value => JSON.stringify(value)).join(',')}} {
  if err := new(Text).UnmarshalJSON([]byte(raw)); err != nil { t.Fatalf("rejected valid JSON %s: %v", raw, err) }
 }
 raw := append([]byte(${JSON.stringify('{"value":"')}), 0xff)
 raw = append(raw, []byte(${JSON.stringify('"}')})...)
 if err := new(Text).UnmarshalJSON(raw); err == nil { t.Fatal("repaired invalid UTF-8") }
}
`
    )

    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)

test('generated Go string bounds count Unicode scalars and preserve one-sided and zero bounds', async () => {
  const text = schema(
    'Text',
    object({
      value: { kind: 'string', minLength: 2, maxLength: 2 },
      lower: { kind: 'string', minLength: 2 },
      upper: { kind: 'string', maxLength: 2 },
      empty: { kind: 'string', maxLength: 0 }
    })
  )

  const fields = { lower: '日😀字', upper: '', empty: '' }

  const cases = [
    ...['ab', '日😀', 'e\u0301'].map(
      value => [{ ...fields, value }, true] as const
    ),
    ...['', '日', '😀', 'abc', '日😀字', '\ud800x', 'x\udc00', null, 2].map(
      value => [{ ...fields, value }, false] as const
    ),
    [{ ...fields, value: '日😀', lower: '😀' }, false],
    [{ ...fields, value: '日😀', upper: '日😀字' }, false],
    [{ ...fields, value: '日😀', empty: '😀' }, false]
  ] as const

  const testSource =
    'package contract\nimport ("encoding/json"; "testing")\nfunc TestStringLengths(t *testing.T) {\n' +
    cases
      .map(([value, valid]) => {
        const raw = JSON.stringify(JSON.stringify(value))

        return (
          'if err := json.Unmarshal([]byte(' +
          raw +
          '), new(Text)); (err == nil) != ' +
          valid +
          ' { t.Errorf("decode %q: %v", ' +
          raw +
          ', err) }'
        )
      })
      .join('\n') +
    '\n}\n'

  await withTempDirectory('go-string-length-', async directory => {
    await writeModule(directory)

    await write(
      directory + '/contract.go',
      goFile('contract', declarations(text))
    )

    await write(directory + '/contract_test.go', testSource)
    await runCommand(['go', 'test', './...'], directory)
  })
}, 60_000)
