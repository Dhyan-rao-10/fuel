# Fuel: a personal calorie tracker for iPhone

A Home Screen web app for one person, built for Indian food. It supports:

- **Logging food** by barcode scan, meal photo, a typed or dictated description, search across about 8,000 Indian and generic foods, or quick add.
- **Restaurant dishes:** name the place ("California Burrito paneer rice bowl, regular") and it looks up the chain's listed nutrition on the web.
- **Adaptive targets** in the style of MacroFactor, for building muscle.
- **One-tap repeats:** what you usually eat at each meal comes first, with last time's amount.
- **Tracking** of your weight trend and weekly pace against your goal, micronutrients against ICMR-NIN targets, recipes, saved meals and favourites.

It works offline, and backs up to your own free Cloudflare account. There are no user accounts: each person deploys their own copy, and one secret token links the phone to it.

**How the AI is used:** the AI only identifies the food and the portion. The calories and macros come from the food database (INDB, USDA, or the restaurant's own listing), and every item can be checked and corrected before it's logged. The app remembers your corrections for next time.

```
app/       the iPhone app (React + Vite PWA). All data lives on the phone in IndexedDB.
worker/    Cloudflare Worker: serves the app, holds the AI keys, runs the AI fallback chain, backup (D1)
laptop/    optional: lets Fuel use Claude Code on your own laptop while it's on
scripts/   build-foods.mjs (food database), ai-bench/ (compare AI models on your meals)
```

Everything runs on free plans: Cloudflare Workers and D1, Google AI Studio, Groq, OpenRouter and Tavily.

The guide below is for deploying your own copy from Windows (macOS and Linux work the same, in any shell).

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
| Tavily API key | https://app.tavily.com | Recommended: looks up restaurant dishes on the web (free: 1,000 searches a month, no card) |

Free limits change without notice, so none are promised here. The app shows how many AI uses each provider has had today under **Settings → AI**. On free tiers, providers may use your photos and descriptions to improve their models.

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

Open `worker/wrangler.jsonc` and make two changes:

- Put the `database_id` that was just printed in the **first** `d1_databases` block, the one not under `env.local`.
- Set `account_id` to your own account ID, here and in `worker/wrangler.laptop.jsonc`. `npx wrangler whoami` shows it.

Then create the tables:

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

```powershell
npx wrangler secret put TAVILY_API_KEY
```

Build the app and deploy. It prints your address, `https://fuel.<your-subdomain>.workers.dev`.

```powershell
npm run deploy
```

To ship a change later, run `npm run deploy` again from `worker`. The app updates itself the next time you open it.

## 4. Install it on your iPhone

1. Open your `workers.dev` address in **Safari** (it must be Safari).
2. Tap **Share → Add to Home Screen**, then open Fuel from the Home Screen.
3. Fill in the short setup: weight, height, birth year, sex, activity and goal.
4. Go to **Settings → Server**, paste your APP_TOKEN, leave the address empty and tap **Save and test**. You should see the AI providers listed and "Backed up …".

### Check these on the phone

- [ ] Scan 5 packaged products, Indian brands included. Any product Open Food Facts doesn't know offers **Photograph the label** (or typing it) instead. That saves it under the barcode, so the next scan is instant.
- [ ] Log 3 meals by photo and 2 by typing in the box on Today (tap the mic on the keyboard to dictate).
- [ ] Turn on Airplane mode, log something, then turn it off. Settings should say "Backed up" again within a few seconds of the app being open.
- [ ] **Settings → Save a backup file**, then delete the app and add it again. The welcome screen offers **Restore from server** (with your token) or a backup file.

### The camera question when you scan

iPhones don't remember the camera permission for Home Screen web apps, so the live scanner asks again each time Fuel has been closed. To stop that, turn on **Settings → Scan with a photo**: the barcode button then opens the iPhone's own camera, which never asks. It takes one more tap per scan.

## 5. How the AI works, and choosing the best free model

1. A photo or description goes to your Worker.
2. The Worker tries the models in `AI_CHAIN` (in `worker/wrangler.jsonc`) in order. If one fails, the next is tried at once. If one is slow, the next is asked as well after a few seconds and the first good answer wins. One that is overloaded or too slow is put last for 15 minutes, and one that has hit its daily limit is put last until midnight UTC. If the phone's connection drops while waiting, the app asks again by itself.
3. The model names each food and its portion.
4. The app looks each food up in its database and uses the database's nutrition when it is close to the AI's guess. When nothing matches, for example paneer butter masala, it keeps the AI's estimate and marks it **AI**.
5. Every item appears on a review screen before anything is logged. Where the AI is unsure how much there was, **Less** and **More** fix it in one tap.
6. **Restaurant food.** Say or type the restaurant with the dish, for example "Cali B Mexican paneer rice bowl, regular". The AI keeps that dish whole and names the restaurant. The Worker then searches the web (Tavily) for the restaurant's listed nutrition, and the app uses those numbers, marked **Restaurant**, with a link to where they came from. It never makes numbers up: if nothing is listed, you get the AI's estimate. Each dish is saved in your foods, so the next time it's found instantly and offline. Each lookup is also kept on the server for 30 days, so it uses only one search. Without a `TAVILY_API_KEY` the review screen says the lookup is off and uses the AI's estimate. The AI's own guess can be far off: in testing it guessed 450 kcal for a bowl listed at 792.
7. The app remembers your corrections. Next time the AI names the same dish, it starts from the food you matched it to (marked "your pick last time"), and offers the grams you logged last time.

**Exact products.** Tap a logged item, then **Scan the pack** (or **Pick another**) to swap it for the product you actually had, with the same amount. The review screen has the same option for each item. The app then uses that product the next time the AI names the same thing.

**Ask AI.** On the Today screen, tap **Ask AI** (or type the question in the box) and ask something like "How can I get 350 more calories for breakfast?". The AI is given today's log, your targets and the foods you logged most in the last 30 days. Any idea can be checked and logged with one button.

**Is the AI working?** Open **Settings → AI** and tap **Test them all**. It sends one tiny request to every provider and shows which answer, how fast, and the latest error for those that don't. Each test uses one request of that provider's free quota.

### Use your own Claude plan while your laptop is on (optional)

`AI_CHAIN` starts with `laptop:opus`. While your laptop is on, photos, descriptions, labels and restaurant lookups are answered by Claude Code running there, on your own Claude plan. When the laptop is off or asleep, or the plan's limit is used up, the next provider answers instead.

A small helper on the laptop opens one outgoing connection to your Worker and waits. No port is opened on the laptop. Claude gets no tools and no access to your files, only the prompt and the photo.

You need Node.js 22 or newer and [Claude Code](https://code.claude.com), signed in with your plan. From the project folder, in PowerShell (no admin rights needed):

```powershell
powershell -ExecutionPolicy Bypass -File laptop\install.ps1 -Url https://fuel.<your-subdomain>.workers.dev
```

A scheduled task starts it within two minutes of signing in to Windows (and again if it stops), with no window. Run the same command again to update it, or with `-Remove` to remove it. Its log, which never includes what you ate, is in `%USERPROFILE%\.fuel-laptop\fuel-laptop.log`. On macOS or Linux, run `node laptop/fuel-laptop.mjs` with `FUEL_URL` and `FUEL_TOKEN` set.

- **Cost:** nothing extra. Each request counts towards your Claude plan's normal limits.
- **Model:** change `laptop:opus` to `laptop:sonnet` or `laptop:haiku` in `worker/wrangler.jsonc` for lighter use of your limits, or delete it to turn this off. Then deploy.
- **Only for you:** a Claude plan is for its owner's own use. Don't connect it to a copy of Fuel that other people use; give that copy API keys.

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

Run every check (type checks, then the app and Worker tests):

```powershell
npm run check
```

The Worker tests run the real migrations on Node's built-in SQLite, so they need Node 22.5 or newer.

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

## 8. Versions and rolling back

Every change is a git commit, and each version that went live has a tag (`git tag` lists them; `v1-baseline` is the first working version).

**The app broke after an update?** Roll the live site back first (takes seconds, no rebuild), then fix the code:

```powershell
cd worker; npx wrangler deployments list
```

```powershell
cd worker; npx wrangler rollback <version-id>
```

**Undo a change in the code:** `git revert <commit>` makes a new commit that undoes it; then deploy again. To look at an old version without losing anything: `git switch --detach v1-baseline`, and `git switch main` to come back.

**Your logged data** isn't touched by any of this: it lives on the phone and in D1. D1 also keeps history (7 days on the free plan, 30 on paid), so the database itself can be restored to an earlier minute:

```powershell
cd worker; npx wrangler d1 time-travel restore fuel --timestamp=2026-12-04T10:00:00+05:30
```

## 9. Automatic deploys (GitHub Actions)

Every push to GitHub runs the type checks, tests, lint and a build (`.github/workflows/ci.yml`). Pushes to `main` can also deploy to Cloudflare, once GitHub has a Cloudflare token. Until then that step is skipped, so nothing deploys without you.

To turn it on (about 3 minutes):

1. In the Cloudflare dashboard, go to **My Profile → API Tokens → Create Token** and use the **Edit Cloudflare Workers** template. Add one more permission: **Account → D1 → Edit**. Create it and copy the token.
2. Run this in the project folder, and paste the token when it asks:

```powershell
gh secret set CLOUDFLARE_API_TOKEN
```

From then on, `git push` to `main` tests, applies database migrations and deploys. A failed test stops the deploy.

## Data sources and credits

- Indian Nutrient Databank (INDB), Vijayakumar et al., 2024, Anuvaad / University of Edinburgh.
- USDA FoodData Central, SR Legacy (public domain).
- Open Food Facts product data, ODbL, looked up live by barcode.
- Micronutrient targets approximate ICMR-NIN 2020 RDAs.

Nutrition numbers are estimates and this is not medical advice. The food data stays under its sources' own terms. INDB is credited above, USDA data is public domain, and Open Food Facts data is ODbL.

## License

The code is under the MIT License (see [LICENSE](LICENSE)).
