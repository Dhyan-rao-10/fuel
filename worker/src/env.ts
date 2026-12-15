export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  AI?: Ai
  /** Shared secret the app sends as a Bearer token. */
  APP_TOKEN: string
  /** Set in wrangler.jsonc (production) or .dev.vars (local). */
  AI_CHAIN?: string
  GEMINI_API_KEY?: string
  GROQ_API_KEY?: string
  OPENROUTER_API_KEY?: string
  /** Web search for restaurant and brand dishes (tavily.com, free plan). */
  TAVILY_API_KEY?: string
  /** Claude Code on your own laptop (src/laptop.ts), when the laptop is on. */
  LAPTOP?: DurableObjectNamespace
  /** Local testing only: enables the fake "mock" provider. */
  ALLOW_MOCK?: string
}
