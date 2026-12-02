import { expect, mock, test } from 'claude-code/testing'

import { cacheLabel, contextColor, effortLabel, CYAN, FIVE_MIN_MS, hexagon, HOUR_MS, modelLabel, OFF_WHITE, ORANGE, ttlFromUsage } from './register'

const band =
  ({
    plugin: 'cache-line',
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: 100,
      scroll: { offset: 0, bodyRows: 9 },
      view: {},
    },
  }) as const

const start = async ($: any, on: any, percent: number) => {
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200_000, tokens: percent * 2000, percent },
      rateLimits: [],
    },
  }))
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  const clock = mock.clock(on, { now: 1_000 })
  on('session.model', () => ({ value: 'claude-opus-5-5[1m]' }))
  on('classic.SessionStart', () => ({}))
  await $.session.start({ cwd: '/r', surface: 'terminal', isInteractive: true })
  return clock
}

test('cache label counts down one hour, then reads cold', () => {
  expect(cacheLabel(null, 5)).toBe('cold')
  expect(cacheLabel(0, 0)).toBe('warm (60m)')
  // A clock read a moment before the request never shows more than the lifetime.
  expect(cacheLabel(5_000, 0)).toBe('warm (60m)')
  expect(cacheLabel(0, HOUR_MS - 61_000)).toBe('warm (2m)')
  expect(cacheLabel(0, HOUR_MS)).toBe('cold')
  expect(cacheLabel(0, 4 * 60_000, FIVE_MIN_MS)).toBe('warm (1m)')
  expect(cacheLabel(0, FIVE_MIN_MS, FIVE_MIN_MS)).toBe('cold')
})

test('hexagons: outline when empty, then slices 1 to 6', () => {
  expect(hexagon(null)).toBe('\u{F02D9}')
  expect(hexagon(0)).toBe('\u{F02D9}')
  expect(hexagon(1)).toBe('\u{F0AC3}')
  expect(hexagon(8)).toBe('\u{F0AC3}')
  expect(hexagon(50)).toBe('\u{F0AC5}')
  expect(hexagon(100)).toBe('\u{F0AC8}')
  expect(hexagon(130)).toBe('\u{F0AC8}')
})

const statusLine = {
  plugin: 'cache-line',
  component: 'StatusLine',
  surface: 'terminal',
  props: { text: 'old line', isManaged: false, isWorking: false, maxRows: 5, columns: 100 },
} as const

const expectInfo = async (ui: any, glyphs = '') => {
  // 40% -> 2 of 6 slices.
  const g = (n: number) => (glyphs ? `${hexagon((n / 6) * 100)} ` : '')
  const context = await ui.find({ type: 'Text', text: /context: 40%/ })
  expect(context?.text).toBe(`${g(2)}context: 40%`)
  expect(context?.props.color).toBe(OFF_WHITE)
  const cache = await ui.find({ type: 'Text', text: /cache/ })
  expect(cache?.text).toBe('cache: cold')
  expect(cache?.props.color).toBe(CYAN)
  const model = await ui.find({ type: 'Text', text: /Opus/ })
  expect(model?.text).toBe('\u{F0766} Opus 5.5 [1m]')
  expect(model?.props.color).toBe(ORANGE)
}

test('terminal: the info replaces the status line, nothing above the prompt', async ($, on) => {
  await start($, on, 40)
  const line = await $.ui.mount(statusLine)
  await expectInfo(line, 'glyphs')
  expect(await line.find({ type: 'Text', text: /old line/ })).toBeUndefined()
  expect(await line.keepsBeneath()).toBe(false)
  await line.unmount()

  const above = await $.ui.mount({ ...band, surface: 'terminal' })
  expect(await above.keepsBeneath()).toBe(true)
  expect(await above.find({ type: 'Text', text: /context/ })).toBeUndefined()
  await above.unmount()
})

test('desktop: the whole bar stays above the prompt', async ($, on) => {
  await start($, on, 40)
  const ui = await $.ui.mount({ ...band, surface: 'desktop' })
  await expectInfo(ui)
  expect(await ui.find({ type: 'Button' })).toBeUndefined()
  await ui.unmount()
})

const usage = (m5: number, h1: number) => ({
  input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: m5 + h1,
  ephemeral_5m_input_tokens: m5, ephemeral_1h_input_tokens: h1, model: 'm',
})

test('the lifetime comes from the cache write the API reports', () => {
  expect(ttlFromUsage(usage(0, 900) as any, 0)).toBe(HOUR_MS)
  expect(ttlFromUsage(usage(900, 0) as any, HOUR_MS)).toBe(FIVE_MIN_MS)
  expect(ttlFromUsage(usage(10, 900) as any, HOUR_MS)).toBe(FIVE_MIN_MS)
  expect(ttlFromUsage(usage(0, 0) as any, FIVE_MIN_MS)).toBe(FIVE_MIN_MS)
  expect(ttlFromUsage(null, 0)).toBe(0)
})

const warm = async ($: any, on: any, m5: number, h1: number) => {
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: usage(m5, h1) }
  })
  const clock = await start($, on, 10)
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1 }));
  return clock
}

test('a 1-hour cache write counts down from 60m', async ($, on) => {
  const clock = await warm($, on, 0, 900)
  const ui = await $.ui.mount(statusLine)
  await ui.keepsBeneath()
  const cache = await ui.find({ type: 'Text', text: /cache/ })
  expect(cache?.text).toBe('cache: warm (60m)')
  expect(cache?.props.color).toBe(ORANGE)
  await clock.advance(45 * 60_000)
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe('cache: warm (15m)')
  await clock.advance(16 * 60_000)
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe('cache: cold')
  await ui.unmount()
})

test('a 5-minute cache write goes cold after 5 minutes', async ($, on) => {
  const clock = await warm($, on, 900, 0)
  const ui = await $.ui.mount(statusLine)
  await ui.keepsBeneath()
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe('cache: warm (5m)')
  await clock.advance(5 * 60_000)
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe('cache: cold')
  await ui.unmount()
})

test('model ids read as names', () => {
  expect(modelLabel('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelLabel('claude-haiku-5-5-20261001')).toBe('Haiku 5.5')
  expect(modelLabel('claude-sonnet-5-5[1m]')).toBe('Sonnet 5.5 [1m]')
  expect(modelLabel('Opus 5.5')).toBe('Opus 5.5')
})

test('a resumed session counts down from its last response', async ($, on) => {
  const clock = await start($, on, 10)
  await clock.set(10 * 60_000)
  await $.classic.SessionStart({ source: 'resume', seconds_since_last_response: 600 } as any)
  const ui = await $.ui.mount(statusLine)
  await ui.keepsBeneath()
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe('cache: warm (50m)')
  await ui.unmount()
})

test('/clear makes the cache cold', async ($, on) => {
  const clock = await warm($, on, 0, 900)
  await clock.advance(60_000)
  await $.classic.SessionStart({ source: 'clear' } as any)
  const ui = await $.ui.mount(statusLine)
  await ui.keepsBeneath()
  expect((await ui.find({ type: 'Text', text: /cache/ }))?.text).toBe('cache: cold')
  await ui.unmount()
})

test('context is off-white, yellow from 70%, red from 85%', () => {
  expect(contextColor(null)).toBe(OFF_WHITE)
  expect(contextColor(69)).toBe(OFF_WHITE)
  expect(contextColor(70)).toBe('#e6c300')
  expect(contextColor(84)).toBe('#e6c300')
  expect(contextColor(85)).toBe('#ff5050')
})

for (const [percent, tint] of [[69, OFF_WHITE], [70, '#e6c300'], [85, '#ff5050'], [90, '#ff5050']] as const) {
  test(`the drawn status line colors context ${percent}% ${tint}`, async ($, on) => {
    await start($, on, percent)
    const ui = await $.ui.mount(statusLine)
    await ui.keepsBeneath()
    expect((await ui.find({ type: 'Text', text: /context:/ }))?.props.color).toBe(tint)
    await ui.unmount()
  })
}

test('the model shows the effort the last main request sent, not a subagent', async ($, on) => {
  on('turn.step', async function* (_: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  })
  await start($, on, 10)
  const ui = await $.ui.mount(statusLine)
  await ui.keepsBeneath()
  expect((await ui.find({ type: 'Text', text: /Opus/ }))?.text).toBe('\u{F0766} Opus 5.5 [1m]')
  for await (const _ of $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1, effort: 'high' }));
  expect((await ui.find({ type: 'Text', text: /Opus/ }))?.text).toBe(`\u{F0766} Opus 5.5 [1m] (${effortLabel('high')})`)
  for await (const _ of $.turn.step({ turnId: 't', index: 1, model: 'm', messageCount: 1, effort: 'low', agentId: 'a1' }));
  expect((await ui.find({ type: 'Text', text: /Opus/ }))?.text).toBe(`\u{F0766} Opus 5.5 [1m] (${effortLabel('high')})`)
  await ui.unmount()
})

test('effort levels map to hexagon slices', () => {
  expect(['low', 'medium', 'high', 'xhigh', 'max'].map(effortLabel)).toEqual(
    [1, 2, 4, 5, 6].map((n, i) => `${String.fromCodePoint(0xf0ac2 + n)} ${['low', 'medium', 'high', 'xhigh', 'max'][i]}`),
  )
  expect(effortLabel('7')).toBe('7')
})
