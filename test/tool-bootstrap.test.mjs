import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, inject } from '../preset/tool-bootstrap.mjs'

/** Build a mock ctx that captures listeners and returns a controllable next(). */
function makeCtx() {
  const handlers = new Map()
  const options = new Map()
  return {
    handlers,
    options,
    logger: { warn() {} },
    on(event, handler, opts) {
      handlers.set(event, handler)
      if (opts) options.set(event, opts)
    },
  }
}

function makeSession(events = []) {
  return { id: `s-${Math.random()}`, events }
}

function makeAgent(events) {
  return { session: makeSession(events) }
}

const CONFIG = {
  shellTools: ['bash', 'pwsh'],
  commonTools: ['read'],
  promoteOn: 'either',
  bootstrapMaxTokens: 1024,
  suppressedContextSources: ['agent-instructions', 'skill-catalog'],
}

const FULL_TOOLS = [
  { name: 'bash' }, { name: 'read' },
  { name: 'ask_user_question' }, { name: 'edit' },
]

test('export inject is an empty array (no own service injections)', () => {
  assert.deepEqual(inject, [])
})

test('bootstrap phase: first request sees bash + read only', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('system-prompt/assemble')
  assert.ok(handler)
  const assembled = { tools: FULL_TOOLS, sections: [] }
  const result = await handler({}, { agent: makeAgent([]) }, async () => assembled)
  assert.deepEqual(result.tools.map((t) => t.name).sort(), ['bash', 'read'])
})

test('promoted by tool/call: full catalog passes through unchanged', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('system-prompt/assemble')
  const assembled = { tools: FULL_TOOLS, sections: ['keep'] }
  const result = await handler({}, { agent: makeAgent([{ type: 'tool/call' }]) }, async () => assembled)
  assert.equal(result, assembled)
})

test('promoted by assistant/message: full catalog passes through', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('system-prompt/assemble')
  const assembled = { tools: FULL_TOOLS }
  const result = await handler({}, { agent: makeAgent([{ type: 'assistant/message' }]) }, async () => assembled)
  assert.equal(result, assembled)
})

test('agent undefined (no session): no bootstrap filtering', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('system-prompt/assemble')
  const assembled = { tools: FULL_TOOLS }
  const result = await handler({}, undefined, async () => assembled)
  assert.equal(result, assembled)
})

test('only pwsh available: bootstrap picks pwsh + read', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('system-prompt/assemble')
  const tools = [{ name: 'pwsh' }, { name: 'read' }, { name: 'edit' }]
  const result = await handler({}, { agent: makeAgent([]) }, async () => ({ tools }))
  assert.deepEqual(result.tools.map((t) => t.name).sort(), ['pwsh', 'read'])
})

test('request cap: unpromoted first request forced to 1024 maxTokens', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('agent/request')
  const resolved = { maxTokens: 256000, model: 'deepseek-v4-pro' }
  const result = await handler({ agent: makeAgent([]) }, async () => resolved)
  assert.equal(result.maxTokens, 1024)
  assert.equal(result.model, 'deepseek-v4-pro')
})

test('request cap release: promoted request strips the injected 1024 cap', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('agent/request')
  const result = await handler(
    { agent: makeAgent([{ type: 'tool/call' }]) },
    async () => ({ maxTokens: 1024, other: 1 }),
  )
  assert.ok(!('maxTokens' in result))
  assert.equal(result.other, 1)
})

test('request after promotion with a different maxTokens stays untouched', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('agent/request')
  const result = await handler(
    { agent: makeAgent([{ type: 'assistant/message' }]) },
    async () => ({ maxTokens: 2048 }),
  )
  assert.equal(result.maxTokens, 2048)
})

test('pre-step strip: suppressed sources removed on request #1', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  assert.deepEqual(ctx.options.get('agent/pre-step'), { prepend: true })
  const handler = ctx.handlers.get('agent/pre-step')
  const decision = {
    kind: 'enter',
    messages: [
      { role: 'user', source: { kind: 'skill-catalog' } },
      { role: 'user', source: { kind: 'agent-instructions' } },
      { role: 'user', content: 'user prompt' },
    ],
  }
  const result = await handler({ agent: makeAgent([]) }, async () => decision)
  assert.equal(result.kind, 'enter')
  assert.equal(result.messages.length, 1)
  assert.deepEqual(result.messages[0], { role: 'user', content: 'user prompt' })
})

test('pre-step reject passes through untouched', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('agent/pre-step')
  const reject = { kind: 'reject' }
  const result = await handler({ agent: makeAgent([]) }, async () => reject)
  assert.equal(result, reject)
})

test('pre-step after promotion keeps injected context', async () => {
  const ctx = makeCtx()
  apply(ctx, CONFIG)
  const handler = ctx.handlers.get('agent/pre-step')
  const decision = {
    kind: 'enter',
    messages: [{ role: 'user', source: { kind: 'skill-catalog' } }],
  }
  const result = await handler(
    { agent: makeAgent([{ type: 'tool/call' }]) },
    async () => decision,
  )
  assert.equal(result, decision)
})

test('suppressedContextSources [] disables the pre-step context filter', async () => {
  const ctx = makeCtx()
  apply(ctx, { ...CONFIG, suppressedContextSources: [] })
  const handler = ctx.handlers.get('agent/pre-step')
  const decision = {
    kind: 'enter',
    messages: [{ role: 'user', source: { kind: 'skill-catalog' } }],
  }
  const result = await handler({ agent: makeAgent([]) }, async () => decision)
  assert.equal(result, decision)
})

test('config validation rejects bad values', () => {
  assert.throws(() => apply(makeCtx(), { ...CONFIG, commonTools: [] }), TypeError)
  assert.throws(() => apply(makeCtx(), { ...CONFIG, shellTools: ['bash', 1] }), TypeError)
  assert.throws(() => apply(makeCtx(), { ...CONFIG, promoteOn: 'never' }), TypeError)
  assert.throws(() => apply(makeCtx(), { ...CONFIG, bootstrapMaxTokens: 0 }), TypeError)
})
