# Fuel: a personal calorie tracker for iPhone

A Home Screen web app for one person. It supports:

- **Logging food** by barcode scan, meal photo, a typed or dictated description, search across about 8,000 Indian and generic foods, or quick add.
- **Adaptive targets** in the style of MacroFactor, for building muscle.
- **Tracking** of your weight trend, micronutrients against ICMR-NIN targets, recipes, saved meals and favourites.

It works offline, and backs up to your own free Cloudflare account.

```
app/       the iPhone app (React + Vite PWA). All data lives on the phone in IndexedDB.
worker/    Cloudflare Worker: serves the app, holds the AI keys, runs the AI fallback chain, backup (D1)
scripts/   build-foods.mjs (food database), ai-bench/ (compare AI models on your meals)
```

Everything runs on free plans: Cloudflare Workers and D1, Google AI Studio, Groq and OpenRouter.

---

## 1. Set up your PC (once)

1. Install **Node.js LTS** from https://nodejs.org and **Git** from https://git-scm.com.
2. Open PowerShell in this folder and install the dependencies:

```powershell
npm install
```

```powershell
npm install --prefix app
```

```powershell
npm install --prefix worker
```

## 2. Create your accounts and keys (you do this, about 15 minutes)

| What | Where | Needed? |
|---|---|---|
| Cloudflare account | https://dash.cloudflare.com/sign-up | Yes: hosting, backup, a fallback AI model |
| Gemini API key | https://aistudio.google.com/apikey | Yes: the main photo model |
| Groq API key | https://console.groq.com/keys | Yes: a fast backup with a large free allowance |
| OpenRouter key | https://openrouter.ai/settings/keys | Optional: one more fallback |

Free limits change without notice, so none are promised here. The app shows how many AI uses each provider has had today under **Settings → Server, AI and backup**. On free tiers your photos may be used to improve the models, which you said is fine.

## 3. Deploy (once, then a single command for each update)

Run these in PowerShell from the `worker` folder:

```powershell
cd worker
```

Log in to Cloudflare. A browser window opens.

```powershell
npx wrangler login
```

Create the backup database:

```powershell
npx wrangler d1 create fuel
```

Copy the `database_id` it prints into `worker/wrangler.jsonc`, replacing `00000000-0000-0000-0000-000000000000` in the **first** `d1_databases` block (the one not under `env.local`). Then create the tables:

```powershell
npm run db:migrate
```

Make your app token, a long random password that only your phone knows. Copy what this prints:

```powershell
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
```

Store the token and your keys as Worker secrets. Each command asks you to paste the value:

```powershell
npx wrangler secret put APP_TOKEN
```

```powershell
npx wrangler secret put GEMINI_API_KEY
```

```powershell
npx wrangler secret put GROQ_API_KEY
```

```powershell
npx wrangler secret put OPENROUTER_API_KEY
```

Build the app and deploy. It prints your address, `https://fuel.<your-subdomain>.workers.dev`.

```powershell
npm run deploy
```

To ship a change later, run `npm run deploy` again from `worker`. The app updates itself the next time you open it.

## 4. Install it on your iPhone

1. Open your `workers.dev` address in **Safari** (it must be Safari).
2. Tap **Share → Add to Home Screen**, then open Fuel from the Home Screen.
3. Fill in the short setup: weight, height, birth year, sex, activity and goal rate.
4. Go to **Settings → Server, AI and backup**, paste your APP_TOKEN, leave the server address empty and tap **Save and test**. You should see the AI providers listed and "Backed up …".

### Check these on the phone

- [ ] Scan 5 packaged products, Indian brands included. Any product Open Food Facts doesn't know offers **Read the label with AI** (or typing the values) instead. That saves it under the barcode, so the next scan is instant.
- [ ] Log 3 meals by photo and 2 by **Describe** (tap the mic on the keyboard to dictate).
- [ ] Turn on Airplane mode, log something, then turn it off. Settings should say "Backed up" again within a few seconds of the app being open.
- [ ] **Settings → Export backup file**, then delete the app and add it again. The welcome screen offers **Restore from server** (with your token) or a backup file.

## 5. How the AI works, and choosing the best free model

1. A photo or description goes to your Worker.
2. The Worker tries the models in `AI_CHAIN` (in `worker/wrangler.jsonc`) in order. If one has hit its daily limit, the Worker skips it until midnight UTC and tries the next.
3. The model names each food and its portion.
4. The app looks each food up in its database and uses the database's nutrition when it is close to the AI's guess. When nothing matches, for example paneer butter masala, it keeps the AI's estimate and marks it **AI**.
5. Every item appears on a review screen before anything is logged.

To find which model is most accurate **on your food**, run the benchmark:

1. Before taking the photos, set **iPhone Settings → Camera → Formats → Most Compatible** so they are saved as JPEG. HEIC can't be read here.
2. Photograph about 20 real meals and note what was on each plate. Weigh a few things (rotis, rice, dal) if you can.
3. Copy the photos into `scripts/ai-bench/`. Copy `meals.example.json` to `meals.json` there and describe each meal: `items` are the foods on the plate, and `kcal` (plus `protein` if known) is your best total. A meal can also be `text` only, to test **Describe**.
4. Copy `worker/.dev.vars.example` to `worker/.dev.vars` and fill in your keys.
5. From the project folder, check the file without using any AI:

```powershell
npm run ai-bench -- --dry
```

Then run the benchmark:

```powershell
npm run ai-bench
```

It runs every model in `AI_CHAIN` (or `--models a:b,c:d`) on every meal, with the same prompts and code the Worker uses. It prints a table of items found, calorie error, over- or under-estimation, protein error and speed, and saves it in `scripts/ai-bench/results/`. Put the winner first in `AI_CHAIN` and redeploy. Rerun it whenever free tiers change.

The benchmark uses one request per photo per model, from the same daily allowance as the app. Use `--limit 5` to try a few meals first.

## 6. How the targets adapt

- **Starting point:** your burn is first estimated with the Mifflin-St Jeor formula times your activity level.
- **Trend weight:** this smooths out daily water swings, so weigh in most mornings.
- **Weekly check-in:** once there are at least 10 days of weigh-ins and 7 fully logged days, the app compares what you ate with how your trend weight moved and updates your burn estimate. Each change is at most ±150 kcal a week, and how far it moves depends on how much data there is. This already includes your gym sessions (Hevy) and daily walking, so there's nothing to sync.
- **Skipping a day:** tap **Mark incomplete** on a day you didn't log fully, so it doesn't skew the estimate.
- **Targets:** calories are your burn plus the surplus for your chosen gain rate. Protein is set per kg (default 2.0 g/kg), fat is your chosen share of calories (never under 0.6 g/kg), and carbs make up the rest. **Settings → Set targets myself** overrides all of this.

## 7. Working on the code

To run everything locally:

```powershell
cd worker; npm run db:migrate:local; npm run dev
```

That serves the app at http://127.0.0.1:8787 using `worker/.dev.vars`. In another window, for instant reloads while editing, start the Vite dev server (http://localhost:5173), which forwards `/api` to the Worker:

```powershell
cd app; npm run dev
```

Run the tests:

```powershell
cd app; npx vitest run
```

The iPhone camera only works over HTTPS. To test barcode scanning on the phone, deploy: it takes about 30 seconds and is free.

**The food database** (`app/public/data/foods.json`) is already built. To rebuild it, for example after adding everyday names in the `ALIASES` list of `scripts/build-foods.mjs`:

1. Download the Indian Nutrient Databank `INDB.xlsx` from https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-
2. Download the USDA **SR Legacy** CSV zip from https://fdc.nal.usda.gov/download-datasets and unzip it.
3. Run:

```powershell
npm run build:foods -- data-src/INDB.xlsx data-src/FoodData_Central_sr_legacy_food_csv_2018-04
```

When building the food database, some INDB rows are dropped on purpose:

- Rows whose macros don't add up to their calories are removed (about 156). This includes deep-fried dishes where all the frying oil was counted as eaten.
- INDB's vitamin D2 values for cereals and pulses are ignored. Rotis are not a vitamin D source.

**Troubleshooting**

- *`wrangler dev` fails with `SQLITE_CANTOPEN`.* The folder path is too long for Windows. Move the project somewhere shorter, such as `C:\code\fuel`, or add `--persist-to C:\fuel-dev` to the `dev` and `db:migrate:local` scripts.
- *npm warns about install scripts for workerd or esbuild.* Run `npm rebuild` inside `worker`.
- *"Backup failed: 401".* The token in the app doesn't match `APP_TOKEN`. Paste it again in Settings.
- *Every AI provider failed.* Check **Settings → Server, AI and backup**. "no key" means that secret wasn't set, and "limit hit today" resets at 05:30 IST.

## Data sources and credits

- Indian Nutrient Databank (INDB), Vijayakumar et al., 2024, Anuvaad / University of Edinburgh.
- USDA FoodData Central, SR Legacy (public domain).
- Open Food Facts product data, ODbL, looked up live by barcode.
- Micronutrient targets approximate ICMR-NIN 2020 RDAs. This is not medical advice.
