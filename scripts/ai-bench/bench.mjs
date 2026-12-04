// AI benchmark: runs every candidate model on your own meal photos and scores them, so the Worker's
// AI_CHAIN can lead with the best free model. It calls the providers with the exact prompts,
// request code and validation the Worker uses (imported from worker/src/ai).
//
//   npm run ai-bench                          models from AI_CHAIN in worker/wrangler.jsonc
//   npm run ai-bench -- --models gemini:gemini-flash-latest,groq:qwen/qwen3.8-27b
//   npm run ai-bench -- --limit 5             only the first 5 meals (saves free quota)
//   npm run ai-bench -- --dry                 check meals.json and photos, call nothing
//
// Keys come from environment variables or worker/.dev.vars (GEMINI_API_KEY, GROQ_API_KEY,
// OPENROUTER_API_KEY). See README.md for how to describe your meals in meals.json.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { callProvider, extractJson, isConfigured, parseChain, RateLimitError } from '../../worker/src/ai/providers.ts'
import { MEAL_SYSTEM, mealUserText } from '../../worker/src/ai/prompts.ts'
import { mealSchema } from '../../worker/src/ai/schemas.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')

// ---------- options ----------
const args = process.argv.slice(2)
const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined }
const flag = (name) => args.includes(`--${name}`)
const mealsFile = path.resolve(opt('meals') ?? path.join(here, 'meals.json'))
const photoDir = path.dirname(mealsFile)
const limit = Number(opt('limit') ?? Infinity)
// Free tiers allow roughly 10-30 requests a minute; stay under the strictest.
const gapMs = Number(opt('gap') ?? 7000)

function readDevVars() {
  const file = path.join(root, 'worker/.dev.vars')
  if (!fs.existsSync(file)) return {}
  return Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/)
    .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]))
}
const env = { ...readDevVars(), ...process.env }

function defaultModels() {
  const wrangler = fs.readFileSync(path.join(root, 'worker/wrangler.jsonc'), 'utf8')
  const m = wrangler.match(/"AI_CHAIN"\s*:\s*"([^"]+)"/)
  if (!m) throw new Error('No AI_CHAIN in worker/wrangler.jsonc; pass --models')
  return m[1]
}
const models = parseChain(opt('models') ?? defaultModels())
  .filter((s) => s.provider !== 'workers-ai') // needs the Worker's AI binding; test it via the deployed app

// ---------- meals ----------
if (!fs.existsSync(mealsFile)) {
  console.error(`No ${path.relative(root, mealsFile)} yet. Copy meals.example.json to meals.json, put your photos next to it and fill in what was on each plate.`)
  process.exit(1)
}
const meals = JSON.parse(fs.readFileSync(mealsFile, 'utf8')).slice(0, limit)
const problems = []
for (const [i, m] of meals.entries()) {
  const where = `meal ${i + 1}${m.photo ? ` (${m.photo})` : ''}`
  if (!m.photo && !m.text) problems.push(`${where}: needs "photo" or "text"`)
  if (m.photo && !fs.existsSync(path.join(photoDir, m.photo))) problems.push(`${where}: photo not found next to meals.json`)
  if (m.photo && /\.hei[cf]$/i.test(m.photo)) problems.push(`${where}: HEIC can't be read here; export it as JPEG (see README)`)
  if (!Array.isArray(m.items) || !m.items.length) problems.push(`${where}: "items" should list what was on the plate, e.g. ["roti", "toor dal"]`)
  if (!(m.kcal > 0)) problems.push(`${where}: "kcal" (your best known total) is missing`)
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1) }

/** Same preparation as the app: longest side 1024 px, JPEG quality 82, EXIF rotation applied. */
async function prepare(file) {
  const buf = await sharp(path.join(photoDir, file)).rotate()
    .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()
  return { mime: 'image/jpeg', data: buf.toString('base64') }
}

const usable = models.filter((s) => isConfigured(s, env))
for (const s of models.filter((x) => !usable.includes(x))) console.log(`skip ${s.provider}:${s.model} (no key)`)
console.log(`${meals.length} meals × ${usable.length} models`)
if (flag('dry') || !usable.length) process.exit(usable.length || flag('dry') ? 0 : 1)

const images = await Promise.all(meals.map((m) => (m.photo ? prepare(m.photo) : undefined)))

// ---------- scoring ----------
const norm = (s) => String(s ?? '').toLowerCase()
/** An expected item counts as found if any of its words (3+ letters, allowing plurals) is in a returned item. */
const SAME = [
  ['roti', 'chapati', 'chapathi', 'phulka', 'fulka'], ['curd', 'dahi', 'yogurt', 'yoghurt'], ['dal', 'daal', 'dhal', 'lentil'],
  ['rice', 'chawal'], ['chai', 'tea'], ['buttermilk', 'chaas', 'chhach'], ['sabzi', 'sabji', 'subzi', 'curry'],
  ['paratha', 'parantha'], ['egg', 'anda'], ['potato', 'aloo'], ['paneer', 'cottage'], ['chana', 'chole', 'chickpea'],
  ['toor', 'arhar', 'tuvar', 'pigeon'], ['salad', 'cucumber', 'kachumber'],
]
const variants = (w) => SAME.find((g) => g.some((x) => w.startsWith(x))) ?? [w]
/** An expected item counts as found if any of its words (3+ letters, plural or synonym) is in a returned item. */
function found(expected, returned) {
  const words = norm(expected).split(/[^a-z]+/).filter((w) => w.length > 2).map((w) => w.replace(/e?s$/, ''))
  return returned.some((r) => {
    const t = `${norm(r.name)} ${norm(r.search)}`
    return words.some((w) => variants(w).some((v) => t.includes(v)))
  })
}

async function runOne(spec, meal, image) {
  const started = Date.now()
  const out = { ok: false, ms: 0 }
  try {
    const raw = await callProvider(spec, { system: MEAL_SYSTEM, text: mealUserText(meal.text, !!image), image }, env)
    out.ms = Date.now() - started
    const parsed = mealSchema.safeParse(extractJson(raw))
    if (!parsed.success) { out.error = 'invalid JSON shape'; return out }
    const items = parsed.data.items
    out.ok = true
    out.items = items.map((x) => `${x.name} ${Math.round(x.grams)} g ${Math.round(x.kcal)} kcal`)
    out.kcal = items.reduce((s, x) => s + x.kcal, 0)
    out.protein = items.reduce((s, x) => s + (x.protein ?? 0), 0)
    out.recall = meal.items.filter((e) => found(e, items)).length / meal.items.length
    out.extra = items.filter((r) => !meal.items.some((e) => found(e, [r]))).length
  } catch (e) {
    out.ms = Date.now() - started
    out.error = e instanceof RateLimitError ? 'rate limited' : (e instanceof Error ? e.message : String(e)).slice(0, 160)
    out.rateLimited = e instanceof RateLimitError
  }
  return out
}

const median = (xs) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : '–')

// Models run in parallel; each model works through the meals one by one, pausing between calls.
const results = await Promise.all(usable.map(async (spec) => {
  const name = `${spec.provider}:${spec.model}`
  const runs = []
  for (const [i, meal] of meals.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, gapMs))
    const r = await runOne(spec, meal, images[i])
    runs.push(r)
    process.stdout.write(`${name} ${i + 1}/${meals.length} ${r.ok ? `${Math.round(r.kcal)} kcal, ${(r.ms / 1000).toFixed(1)} s` : r.error}\n`)
    if (r.rateLimited) { console.log(`${name}: rate limited, stopping this model (its free quota may be used up for today)`); break }
  }
  const ok = runs.filter((r) => r.ok)
  const kcalErr = ok.map((r) => (r.kcal - meals[runs.indexOf(r)].kcal) / meals[runs.indexOf(r)].kcal)
  const protErr = ok.filter((r) => meals[runs.indexOf(r)].protein > 0)
    .map((r) => Math.abs(r.protein - meals[runs.indexOf(r)].protein) / meals[runs.indexOf(r)].protein)
  return {
    model: name,
    answered: `${ok.length}/${meals.length}`,
    itemsFound: mean(ok.map((r) => r.recall)),
    extraItems: mean(ok.map((r) => r.extra)),
    kcalError: median(kcalErr.map(Math.abs)),
    kcalBias: median(kcalErr),
    proteinError: median(protErr),
    medianSeconds: median(ok.map((r) => r.ms / 1000)),
    runs: runs.map((r, i) => ({ meal: meals[i].photo ?? meals[i].text, truthKcal: meals[i].kcal, ...r })),
  }
}))

// Rank: answered everything first, then calorie error, then items found, then speed.
const score = (r) => (Number(r.answered.split('/')[0]) / meals.length) * 2 - (r.kcalError || 1) + r.itemsFound * 0.5 - r.medianSeconds / 100
results.sort((a, b) => score(b) - score(a))

const rows = [
  ['Model', 'Answered', 'Items found', 'Extra items', 'kcal error', 'kcal bias', 'Protein error', 'Median time'],
  ...results.map((r) => [r.model, r.answered, pct(r.itemsFound), Number.isFinite(r.extraItems) ? r.extraItems.toFixed(1) : '–',
    pct(r.kcalError), Number.isFinite(r.kcalBias) ? `${r.kcalBias > 0 ? '+' : ''}${Math.round(r.kcalBias * 100)}%` : '–',
    pct(r.proteinError), Number.isFinite(r.medianSeconds) ? `${r.medianSeconds.toFixed(1)} s` : '–']),
]
const md = [
  `# AI benchmark, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  '',
  `${meals.length} meals. kcal error is the median miss on the whole meal (lower is better); bias shows whether a model tends to over (+) or under (−) estimate. Items found is the share of foods on the plate the model named.`,
  '',
  `| ${rows[0].join(' | ')} |`,
  `|${rows[0].map(() => '---').join('|')}|`,
  ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`),
  '',
  results[0] ? `Suggested first choice: \`${results[0].model}\`. Put it first in AI_CHAIN in worker/wrangler.jsonc, then \`npm run deploy\` in worker/.` : '',
].join('\n')

const outDir = path.join(here, 'results')
fs.mkdirSync(outDir, { recursive: true })
const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
fs.writeFileSync(path.join(outDir, `${stamp}.json`), JSON.stringify(results, null, 2))
fs.writeFileSync(path.join(outDir, `${stamp}.md`), md)
console.log(`\n${md}\n\nSaved to ${path.relative(root, path.join(outDir, `${stamp}.md`))} (details per meal in the .json)`)
