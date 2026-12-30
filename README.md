# Diya

*Your life, in a different light.*

Diya is a private reflection app. It helps people notice how full their life already is, and find a few real things to do without scrolling social media. It is not a social network and it is built to be visited briefly. A quiet or empty season is fine: the app never pushes people to do more.

Live app: https://ranjanikrishnaswamy.github.io/reverse-bucket/

## The three tabs

- **My Life:** a list of the moments that changed things and what you've nurtured over the years, like a reverse bucket list. Claude writes a one-line headline from it (for example "I'm patient, loyal, and someone who keeps showing up for the long haul"), which the person can edit. Claude can also suggest moments from My Days that might belong here; the person decides.
- **My Days:** a record of what you do, by year. Add moments by hand or import a calendar file (.ics). Claude picks the moments worth keeping and rewrites calendar titles as short moments ("Ilaiyaraja concert" becomes "Saw Ilaiyaraja live"); the person edits and chooses what to add.
- **Spark:** a place to catch thoughts, typed or spoken (long spoken thoughts are shortened to 15 words by Claude). Claude can suggest a few ideas for each thought, or none if nothing fits. Below that, a short daily mix of local events and everyday ideas.

## How it works

- **Personal data stays on the device.** Everything is saved in the browser's `localStorage`, with export and import as a backup. Only the AI features send anything out, only when used, and the AI helper does not keep it.
- **AI goes through a small helper.** `worker/worker.js` runs on Cloudflare and holds the Claude API key, so the key never sits in the app. It only accepts calls from the app's address and limits calls per hour. Without it, the app still works with simple rules.
- **Events come from one shared file per city.** A daily scheduled task searches for events and saves them to `events/<city>.json` (San Francisco and Singapore today). Each person's picks are chosen on their own device.
- **No build step.** Plain HTML, CSS and JavaScript, hosted on GitHub Pages.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The app |
| `config.js` | The address of the AI helper |
| `worker/worker.js` | The AI helper on Cloudflare; holds the writing principles and every prompt |
| `events/*.json` | Each city's events, refreshed every morning |
| `ideas.json` | Everyday ideas mixed into the daily picks |
| `evals/calendar/` | A first test case for calendar import: a sample calendar and its expected results |

## Writing principles for the AI

All AI writing follows one set of principles (`DIYA_VOICE` in `worker/worker.js`): be a mirror, not a narrator. Describe what happened, keep the person's real details, add no feelings or traits they didn't state, and never make a life sound more impressive than the person made it.

## Run your own copy

1. In **Settings, Pages**, deploy from the `main` branch, root folder.
2. Create a Claude API key at console.anthropic.com with a monthly spending limit. Never put the key in the code or a chat.
3. Deploy `worker/` to Cloudflare Workers, add the key as a secret named `ANTHROPIC_API_KEY`, and set the allowed origin to your Pages address.
4. Put the worker's address in `config.js`.
