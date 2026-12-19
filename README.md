# Living List

A quiet place to remember what you've done and find a few good things to do next.

People keep a **Living list** (a reverse bucket list of things they're proud of), a running record of **Moments** by year, and a **Now** tab with this week's plans and a short daily list of things to try nearby. The app is built to be visited briefly, not scrolled.

## How it works

- **Everything personal stays on the device.** The Living list, Moments, interests and likes and dislikes are saved in the browser's `localStorage`. Nothing personal is sent anywhere. People can export and import their data as a backup.
- **Daily picks come from one shared file per city.** `events/<city>.json` holds the week's events for a city. The app picks five for each person on their own device, based on their interests and what they added or passed on (with reasons). One pick is a gentle stretch.
- **No build step.** Plain HTML, CSS and JavaScript, so it can be hosted for free on GitHub Pages.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page |
| `styles.css` | Styles, with light and dark themes |
| `app.js` | The app: onboarding, Living list, Moments, Now, picks, export and import |
| `events/san-francisco.json` | Sample events for San Francisco until the daily event job runs |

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

## Next steps

1. A daily GitHub Actions job that gathers and verifies real events for San Francisco and writes `events/san-francisco.json`.
2. "Your story so far": a short portrait written by the Claude API through a small serverless function, so the API key never sits in the app.
3. Test with a few friends in San Francisco, then add cities.
