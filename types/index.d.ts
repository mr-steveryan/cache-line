declare module 'claude-code' {
  interface PluginState {
    'cache-line': {
      context: number | null
      lastRequestAt: number | null
      cacheTtlMs: number
      effort: string | null
      now: number
    }
  }
}
