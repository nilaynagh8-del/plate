# Plate

A private calorie and weight tracker for iPhone. It's a web app you add to your Home Screen, so it runs full screen like a regular app. Everything (profile, food log, weights, photos, settings) is stored on the phone in IndexedDB. There is no server and no account in the cloud.

## What it does

- **Onboarding**: name, sex, birthday, height, weight, activity level, then either *goal weight by a date* or *a daily calorie number*. Builds a plan using Mifflin–St Jeor, with safety caps (about 1% of body weight per week, and a calorie floor).
- **Home**: calories left (tap to switch to eaten), protein/carbs/fat rings, a week strip, a streak, calories burned and today's log.
- **Logging**
  - **Scan food**: live camera or photo library. Before analysis you choose Homemade, Restaurant (with its name) or Packaged. For restaurant and packaged food, the model looks up official nutrition online when it can.
  - **Label mode**: reads a nutrition facts label.
  - **Food database**: USDA FoodData Central (plain foods with real serving sizes) and Open Food Facts (branded products).
  - **Describe a meal** in words, or **create** an entry by hand.
  - **Saved foods**: bookmark anything and re-log it with one tap.
  - **Fix results**: tell it what's wrong ("it was a large, no cheese") and it re-estimates.
- **Exercise**: 12 activity types × intensity × duration (MET-based, uses your current weight), a description ("45 min upper body, then stairs"), or manual calories. You choose whether burned calories are added to your budget, and what percentage.
- **Weekly weigh-in** on a day you pick. The app prompts you when one is due and recalculates your daily target from the new weight.
- **Progress**: weight chart (1M to All, drag to scrub), 7-day calorie bars against your target, BMI, estimated maintenance, *measured* maintenance (learned from your intake and weight trend once there's enough data), and projected goal dates.
- **Settings**: personal details, goal and target, macros (recommended or a custom split), exercise add-back, weigh-in day, food recognition provider and model, Apple Health, food database key, theme (Auto, Light, Dark), accent color, units, week start, Home screen cards, passcode and Face ID, auto-lock, backup export and restore, erase.

## Food recognition (your own key)

Photo and description estimates use an AI model with **your** API key. The key is stored only on the phone. Pick one in Settings → Food recognition:

| Provider | Get a key | Notes |
|---|---|---|
| Claude | https://platform.claude.com/settings/keys | Default `claude-opus-5-5`. Can search the web for restaurant nutrition. |
| Gemini | https://aistudio.google.com/apikey | Free tier. Uses Google Search for restaurant nutrition. |
| OpenAI | https://platform.openai.com/api-keys | Photo and text only, no web lookup. |

After you connect, you can pick any model your key has access to, and set the detail level (Fast, Balanced or Thorough).

## Apple Health

Web apps can't read HealthKit, so Plate uses an iOS Shortcut as the bridge (Settings → Apple Health has the steps). The shortcut reads today's Active Energy, Steps and (optionally) your latest Weight, and copies one line to the clipboard:

```
plate active=512 steps=8421 weight=182.4lb
```

Open Plate and tap **Sync** on the Home screen. You can run the shortcut automatically from Shortcuts → Automation (for example every evening).

## Run it locally

```powershell
npm install
npm run dev
```

## Put it on your iPhone

The app needs HTTPS to install properly (offline support and the camera). The free option is GitHub Pages:

1. Create a GitHub repository (for example `plate`) and push this folder to its `main` branch.
2. In the repository, go to **Settings → Pages → Source** and choose **GitHub Actions**. The included workflow builds and deploys on every push.
3. On your iPhone, open `https://<your-username>.github.io/plate/` in **Safari**, tap **Share → Add to Home Screen**, then open Plate from the Home Screen icon.

Set the app up from the Home Screen icon, not in a Safari tab. iOS keeps a separate data store for Home Screen web apps, so anything you enter in Safari won't show up in the installed app.

Any static host works (Netlify, Cloudflare Pages, Vercel). Build with `BASE_PATH=/sub/path/` if it isn't served from the domain root.

## Backups

Your data never leaves the phone, so deleting the Home Screen app (or the site data) deletes your history. Use **Settings → Export backup** every so often to save a JSON file to Files. **Restore from backup** brings it back.

## Regenerating icons

```powershell
node assets/make-icons.mjs
```
