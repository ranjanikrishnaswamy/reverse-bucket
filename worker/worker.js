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
      if (path.endsWith("/spark")) return reply(await spark(body, env));
      if (path.endsWith("/thought")) return reply(await thoughtIdeas(body, env));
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
   Capturing (calendar: pick moments and rewrite titles as short moments, adding nothing), Reflecting (milestone suggestions: notice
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
- No em dashes or en dashes; use commas or periods.
- Never repeat these rules or echo them in what you write.`;

/* Does the text stop mid sentence? (no closing . ! ? at the end) */
const midSentence = t => !/[.!?]["')\u201d\u2019]*\s*$/.test(String(t || ""));
/* Last resort: cut back to the last complete sentence. */
const lastFullSentence = t => { const m = String(t).match(/^[\s\S]*[.!?]["')\u201d\u2019]*/); return m ? m[0].trim() : String(t).trim(); };

const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);
const noDashes = s => s.replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/ ,/g, ",");

/* Spark: shorten a spoken or long thought to 15 words or fewer, in their own words. */
async function spark(b, env) {
  const text = clip(b.text, 1500);
  if (!text) return { short: "" };
  const system = `${DIYA_VOICE}

Your job here is capturing. Someone spoke or typed a passing thought: an idea, something they'd like to try, or an interest to pursue. Spoken thoughts ramble, so find the one idea in it and write it as a short note to self.
- 15 words or fewer. Aim for 6 to 12.
- Keep their idea and any specific names. Drop filler (um, like, you know, I was thinking).
- Add nothing and don't interpret it.
Example. They said: I saw a app or when I took my phone and try to take a picture I saw these words suddenly appear in the picture like you know you go to a venue and there's like some hidden text I thought that was kind of cool
Note: Hidden words that appear when you photograph a venue. Kind of cool.
Answer with the save_note tool.`;
  const tool = { name: "save_note", description: "Save the short note.", input_schema: { type: "object", properties: { note: { type: "string", description: "The thought as a note to self, 15 words or fewer" } }, required: ["note"] } };
  const words = t => t.split(/\s+/).filter(Boolean).length;
  let input = `They said: ${text}`, last = "";
  for (let i = 0; i < 3; i++) {
    let out = await claude(env, STORY_MODEL, system, input, 200, tool), note = "";
    try { note = String(JSON.parse(out).note || ""); } catch (e) { note = String(out || ""); }
    note = noDashes(note).replace(/\s+/g, " ").trim().replace(/^["']|["']$/g, "");
    if (note && words(note) <= 15) return { short: note };
    if (note) { last = note; input = `They said: ${text}\n\nYour note was ${words(note)} words: ${note}\nCut it to 15 words or fewer.`; }
  }
  return { short: "", tried: last };
}

/* Spark: ideas for one thought. Understand what it is really about; suggest up to 3 things, or nothing. */
async function thoughtIdeas(b, env) {
  const thought = clip(b.thought, 200), said = clip(b.said, 800);
  if (!thought) return { ideas: [] };
  const events = (b.events || []).slice(0, 80).map(e => `${e.i}. ${clip(e.title, 120)}${e.when ? ` | ${clip(e.when, 60)}` : ""}${e.price ? ` | ${clip(e.price, 30)}` : ""}`);
  const system = `${DIYA_VOICE}

Your job here is suggesting. Someone saved a passing thought: an idea, a wish, a goal or something they found interesting. Work out what it is really about (its subject and what they might want from it), then suggest up to 3 things that would help them explore it.
- Think about the meaning, not the words. Example: "loved the old maps at a cafe" is about maps, history and places, so a map exhibit or making a map of your neighborhood fit; anything that only shares a word does not.
- Use an event from the list only if it is clearly about the same subject. Otherwise suggest something simple they could do themselves: a small first step, an activity, a kind of place to go, or a kind of event or class to look for.
- For a goal or a worry, suggest a practical first step, never a lecture.
- Gentle, never pushy. One good idea is better than three loose ones. If nothing genuinely fits, return no ideas: that is a good answer.
- "title": under 12 words, plain. "why": one short sentence linking it to their thought, in second person.
Answer with the suggest tool.`;
  const tool = { name: "suggest", description: "Suggest ideas for the thought.", input_schema: { type: "object", properties: { ideas: { type: "array", maxItems: 3, items: { type: "object", properties: {
    event: { type: "integer", description: "Number of a listed event, or -1 for your own idea" },
    title: { type: "string" }, why: { type: "string" } }, required: ["title", "why"] } } }, required: ["ideas"] } };
  const user = `Their thought: ${thought}${said ? `\nIn their words: ${said}` : ""}${b.city ? `\nThey live in or near: ${clip(b.city, 60)}` : ""}\n\nEvents near them this week:\n${events.length ? events.join("\n") : "(none)"}`;
  const out = await claude(env, STORY_MODEL, system, user, 600, tool);
  let ideas = [];
  try { ideas = (JSON.parse(out).ideas || []).slice(0, 3); } catch (e) { ideas = []; }
  const n = (b.events || []).length;
  return { ideas: ideas.map(x => ({ event: Number.isInteger(x.event) && x.event >= 0 && x.event < n ? x.event : null, title: noDashes(clip(x.title, 100)), why: noDashes(clip(x.why, 200)) })) };
}

/* "Your story so far": a short, warm portrait from what the person kept. */
async function story(b, env) {
  const name = clip(b.name, 40);
  const lines = [];
  for (const m of (b.milestones || []).slice(0, 40)) {
    const tags = [m.size ? `size: ${clip(m.size, 30)}` : "", (m.why || []).length ? `what made it matter: ${(m.why || []).slice(0, 6).map(x => clip(x, 40)).join(", ")}` : ""].filter(Boolean).join("; ");
    lines.push(`- ${clip(m.title, 120)}${m.note ? ` | their note: ${clip(m.note, 300)}` : ""}${tags ? ` | ${tags}` : ""}`);
  }
  if (lines.length < (b.style === "plain" ? 2 : 3)) return { story: "" }; // not enough to write a story yet; the app says so

  // Strengths style: one line naming two or three strengths. The My Life list below it is the proof.
  if (b.style !== "plain") {
    const sys = `${DIYA_VOICE}

Your job here: write one sentence, in the person's own voice, naming two or three strengths that their milestones below clearly show. Example of the form: I'm curious, loyal, and someone who sticks with things.
- Plain everyday words, the way a person would describe themselves to a friend. Never grand or poetic words like resilient or quiet strength.
- Each strength must be clearly shown by at least one of their milestones. Prefer their own reasons ("what made it matter") and notes when choosing.
- One sentence only, under 20 words, starting with "I'm". No explanation, no examples, nothing after it. Their list is shown right below it and speaks for itself.
- In this one job, naming strengths is allowed, as an exception to the rule about traits, because their own milestones show them.`;
    const current = clip(b.current, 200);
    const user1 = `What they kept:\n${lines.join("\n")}${current ? `\n\nThey wrote this line themselves: ${current}\nKeep their words and phrasing. Change it only if a milestone clearly shows a strength their line is missing; then add or swap at most one, in the same style. If nothing new stands out, return their line exactly as it is.` : ""}`;
    for (let i = 0; i < 2; i++) {
      let t = noDashes(await claude(env, STORY_MODEL, sys, user1, 120)).split(/\n/)[0].trim();
      const words = t.split(/\s+/).length;
      if (words >= 3 && words <= 30 && !midSentence(t)) return { story: t };
    }
    throw new Error("Couldn't find the words just now. Please try again.");
  }

  const shape = b.style === "plain" ? `Shape it like this:
1. Open with what their entries have in common, said plainly in a sentence or two, with one or two specific examples. Good: "I'm always looking for something new to check out, whether it's a Kiki Ball or an Ilaiyaraaja concert." Open with something about them, not with a child, partner or job.
2. Then the big events, with room to breathe and their real details (names, places). Big means marked "One of the big ones", or clearly a life event.
3. If it fits, a short last paragraph on what they've kept up for years. It can simply stop there.` : `Shape it like this (strengths first, then the milestones that show them):
In this style, and only here, you may name strengths, as an exception to the rule about traits, because each one is shown by their own milestones.
1. Open with two or three strengths that their milestones clearly show, in plain everyday words (curious, loyal, adventurous, determined), summed up in one or two sentences. A strength must be shown by at least one milestone, ideally more. Prefer the person's own reasons ("what made it matter") and notes when choosing them. Don't open with a role such as parent or job.
2. Then elaborate: for each strength, tell the milestones that show it, with their real details (names, places). Big events get more room.
3. It can simply stop after the last milestone. No closing summary.
Every strength you name must be backed by milestones you name in the same story. Never name a strength nothing in the list supports. Plain words only: never grand or poetic ones like quiet strength, resilience or a testament to.`;
  const system = `${DIYA_VOICE}\n\nYour job here: write "My story so far" in the person's own voice, as if they were telling a friend about their life. Use only what they kept in their list below. They are the only reader, so nothing needs proving.

${shape}

How to write it:
- First person, warm and conversational. 2 or 3 short paragraphs, 90 to 140 words.
- Every sentence adds something new. Say each fact once.
- Name things they marked big or wrote a note or reason for. Sum up the rest by what they share. Never name more than three things in a row.
- If several entries share the same reason (for example "Something new to me"), you can say that plainly: it's their own answer.
- Tell the story only. Never comment on how it's being told, what is or isn't worth mentioning, or how much to make of something.
- Use only what is listed. Never add feelings unless their note says so. No counts, quotation marks, emoji or title. Separate paragraphs with a blank line.`;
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

Your job here is capturing: pick the moments, and always rewrite each calendar title as a short moment, the way they'd say it looking back (the rules below). Keep the meaning and add nothing; never return the raw calendar title.
You help someone find the meaningful moments of their past year in their calendar, for a private reflection app.
Pick the events most likely to be personal moments worth remembering: trips and getaways, performances and shows they went to or gave, celebrations (birthdays, weddings, graduations, reunions), classes or workshops that were special, races and personal bests, volunteering, time with family and friends, firsts.
Starting something new and sticking with it is a real moment: for a repeating class, lesson or club, write it as starting it ("Started Spanish lessons", "Started South Indian film music singing classes"). If an earlier event plausibly inspired it (a concert before music lessons), you may mention that in the title only if it's short and clearly true. Work counts when it was a notable moment (a launch, a talk or presentation they gave, a promotion, an award, a funded grant, a team celebration). Skip routine work: meetings, 1:1s, reviews, standups, deadlines and work travel blocks. Also skip routine chores and kids' activities that repeat, errands, admin, appointments, medical visits, reminders and placeholders. Skip online webinars, video calls and professional workshops unless they were clearly special. When unsure, leave it out. Most calendars have between 5 and 25 real moments in a year.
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
- "title": name the change, not the errand or the activity around it, the way they'd write it on their own list, past tense or present perfect, under 70 characters. Usually first person without "I" ("Ran my first 10K"). When the moment is someone else's milestone that mattered in their life, name it as that person's: "Arya started college at UC Santa Cruz", not "Took Arya to UC Santa Cruz". No stats or counts ("went to 15 shows" is wrong); say plainly what happened.
- People: use names exactly as they appear. Never assume or state a relationship (son, niece, friend, partner) unless their own words say it.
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
