import { atom, read, update } from 'claude-code'
import type { ElementTable, EngineInterface, Register, TurnUsage } from 'claude-code'

const context = atom({ plugin: 'cache-line', key: 'context' } as const, null as number | null)
const effort = atom({ plugin: 'cache-line', key: 'effort' } as const, null as string | null)
const lastRequestAt = atom({ plugin: 'cache-line', key: 'lastRequestAt' } as const, null as number | null)
const now = atom({ plugin: 'cache-line', key: 'now' } as const, 0)
const cacheTtlMs = atom({ plugin: 'cache-line', key: 'cacheTtlMs' } as const, 0)

export const HOUR_MS = 60 * 60 * 1000
export const FIVE_MIN_MS = 5 * 60 * 1000

// The lifetime the API reports for the request's cache write: the shorter when
// it wrote both; a read-only request keeps the last write's lifetime (0: none yet).
export const ttlFromUsage = (u: TurnUsage | null, prev: number) =>
  (u?.ephemeral_5m_input_tokens ?? 0) > 0 ? FIVE_MIN_MS
  : (u?.ephemeral_1h_input_tokens ?? 0) > 0 ? HOUR_MS
  : prev

export const cacheLabel = (at: number | null, t: number, known?: number) => {
  // shortcut: until a response names a lifetime (0 or none), assume the hour; a 5-minute cache
  // then reads warm too long until its first reply. Fine: the first reply names it.
  const ttl = known || HOUR_MS
  const left = at === null ? 0 : Math.min(ttl, at + ttl - t)
  return left > 0 ? `warm (${Math.ceil(left / 60_000)}m)` : 'cold'
}

// Nerd Font (Material Design) hexagons: the outline when empty, then slices 1 to 6.
export const hexagon = (p: number | null) => {
  // Any use shows at least one slice, so 3% never looks like 0%.
  const n = p === null || p <= 0 ? 0 : Math.max(1, Math.min(6, Math.round((p / 100) * 6)))
  return String.fromCodePoint(n === 0 ? 0xf02d9 : 0xf0ac2 + n)
}

const RING_PX = 26
const ringSvg = (p: number, stroke: string) => {
  const m = RING_PX / 2, r = m - 2.5, c = 2 * Math.PI * r, dash = (Math.min(p, 100) / 100) * c
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${RING_PX}" height="${RING_PX}" viewBox="0 0 ${RING_PX} ${RING_PX}"><circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="#8884" stroke-width="3"/><circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="${stroke}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${dash} ${c}" transform="rotate(-90 ${m} ${m})"/></svg>`
}

// `claude-opus-5-5[1m]` reads `Opus 5.5 [1m]`; any other name is shown as given.
export const modelLabel = (id: string) => {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)(?:-\d{8})?(\[1m\])?$/.exec(id)
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}.${m[3]}${m[4] ? ` ${m[4]}` : ''}` : id
}

// The five effort levels as hexagon slices: low 1/6 ... max 6/6. A numeric effort shows no icon.
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']
export const effortLabel = (level: string) => {
  const i = LEVELS.indexOf(level)
  return i < 0 ? level : `${hexagon(((i + 1) / LEVELS.length) * 100)} ${level}`
}

export const OFF_WHITE = '#e8e4dc'
// Claude orange for the model and a warm cache; cyan for a cold one.
export const ORANGE = '#d97757'
export const CYAN = '#56c8d8'
// Context: yellow from 70% (time to compact), red from 85%.
export const contextColor = (p: number | null) =>
  p !== null && p >= 85 ? '#ff5050' : p !== null && p >= 70 ? '#e6c300' : OFF_WHITE

// One row of text: model, context ... cache.
const info = async ($: EngineInterface, els: ElementTable, isTerminal: boolean, width: number) => {
  const { Box, Text } = els
  const cache = cacheLabel(await read($, lastRequestAt), await read($, now), await read($, cacheTtlMs))
  const model = modelLabel(await $.session.model())
  const level = await read($, effort)

  const p = await read($, context)
  const label = `context: ${p === null ? '–' : `${Math.round(p)}%`}`
  const tint = contextColor(p)
  // The terminal's table carries an Svg it draws as a blank cell, so ask the surface.
  const fill =
    p !== null && !isTerminal && 'Svg' in els ? (
      <Box flexDirection="row" gap={1} alignItems="center">
        <els.Svg source={ringSvg(p, tint)} alt={label} width={RING_PX} height={RING_PX} />
        <Text color={tint}>{label}</Text>
      </Box>
    ) : (
      <Text color={tint}>{`${hexagon(p)} ${label}`}</Text>
    )

  return (
    <Box flexDirection="row" justifyContent="space-between" width={width}>
      <Box flexDirection="row" gap={2}>
        {/* nf-md-circle_outline: its centre sits at the name's mid-height in Nerd Fonts, unlike ○ (U+25CB), which sits at x-height. */}
        <Text color={ORANGE}>{`\u{F0766} ${model}${level ? ` (${effortLabel(level)})` : ''}`}</Text>
        {fill}
      </Box>
      <Text color={cache === 'cold' ? CYAN : ORANGE}>cache: {cache}</Text>
    </Box>
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    const u = await $.session.usage()
    await update($, context, () => u.context.percent ?? null)
    const t = await $.clock.now()
    await update($, now, prev => Math.max(prev, t))
    // Redraw the cache countdown every 30 s; reads only the clock.
    $.clock.every(30_000, () => void $.clock.now().then(t => update($, now, prev => Math.max(prev, t))))
    return result
  })

  on('session.measure', async ($, e, next) => {
    await update($, context, () => e.context.percent ?? null)
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    // shortcut: no API reads the effort setting, so this shows the level the last main request sent;
    // a /effort change shows at the next request. Upgrade if the engine adds a read.
    if (!e.agentId && e.effort !== undefined) await update($, effort, () => String(e.effort))
    // The cache lifetime counts from the request's start, not its response's end.
    const t = await $.clock.now()
    const result = yield* next(e)
    // Only an answered main-thread request touched the cache.
    if (!e.agentId && result.usage) {
      await update($, cacheTtlMs, prev => ttlFromUsage(result.usage, prev))
      await update($, lastRequestAt, () => t)
      const end = await $.clock.now()
      await update($, now, prev => Math.max(prev, end))
    }
    return result
  })

  // A resumed session's cache may still be warm: start the countdown from its last response.
  // shortcut: the engine gives the last response's end, not its request's start, so this can read
  // up to one reply's length warmer than the truth; fine for a minutes-level countdown.
  // /clear starts a new conversation, whose prefix nothing has cached yet.
  on('classic.SessionStart', async ($, e, next) => {
    if (e.source === 'clear') await update($, lastRequestAt, () => null)
    const since = e.seconds_since_last_response
    if ((e.source === 'resume' || e.source === 'fork') && typeof since === 'number') {
      const t = await $.clock.now()
      await update($, lastRequestAt, () => t - since * 1000)
      await update($, now, prev => Math.max(prev, t))
    }
    return next(e)
  })

  // A compaction replaces the cached prefix, so the next request starts cold.
  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    if (!('skip' in result && result.skip)) await update($, lastRequestAt, () => null)
    return result
  })

  // In the terminal the info row replaces the status line.
  on('ui.render', { component: 'StatusLine' }, async ($, e) =>
    info($, $.ui.resolve(e), true, e.props.columns),
  )

  // The desktop app has no status line, so the same row draws above its prompt.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) =>
    e.props.hasSurvey || e.surface === 'terminal' ? next(e) : info($, $.ui.resolve(e), false, e.props.bodyColumns),
  )
}
