# Living List

A quiet place to remember what you've done and find a few good things to do next.

People keep **Milestones** (a reverse bucket list of things they're proud of), a running record of **Moments** by year, and **Maybes**: things they might like to do, plus a short daily list of things to try nearby. The app is built to be visited briefly, not scrolled.

## How it works

- **Everything personal stays on the device.** Milestones, Moments, Maybes, interests and likes and dislikes are saved in the browser's `localStorage`. Nothing personal is sent anywhere unless the person chooses an AI feature. People can export and import their data as a backup.
- **Daily picks come from one shared file per city.** `events/<city>.json` holds the week's events for a city. The app picks five for each person on their own device, based on their interests and what they added or passed on (with reasons). One pick is a gentle stretch.
- **No build step.** Plain HTML, CSS and JavaScript, so it can be hosted for free on GitHub Pages.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page |
| `styles.css` | Styles, with light and dark themes |
| `app.js` | The app: onboarding, Milestones, Moments, Maybes, picks, calendar import, story, export and import |
| `config.js` | The address of the AI helper |
| `worker/worker.js` | The AI helper, run on Cloudflare, which holds the API key |
| `events/*.json` | Each city's events for the coming week, refreshed every morning |

## Event file format

```json
{
  "city": "San Francisco, CA",
  "updated": "Fri, Dec 19",
  "events": [
    {
      "id": "2026-12-19-salsa",
      "title": "Beginner salsa night at a studio",
      "when": "Sat, Dec 20, 7 pm",
      "where": "Venue, neighborhood",
      "url": "https://example.com/event",
      "start": "2026-12-20T19:00:00-08:00",
      "kind": "dance",
      "tags": ["dance", "live music"],
      "cost": "free",
      "time": "evening",
      "social": "social",
      "area": "Mission",
      "venue": "Venue name"
    }
  ]
}
```

Tags should use the interest names shown in onboarding (for example `dance`, `singing`, `museums and art`) so picks match.

## Publish it

In the repository's **Settings → Pages**, set the source to **Deploy from a branch**, choose `main` and `/ (root)`, and save. The app will be at `https://<your-username>.github.io/reverse-bucket/`.

## Turn on the AI features

Two features use Claude: **Your story so far** on Milestones, and **calendar import** choosing the moments that mattered. They go through a small helper (`worker/worker.js`) so the API key never sits in the app. Without it, the app still works: the story is hidden and the calendar import uses simple rules.

1. **Claude API key:** at console.anthropic.com, add a few dollars of credit, set a monthly spending limit, and create an API key. Never paste the key into the app's code or into a chat.
2. **Cloudflare (free):** sign up at cloudflare.com, then go to Workers & Pages, Create, Create Worker, and Deploy. Click Edit code, replace everything with `worker/worker.js`, and Deploy.
3. **Add the key:** in the worker's Settings, Variables and Secrets, add a Secret named `ANTHROPIC_API_KEY` with your key as the value. Deploy again.
4. **Connect the app:** put the worker's address (like `https://diya-ai.yourname.workers.dev`) in `config.js` as `aiUrl`.

People choose before anything is sent: the story starts with a "Write my story so far" button, and the calendar import has a tick box for letting Claude choose. Nothing sent is stored.

## Next steps

1. Test with a few friends in San Francisco and Singapore, then add cities.
2. Your own words to list items: type or speak a few sentences and get separate Moments.
3. Patterns and suggestions: AI notices what you keep choosing and suggests what might be next, with the reason why.
