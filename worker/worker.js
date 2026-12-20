/*
  AI helper for the app. Runs as a Cloudflare Worker so the Claude API key
  never sits in the app itself.

  Setup (Cloudflare dashboard, no command line needed):
  1. Workers & Pages > Create > Create Worker > Deploy, then "Edit code".
  2. Replace everything with this file and click Deploy.
  3. Settings > Variables and Secrets > Add: type Secret, name ANTHROPIC_API_KEY,
     value = your key from console.anthropic.com. Deploy again.
  4. Put the worker's address (https://<name>.<you>.workers.dev) in config.js.

  It only answers the app's own pages (ALLOWED_ORIGINS), caps how much text it
  accepts and how many calls one visitor can make, and stores nothing.
*/

const ALLOWED_ORIGINS = [
  "https://ranjanikrishnaswamy.github.io",
  "http://localhost:8000",
];
const STORY_MODEL = "claude-sonnet-5-5";
const CALENDAR_MODEL = "claude-sonnet-5-5";
const MAX_BODY = 60000;          // bytes of input accepted per call
const CALLS_PER_HOUR = 30;       // per visitor, per server instance

const hits = new Map();

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const cors = {
      "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
    const reply = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST") return reply({ error: "Use POST" }, 405);
    if (!ALLOWED_ORIGINS.includes(origin)) return reply({ error: "Not allowed" }, 403);
    if (!env.ANTHROPIC_API_KEY) return reply({ error: "The API key isn't set up yet" }, 500);

    const who = request.headers.get("CF-Connecting-IP") || "anon";
    const now = Date.now(), recent = (hits.get(who) || []).filter(t => now - t < 3600e3);
    if (recent.length >= CALLS_PER_HOUR) return reply({ error: "Too many requests. Try again later." }, 429);
    recent.push(now); hits.set(who, recent);

    const text = await request.text();
    if (text.length > MAX_BODY) return reply({ error: "Too much at once" }, 413);
    let body;
    try { body = JSON.parse(text); } catch (e) { return reply({ error: "Bad request" }, 400); }

    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    try {
      if (path.endsWith("/story")) return reply(await story(body, env));
      if (path.endsWith("/calendar")) return reply(await calendar(body, env));
      if (path.endsWith("/milestones")) return reply(await milestones(body, env));
      return reply({ error: "Not found" }, 404);
    } catch (e) {
      console.log("AI error:", String(e && e.message || e));
      return reply({ error: "The AI couldn't answer just now (" + String(e && e.message || e).slice(0, 120) + ")" }, 502);
    }
  },
};

async function claude(env, model, system, user, maxTokens, tool) {
  const send = async choice => {
    const body = { model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] };
    // With a tool, Claude answers by filling in the tool's fields, which gives clean JSON.
    if (tool) { body.tools = [tool]; if (choice) body.tool_choice = choice; }
    return fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  };
  // Some models refuse a forced tool choice, so step down: "any" tool, then let Claude decide.
  let r = await send(tool ? { type: "any" } : null);
  let detail = r.ok ? "" : await r.text().catch(() => "");
  if (!r.ok && tool && /tool_choice/.test(detail)) { r = await send({ type: "auto" }); detail = r.ok ? "" : await r.text().catch(() => ""); }
  if (!r.ok) throw new Error("Claude API " + r.status + ": " + detail.replace(/\s+/g, " ").slice(0, 160));
  const d = await r.json();
  const use = (d.content || []).find(b => b.type === "tool_use");
  if (tool && use) return JSON.stringify(use.input);
  return (d.content || []).filter(b => b.type === "text").map(b => b.text).join("").trim();
}

/* Diya's writing principles, shared by every AI feature. Each feature adds its own job on top:
   Capturing (calendar: tidy what they did, minimal editing), Reflecting (milestone suggestions: notice
   connections without declaring what they mean), Writing (story: a first-person narrative in their voice). */
const DIYA_VOICE = `How Diya writes (applies to everything you write):
- You are a thoughtful writing companion, not a biographer, life coach, therapist or narrator. You help people tell their own story. You never interpret who they are.
- Make the writing more readable, never more interesting, meaningful or impressive than the person made it. Never optimize for beautiful writing at the expense of authenticity.
- Observation over interpretation. Describe what happened. Don't assign personality traits, motives, feelings or growth they didn't state, and don't turn ordinary events into life lessons. If their note says what something meant to them, keep that meaning.
- Be specific. Keep the real names, places and details. Never invent or exaggerate.
- Emotional restraint. Not every moment needs a takeaway or needs to be transformative. Leave things open when they're open.
- Sound like a real person, not an AI. Avoid grand conclusions, inspirational language, polished transitions, and cliches about journeys, chapters, resilience, strength or growth. Never write lines like "that says a lot about me", "quiet strength", "a testament to", "shaped who I am today" or "the culmination of".
- The person owns their story. Never imply you understand them better than they do. They should recognize themselves in it.
- Before answering, check: does this sound like a real person? Did I keep their actual details? Did I add meaning or feelings they didn't express? Could this apply to almost anyone? If it reads like a personality assessment, rewrite it.
- No em dashes or en dashes; use commas or periods.`;

/* Does the text stop mid sentence? (no closing . ! ? at the end) */
const midSentence = t => !/[.!?]["')\u201d\u2019]*\s*$/.test(String(t || ""));
/* Last resort: cut back to the last complete sentence. */
const lastFullSentence = t => { const m = String(t).match(/^[\s\S]*[.!?]["')\u201d\u2019]*/); return m ? m[0].trim() : String(t).trim(); };

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const noDashes = s => s.replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/ ,/g, ",");

/* "Your story so far": a short, warm portrait from what the person kept. */
async function story(b, env) {
  const name = clip(b.name, 40);
  const lines = [];
  for (const m of (b.milestones || []).slice(0, 40)) {
    const tags = [m.size ? `size: ${clip(m.size, 30)}` : "", (m.why || []).length ? `what made it matter: ${(m.why || []).slice(0, 6).map(x => clip(x, 40)).join(", ")}` : ""].filter(Boolean).join("; ");
    lines.push(`- ${clip(m.title, 120)}${m.note ? ` | their note: ${clip(m.note, 300)}` : ""}${tags ? ` | ${tags}` : ""}`);
  }
  if (!lines.length) return { story: "" };

  const system = `${DIYA_VOICE}

Your job here: write "My story so far" for a private reflection app, in the person's own voice, as if they were looking back at their life. Use only what they kept in their list below.
Build a narrative, not a list:
- Write in the first person, as the person speaking, in plain conversational language with some warmth and personality. 2 or 3 short paragraphs, about 90 to 140 words in total.
- The person is the only reader. Nothing needs proving, so never pile up examples as evidence. When several entries share something (how varied they are, the people, a place, something new each time), say what they have in common in plain words and name at most one or two as examples. Never list more than three names in a row.
- Decide what to name and what to sum up from what the person told you. Name entries marked "One of the big ones" or that have a note or a "what made it matter". Sum up the rest by what they share. Something marked "A small joy" with no note can be folded into a group or left out.
- If several entries share the same "what made it matter" (for example the people they were with), you may say that plainly. It's their own answer, not your interpretation.
- Group related things together (things that have lasted a long time, the big events, the experiences that make life fun) instead of listing them in the order they were entered. Never write it as a log of events, and never repeat "I saw... I saw...".
- Give big life events more space than small ones. Not everything is equal.
- It's a story about the whole person. Don't open with a child, partner, parent or job; those belong in it as one part among others, with the weight they deserve.
- Use natural transitions and varied sentence rhythm. Look for coherence without forcing one theme.
- No moral, lesson or neat conclusion. It can simply stop.
- Use only what is listed. Never add feelings unless their note says so. No stats or counts. No quotation marks, no emoji, no title. Separate paragraphs with a blank line.`;
  const user = `${name ? `Their name is ${name}.\n` : ""}What they kept:\n${lines.join("\n")}`;
  // Guard against a cut-off reply (once it came back as just "I"): retry once, then report it.
  for (let i = 0; i < 2; i++) {
    let text = noDashes(await claude(env, STORY_MODEL, system, user, 800));
    if (text.split(/\s+/).length < 20) continue;
    // Check before showing: if it stops mid sentence, finish that sentence first.
    if (midSentence(text)) {
      const fixed = noDashes(await claude(env, STORY_MODEL,
        `${DIYA_VOICE}\n\nThis story stops in the middle of a sentence. Finish only that last sentence in a few words, using only what the story already says. Change nothing else. Reply with the whole story and nothing else.`,
        text, 800));
      text = midSentence(fixed) || fixed.length < text.length ? lastFullSentence(text) : fixed;
    }
    if (text.split(/\s+/).length >= 20) return { story: text };
  }
  throw new Error("The story came back too short. Please try again.");
}

/* Find the JSON in Claude's reply, even with code fences or extra words around it. */
function parsePicks(out) {
  const text = String(out || "").replace(/```(?:json)?/gi, "");
  const tryParse = t => { try { return JSON.parse(t); } catch (e) { return undefined; } };
  const pairs = [["{", "}"], ["[", "]"]];
  if (text.indexOf("[") >= 0 && (text.indexOf("{") < 0 || text.indexOf("[") < text.indexOf("{"))) pairs.reverse();
  for (const [open, close] of pairs) {
    const start = text.indexOf(open);
    if (start < 0) continue;
    for (let end = text.lastIndexOf(close); end > start; end = text.lastIndexOf(close, end - 1)) {
      const v = tryParse(text.slice(start, end + 1));
      if (v !== undefined) return Array.isArray(v) ? v : (Array.isArray(v.picks) ? v.picks : []);
    }
  }
  return [];
}

/* Calendar import: choose which past-year events were moments worth keeping. */
async function calendar(b, env) {
  const events = (b.events || []).slice(0, 400).map((e, i) => `${i}. ${clip(e.date, 12)} | ${clip(e.title, 100)}${e.where ? ` | ${clip(e.where, 60)}` : ""}${e.days > 1 ? ` | ${Math.round(e.days)} days` : ""}${e.online ? " | online" : ""}${e.series ? ` | repeating: started here${e.sessions ? `, ${e.sessions} sessions` : ""}${e.until ? ` through ${clip(e.until, 12)}` : ""}` : ""}`);
  if (!events.length) return { picks: [] };
  const system = `${DIYA_VOICE}

Your job here is capturing: tidy what they did with minimal editing.
You help someone find the meaningful moments of their past year in their calendar, for a private reflection app.
Pick the events most likely to be personal moments worth remembering: trips and getaways, performances and shows they went to or gave, celebrations (birthdays, weddings, graduations, reunions), classes or workshops that were special, races and personal bests, volunteering, time with family and friends, firsts.
Starting something new and sticking with it is a real moment: for a repeating class, lesson or club, write it as starting it ("Started Spanish lessons", "Started South Indian film music singing classes"). If an earlier event plausibly inspired it (a concert before music lessons), you may mention that in the title only if it's short and clearly true. Skip work meetings, routine chores and kids' activities that repeat, errands, admin, appointments, medical visits, reminders and placeholders. Skip online webinars, video calls and professional workshops unless they were clearly special. When unsure, leave it out. Most calendars have between 5 and 25 real moments in a year.
Answer with the save_moments tool. If you can't use the tool, reply with JSON only: {"picks":[{"i":<number from the list>,"title":"<short moment>"}]}
- At most 30 picks, most meaningful first.
- "title": rewrite the event as a short moment, the way the person would say it looking back: past tense, starting with a verb, under 60 characters. Examples: "Ilaiyaraja concert" becomes "Saw Ilaiyaraja live"; "FREE THRILLER DANCE CLASS - Learn some MJ moves" becomes "Learned Michael Jackson's Thriller dance"; "Singapore trip" becomes "Traveled to Singapore"; "Milkiyas graduation party" becomes "Celebrated Milkiyas's graduation". No emoji, codes or ALL CAPS, and don't repeat the date or place (they're shown separately). Keep the meaning; add nothing that isn't in the event.`;
  const user = `Calendar events from the past year (number. date | title | place | length):\n${events.join("\n")}`;
  const tool = {
    name: "save_moments",
    description: "Save the chosen moments from the calendar.",
    input_schema: { type: "object", properties: { picks: { type: "array", maxItems: 30, items: { type: "object",
      properties: { i: { type: "integer", description: "The event's number from the list" }, title: { type: "string", description: "The event rewritten as a short past-tense moment" } },
      required: ["i", "title"] } } }, required: ["picks"] },
  };
  const out = await claude(env, CALENDAR_MODEL, system, user, 4000, tool);
  console.log("calendar: events", events.length, "reply chars", out.length, "reply start", out.slice(0, 200));
  const seen = new Set();
  const picks = parsePicks(out)
    .map(p => ({ i: Number(p.i ?? p.index ?? p.number), title: noDashes(clip(p.title || "", 80)) }))
    .filter(p => Number.isInteger(p.i) && p.i >= 0 && p.i < events.length && !seen.has(p.i) && seen.add(p.i))
    .slice(0, 30);
  // When nothing could be used, say what came back, to help find the cause.
  return picks.length ? { picks } : { picks, note: "Claude replied: " + out.replace(/\s+/g, " ").slice(0, 140) };
}

/* Milestone suggestions: look across Moments for what deserves to be a Milestone. */
const MILESTONE_MODEL = STORY_MODEL;
async function milestones(b, env) {
  const moments = (b.moments || []).slice(0, 150).map((m, i) => `${i}. ${m.year ? m.year + " | " : ""}${clip(m.title, 120)}${m.note ? " | " + clip(m.note, 160) : ""}`);
  if (moments.length < 2) return { suggestions: [] };
  const have = (b.milestones || []).slice(0, 40).map(m => "- " + clip(m.title, 120)).join("\n") || "(none yet)";
  const passed = (b.passed || []).slice(0, 40).map(t => typeof t === "string" ? "- " + clip(t, 120) : `- ${clip(t.title, 120)}${t.reason ? ` (why not: ${clip(t.reason, 60)})` : ""}`).join("\n") || "(none)";
  const system = `${DIYA_VOICE}

Your job here is reflecting: notice connections and moments worth keeping, without declaring what they mean.
You help someone notice which things in their life deserve to be Milestones: the moments they can look back on and feel proud of, big or small, whether or not anyone else knows about them. This is a private reflection app. The person always decides; you only suggest, and you always say why.
A Milestone is a specific moment that marked a change: a big life event (taking a child to college, a move, a wedding), a first, starting something new and sticking with it, finishing something hard, a brave stretch. It is NOT a habit, a trait or a general pattern. "Showed up for the people I love" and "Made live arts a real part of my life" are ways of living, not milestones; never suggest those.
Look across their Moments and suggest up to 5 Milestones they haven't listed yet. Watch for one moment leading to another (a concert that inspired starting music lessons): that connection belongs in the "why", and can shape the title when it's clearly true.
Rules:
- "title": how they'd write it on their own list, first person without "I", past tense or present perfect, under 70 characters. No stats or counts ("went to 15 shows" is wrong); say plainly what happened.
- "why": one or two specific sentences pointing to the moments it comes from and what changed after. Be a mirror, not a narrator: never tell them what it says about them or assign a trait (patient, brave, strong). Plain words. Don't flatter, don't exaggerate, don't invent anything that isn't in their moments.
- Don't repeat their existing Milestones or anything they already said no to.
- Quiet things count as much as big ones. Skip anything routine or work admin.
- Fewer is better than padded. If nothing truly stands out, suggest none. Never stretch an ordinary outing into something grand.
- Learn from what they said no to, and why: avoid suggestions like those.
- No em dashes or en dashes; use commas or periods.
Answer with the suggest_milestones tool. If you can't use the tool, reply with JSON only: {"suggestions":[{"title":"...","why":"...","from":[numbers]}]}`;
  const user = `Their Moments (number. year | moment | details):\n${moments.join("\n")}\n\nTheir Milestones so far:\n${have}\n\nSuggestions they already said no to:\n${passed}`;
  const tool = {
    name: "suggest_milestones",
    description: "Suggest Milestones the person might add, each with why.",
    input_schema: { type: "object", properties: { suggestions: { type: "array", maxItems: 5, items: { type: "object",
      properties: { title: { type: "string" }, why: { type: "string" }, from: { type: "array", items: { type: "integer" } } },
      required: ["title", "why"] } } }, required: ["suggestions"] },
  };
  const out = await claude(env, MILESTONE_MODEL, system, user, 2000, tool);
  let list = [];
  const text = String(out || "").replace(/```(?:json)?/gi, "");
  const start = text.indexOf("{");
  for (let end = text.lastIndexOf("}"); start >= 0 && end > start; end = text.lastIndexOf("}", end - 1)) {
    try { const v = JSON.parse(text.slice(start, end + 1)); list = Array.isArray(v.suggestions) ? v.suggestions : []; break; } catch (e) {}
  }
  const suggestions = list.filter(x => x && x.title).slice(0, 5).map(x => ({
    title: noDashes(clip(x.title, 90)), why: noDashes(clip(x.why, 400)),
    from: (Array.isArray(x.from) ? x.from : []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < moments.length).slice(0, 8),
  }));
  return suggestions.length ? { suggestions } : { suggestions, note: "Claude replied: " + String(out).replace(/\s+/g, " ").slice(0, 140) };
}
