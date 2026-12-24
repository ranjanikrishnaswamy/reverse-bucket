/*
  Living List: a calm, private record of what you've done, plus a few good
  things to try next. Everything personal stays in this browser's
  localStorage. Daily event picks come from a shared file per city
  (events/<city>.json) and are chosen on the device.
*/
{
const INTERESTS = ["Dance","Singing","Live music","Theater","Museums and art","Comedy","Film","Writing","Books and reading","Cooking","Food and dining","Fitness","Yoga","Hiking and outdoors","Running","Volunteering","Learning a language","Photography","Crafts and making","Gardening","Tech and startups","Career growth","Meditation","Travel"];
const IDEAS = ["Learned to swim","Ran a race","Traveled somewhere on my own","Learned a new language","Performed on stage","Raised a child","Kept a friendship for decades","Changed careers","Moved to a new city","Lived in another country","Started my own business","Went back to school","Volunteered","Cared for someone who needed me","Taught someone a skill","Made something with my hands","Finished something really hard","Got through a hard time","Started over","Learned to drive","Climbed a mountain","Learned an instrument I love","Planted a garden","Hosted a big family meal","Stood up for something I believe in","Helped a friend through something big"];
const REASONS = ["Not my thing","Too far","Bad timing","Too expensive","Already done it","Not this week"];
const STEPS = ["welcome","interests","proud"];
// Cities with a daily events file (events/<id>.json). Anyone living within `km` of the
// center gets that city's picks. Add a line here when a city is added.
const CITIES = [{ id:"san-francisco", label:"San Francisco, California, USA", name:"the San Francisco Bay Area", lat:37.7749, lon:-122.4194, km:50 },
  { id:"singapore", label:"Singapore", name:"Singapore", lat:1.3521, lon:103.8198, km:40 }];
const GEO_URL = "https://geocoding-api.open-meteo.com/v1/search";
const cityLabel = id => (CITIES.find(c => c.id === id) || {}).label || "";
const TABS = [["list","My Life"],["moments","My Days"],["now","Spark"]];
const KEY = "living-list-v1";
const THIS_YEAR = new Date().getFullYear();
const FLAME = `<svg class="flame" width="52" height="52" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26" fill="#E9B949" opacity="0.18"/><circle cx="32" cy="32" r="17" fill="#E9B949" opacity="0.32"/><path d="M32 16 C39 25 42 31 42 37 A10 10 0 0 1 22 37 C22 31 25 25 32 16 Z" fill="#E9B949"/><path d="M32 28 C35 32 36 35 36 38 A4 4 0 0 1 28 38 C28 35 29 32 32 28 Z" fill="#FFF1C2"/></svg>`;
const TAB_ICONS = {
  list:'<path d="M12 3c3 4 5 6.5 5 9.5a5 5 0 0 1-10 0C7 9.5 9 7 12 3z"/><path d="M5 20h14"/>',
  moments:'<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  now:'<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
};

let S = load();
const AI_URL = String((window.APP_CONFIG || {}).aiUrl || "").replace(/\/+$/, "");
let storyRun = { loading:false, error:"" }, storyEdit = false;
async function aiPost(path, body){
  const r = await fetch(AI_URL + path, { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "The AI couldn't answer just now");
  return d;
}
let discover = ""; // an interest found through a wild card, offered for adding
let cal = null; // calendar import in progress: { items:[...], picked:Set } or { error }
const PROMPTS = ["A trip I took","A show or concert I saw","Something I learned","A personal best","Time with people I love","Something I made","A place I explored","Something I helped with"];
let confirmReset = false, editLoc = false, editInterests = false, showAllIdeas = false, passing = null, importMsg = "";
const editing = new Set();
let city = { slug: "", data: null, error: "" };
let ideas = null; // everyday ideas (ideas.json), mixed into picks
const IDEA_REST_DAYS = 28; // an idea isn't shown again for this many days
async function loadIdeas(){
  if (ideas) return;
  try { const r = await fetch("ideas.json", { cache:"no-cache" }); const d = await r.json(); ideas = (d.ideas || []).map(i => Object.assign({ isIdea:true }, i)); }
  catch(e) { ideas = []; }
  if (S.step === "app" && S.tab === "now") render();
}

/* ---------- State ---------- */
function fresh(){ return { step:"welcome", name:"", loc:"", cityId:"", interests:[], exp:[], words:"", tab:"list", todos:[], picks:{date:"",ids:[]}, answered:{}, signals:{liked:[],passed:[]}, example:false }; }
function load(){
  try { const t = localStorage.getItem(KEY); if (t) return normalize(JSON.parse(t)); } catch(e) {}
  return fresh();
}
function normalize(o){
  const s = Object.assign(fresh(), o || {});
  if (s.step !== "app" && !STEPS.includes(s.step)) s.step = "welcome";
  if (!TABS.some(t => t[0] === s.tab)) s.tab = "list";
  s.exp = Array.isArray(s.exp) ? s.exp.filter(e => e && e.id && e.title) : [];
  s.todos = Array.isArray(s.todos) ? s.todos : [];
  s.interests = Array.isArray(s.interests) ? s.interests : [];
  s.signals = { liked: (s.signals && s.signals.liked) || [], passed: (s.signals && s.signals.passed) || [] };
  s.answered = s.answered || {};
  if (s.cityId === undefined || s.cityId === null || s.cityId === ""){ const g = citySlug(s.loc); s.cityId = CITIES.some(c => c.id === g) ? g : (s.loc ? "other" : ""); }
  if (cityLabel(s.cityId) && !s.geo){ const c = CITIES.find(x => x.id === s.cityId); s.geo = { lat:c.lat, lon:c.lon }; }
  s.picks = s.picks && Array.isArray(s.picks.ids) ? s.picks : { date:"", ids:[] };
  return s;
}
function save(){ try { localStorage.setItem(KEY, JSON.stringify(S)); } catch(e) {} }

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid = () => "e" + Date.now().toString(36) + Math.random().toString(36).slice(2,6);
const val = id => (document.getElementById(id) || {}).value || "";
function toast(msg){ const t = document.getElementById("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600); }
function todayKey(){ const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0"); }
function hash(s){ let h = 7; for (const c of String(s)) h = (h*31 + c.charCodeAt(0)) >>> 0; return h; }

const moments = () => S.exp.filter(e => e.listStatus !== "removed");
const onList = () => S.exp.filter(e => e.listStatus === "confirmed");
const findExp = id => S.exp.find(e => e.id === id);
function addMoment(title, opts = {}){
  title = String(title).trim(); if (!title) return null;
  const dup = moments().find(e => e.title.toLowerCase() === title.toLowerCase());
  if (dup){ if (opts.list) dup.listStatus = "confirmed"; return dup; }
  const e = { id:uid(), title, note:opts.note || "", listStatus:opts.list ? "confirmed" : "none", year:opts.year === undefined ? THIS_YEAR : opts.year };
  S.exp.push(e); return e;
}
function splitWords(text){
  return text.split(/[\n.;]+|,\s*and\s+|\s+and\s+(?=[a-z]+ed\b)/i).map(s => s.trim().replace(/^(i|and)\s+/i, "")).filter(s => s.length > 3).slice(0, 8)
    .map(s => { s = s.charAt(0).toUpperCase() + s.slice(1); return s.length > 70 ? s.slice(0,67) + "..." : s; });
}

/* ---------- Events and picks ---------- */
function citySlug(loc){ return String(loc || "").split(",")[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }
async function loadCity(){
  loadIdeas();
  const slug = cityLabel(S.cityId) ? S.cityId : "";
  if (!slug && S.loc){ city = { slug:"", data:null, error:"missing" }; if (S.step === "app" && S.tab === "now") render(); return; }
  if (!slug){ city = { slug:"", data:null, error:"" }; return; }
  if (city.slug === slug && (city.data || city.error)) return;
  city = { slug, data:null, error:"" };
  try {
    const r = await fetch(`events/${slug}.json`, { cache:"no-cache" });
    if (!r.ok) throw new Error("missing");
    const d = await r.json();
    if (!d || !Array.isArray(d.events)) throw new Error("bad");
    city.data = d;
  } catch(e) { city.error = "missing"; }
  if (S.step === "app" && S.tab === "now") render();
}
function lc(a){ return (a || []).map(x => String(x).toLowerCase()); }
// Interests shown by what you've done: words in your Moments and Milestones that point to an interest.
const CLUES = {
  "Dance": /danc|ballet|salsa|zumba|bollywood|hip.?hop|kiki ball|thriller|tango|swing|bachata|shuffle/,
  "Singing": /\bsing|choir|karaoke|vocal/,
  "Live music": /concert|\blive\b|\bgig\b|band|orchestra|symphony|jazz|opera|recital|ilaiyaraja|musical/,
  "Theater": /theat|\bplay\b|musical|broadway|ballet|opera|playhouse/,
  "Museums and art": /museum|gallery|\bart\b|arts\b|exhibit|moma|banksy|open studios|artspan|illustrat|\bdraw/,
  "Comedy": /comedy|stand.?up|improv/,
  "Film": /movie|film|cinema|screening/,
  "Writing": /writ|poetry|journal|picture book|storytell|children's book/,
  "Books and reading": /\bbook|reading|library|author/,
  "Cooking": /\bcook|baking|\bbake|recipe/,
  "Food and dining": /dinner|brunch|lunch|restaurant|tasting|food/,
  "Fitness": /\bgym\b|workout|fitness|bootcamp|pilates|swim/,
  "Yoga": /yoga/,
  "Hiking and outdoors": /\bhike|hiking|trail|camping|beach|\bpark\b|outdoor/,
  "Running": /\brun\b|\bran\b|marathon|\b5k\b|\b10k\b|\brace\b/,
  "Volunteering": /volunteer|clean.?up|food bank/,
  "Learning a language": /spanish|french|mandarin|japanese|language|portuguese/,
  "Photography": /photo/,
  "Crafts and making": /craft|printmak|pottery|ceramic|kintsugi|sketch|sewing|knit|paint|\bdraw|illustrat/,
  "Gardening": /garden/,
  "Tech and startups": /hackathon|startup|\btech\b/,
  "Career growth": /career|mentor|networking/,
  "Meditation": /meditat|retreat|mindful/,
  "Travel": /\btrip\b|travel|flight|vacation|getaway/,
};
let shownCache = { key:"", list:[] };
function shownInterests(){
  const items = moments();
  const key = items.length + ":" + items.map(e => e.title).join("|").length;
  if (shownCache.key === key) return shownCache.list;
  const counts = {};
  for (const e of items){
    const text = (e.title + " " + (e.note || "")).toLowerCase();
    for (const [name, re] of Object.entries(CLUES)) if (re.test(text)) counts[name] = (counts[name] || 0) + (e.listStatus === "confirmed" ? 2 : 1);
  }
  const list = Object.entries(counts).filter(([n]) => !S.interests.includes(n)).sort((a,b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
  shownCache = { key, list };
  return list;
}
function shownHits(ev){
  const tags = lc(ev.tags).concat(String(ev.kind || "").toLowerCase());
  return shownInterests().filter(x => { const i = x.name.toLowerCase(); return tags.some(t => t.includes(i) || i.includes(t)); });
}
function interestHits(ev){
  const tags = lc(ev.tags).concat(String(ev.kind || "").toLowerCase());
  return lc(S.interests).filter(i => tags.some(t => t.includes(i) || i.includes(t))).length;
}
function score(ev){
  let s = interestHits(ev) * 3;
  // Interests you've shown through your Moments count a little less than ones you chose, more the more often they show up.
  s += Math.min(3, shownHits(ev).reduce((a, x) => a + (x.n >= 3 ? 2 : 1.5), 0));
  const tags = new Set(lc(ev.tags));
  let likedBonus = 0;
  for (const l of S.signals.liked) for (const t of lc(l.tags)) if (tags.has(t)) likedBonus++;
  s += Math.min(likedBonus, 3);
  for (const p of S.signals.passed){
    const r = p.reason || "";
    if (r === "Not my thing" && p.kind && p.kind === ev.kind) s -= 3;
    if (r === "Too expensive" && ev.cost && ev.cost !== "free") s -= 1.5;
    if (r === "Bad timing" && p.time && p.time === ev.time) s -= 1;
    if (r === "Too far" && p.area && p.area === ev.area) s -= 1;
  }
  return s + (hash(todayKey() + ev.id) % 100) / 1000;
}
function eligible(ev){
  if (!ev || !ev.id || !ev.title || S.answered[ev.id]) return false;
  if (daysSince((S.shown || {})[ev.title.toLowerCase()]) < 6) return false;
  if (ev.start){ const d = new Date(ev.start), last = ev.end ? new Date(ev.end) : d, now = new Date(); now.setHours(0,0,0,0); const end = new Date(now); end.setDate(end.getDate() + 8); if (last < now || d > end) return false; }
  const t = ev.title.toLowerCase();
  if (S.todos.some(x => x.title.toLowerCase() === t)) return false;
  if (S.signals.passed.some(p => p.reason === "Already done it" && (p.title.toLowerCase() === t || (p.venue && p.venue === ev.venue)))) return false;
  return true;
}
const daysSince = k => k ? Math.floor((new Date(todayKey()) - new Date(k)) / 864e5) : 1e9;
function ideaOk(i){
  const log = (S.ideaLog || {})[i.id];
  if (log && log.ans === "passed" && (log.reason === "Not my thing" || log.reason === "Already done it")) return false;
  if (log && daysSince(log.last) < IDEA_REST_DAYS) return false;
  return !S.todos.some(x => x.title.toLowerCase() === i.title.toLowerCase());
}
function allItems(){ return [...((city.data && city.data.events) || []), ...(ideas || [])]; }
function itemById(id){ return allItems().find(e => e.id === id); }
function isAnswered(p){ return p.isIdea ? !!S.answered[p.id + "@" + S.picks.date] : !!S.answered[p.id]; }
function pickVaried(pool, n, chosen = []){
  const out = [], kinds = new Set(chosen.map(e => e.kind));
  for (const e of pool){ if (out.length >= n) break; if (!kinds.has(e.kind)){ out.push(e); kinds.add(e.kind); } }
  for (const e of pool){ if (out.length >= n) break; if (!out.includes(e)) out.push(e); }
  return out;
}
function todaysPicks(){
  const byId = new Map(allItems().map(e => [e.id, e]));
  if (S.picks.date === todayKey() && S.picks.v === 8) return S.picks.ids.map(id => byId.get(id)).filter(Boolean);
  const events = ((city.data && city.data.events) || []).filter(eligible).sort((a,b) => score(b) - score(a));
  const ideaPool = (ideas || []).filter(ideaOk).sort((a,b) => score(b) - score(a));
  // A wild card about three days a week: something outside the person's interests, to discover new ones.
  const wildDay = hash(todayKey() + "wild") % 7 < 3;
  const notMine = new Set(S.signals.passed.filter(x => x.reason === "Not my thing").map(x => x.kind));
  const likedTags = new Set(S.signals.liked.flatMap(x => lc(x.tags)));
  const outside = e => interestHits(e) === 0 && shownHits(e).length === 0 && !lc(e.tags).some(t => likedTags.has(t)) && !notMine.has(e.kind);
  let chosen = pickVaried(events, wildDay ? 2 : 3);
  let wild = null;
  if (wildDay){
    const pool = [...events, ...ideaPool].filter(e => !chosen.includes(e) && outside(e) && !chosen.some(c => c.kind === e.kind));
    wild = pool.sort((a,b) => hash(todayKey() + a.id) - hash(todayKey() + b.id))[0] || null;
  }
  const ideaCount = 5 - chosen.length - (wild ? 1 : 0);
  chosen = chosen.concat(pickVaried(ideaPool.filter(e => e !== wild), ideaCount, chosen));
  if (wild){ chosen.push(wild); S.wild = S.wild || { shown:0, liked:0, passed:0 }; S.wild.shown++; }
  // Mix events and ideas together instead of listing events first.
  chosen.sort((a,b) => hash(todayKey() + "mix" + a.id) - hash(todayKey() + "mix" + b.id));
  S.ideaLog = S.ideaLog || {};
  S.shown = S.shown || {};
  chosen.filter(e => !e.isIdea).forEach(e => { S.shown[e.title.toLowerCase()] = todayKey(); });
  for (const k of Object.keys(S.shown)) if (daysSince(S.shown[k]) > 30) delete S.shown[k];
  chosen.filter(e => e.isIdea).forEach(e => { S.ideaLog[e.id] = Object.assign({}, S.ideaLog[e.id], { last:todayKey() }); });
  S.picks = { v:8, date:todayKey(), ids:chosen.map(e => e.id), wild:wild ? wild.id : "" };
  save();
  return chosen;
}
function signal(ev, k, reason){
  const rec = { title:ev.title, kind:ev.kind || "", tags:ev.tags || [], cost:ev.cost || "", time:ev.time || "", area:ev.area || "", venue:ev.venue || "", reason:reason || "" };
  S.signals.liked = S.signals.liked.filter(x => x.title !== ev.title).slice(-60);
  S.signals.passed = S.signals.passed.filter(x => x.title !== ev.title).slice(-60);
  S.signals[k].push(rec);
}

/* ---------- Calendar import (read on this device only) ---------- */
const WORK = /\b(1:1|1-1|one on one|standup|stand-up|sync|sprint|retro|sync-up|interview|meeting|mtg|call|zoom|teams|webex|review|planning|ooo|out of office|hold|block|focus time|busy|tentative|lunch break|commute|reminder|deadline|payroll|invoice|dentist|doctor|appointment|pick ?up|drop ?off|haircut|oil change|bill)\b/i;
const GOOD = /\b(concert|show|theat(er|re)|musical|opera|ballet|symphony|recital|festival|museum|exhibit|gallery|trip|vacation|holiday|flight|hike|camping|beach|wedding|birthday|party|anniversary|graduation|reunion|celebration|dinner|brunch|race|marathon|5k|10k|half|tournament|game|match|class|workshop|lesson|course|retreat|volunteer|performance|gig|comedy|play|tour|visit|weekend|getaway|cruise|ski|surf|swim|dance|choir|book club|reading|talk|lecture|conference|launch|premiere)\b/i;
function icsUnescape(v){ return v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim(); }
function icsDate(v){ const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/.exec(v || ""); if (!m) return null; return { d:new Date(+m[1], +m[2]-1, +m[3], +(m[4]||0), +(m[5]||0)), allDay:!m[4] }; }
function parseIcs(text){
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const out = []; let ev = null;
  for (const line of lines){
    if (line === "BEGIN:VEVENT"){ ev = {}; continue; }
    if (line === "END:VEVENT"){ if (ev) out.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(":"); if (i < 0) continue;
    const key = line.slice(0, i).split(";")[0].toUpperCase(), v = line.slice(i + 1);
    if (key === "SUMMARY") ev.title = icsUnescape(v);
    else if (key === "LOCATION"){ const w = icsUnescape(v); ev.online = /https?:|zoom\.us|meet\.google|teams\.microsoft|webex|maven\.com/i.test(w); ev.where = ev.online ? "" : w.split(",")[0].slice(0, 50); }
    else if (key === "DESCRIPTION" && /zoom\.us|meet\.google|teams\.microsoft|webex|join (the )?(meeting|webinar)/i.test(v)) ev.online = true;
    else if (key === "DTSTART") ev.start = icsDate(v);
    else if (key === "DTEND") ev.end = icsDate(v);
    else if (key === "RRULE") ev.recurring = true;
    else if (key === "RECURRENCE-ID") ev.recurring = true;
    else if (key === "STATUS" && /CANCELLED/i.test(v)) ev.cancelled = true;
  }
  return out;
}
// "Workshop (2)", "Part 3", "Session 4" -> the same series
const seriesKey = t => t.toLowerCase().replace(/\(\s*\d+\s*\)|\b(part|session|day|week|class|module)\s*\d+\b|#\s*\d+|\d+\s*of\s*\d+/g, "").replace(/[^a-z]+/g, " ").trim();
const looksLikeJunk = t => /https?:|www\.|[A-Za-z0-9_-]{25,}/.test(t);
function tidyTitle(t){
  t = t.replace(/\s+/g, " ").trim();
  if (t.length > 4 && t === t.toUpperCase() && /[A-Z]/.test(t)) t = t.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
  return t.length > 80 ? t.slice(0, 77) + "..." : t;
}
function suggestFromCalendar(events){
  const now = new Date(), from = new Date(now); from.setFullYear(now.getFullYear() - 1);
  const past = events.filter(e => e.title && e.start && !e.cancelled && e.start.d >= from && e.start.d <= now);
  const counts = {}; past.forEach(e => { const k = e.title.toLowerCase(); counts[k] = (counts[k] || 0) + 1; });
  const have = new Set(moments().map(e => e.title.toLowerCase()));
  const seen = new Set(), scored = [];
  for (const e of past){
    const k = e.title.toLowerCase();
    const sk = seriesKey(e.title);
    if (seen.has(sk) || have.has(k) || e.recurring || counts[k] > 2 || WORK.test(e.title) || e.title.length < 3 || looksLikeJunk(e.title)) continue;
    seen.add(sk);
    let sc = 0;
    if (GOOD.test(e.title)) sc += 3;
    const days = e.end ? (e.end.d - e.start.d) / 864e5 : 0;
    if (e.start.allDay && days >= 2) sc += 3;
    const dow = e.start.d.getDay(); if (dow === 0 || dow === 6) sc += 1;
    if (!e.start.allDay && e.start.d.getHours() >= 17) sc += 1;
    if (e.where) sc += 1;
    if (e.start.allDay && days < 2 && !GOOD.test(e.title)) sc -= 2;
    if (/^(busy|private|blocked)$/i.test(e.title)) sc -= 5;
    if (/\b(trip|vacation|holiday|getaway|wedding|graduation|anniversary|reunion|birthday party)\b/i.test(e.title)) sc += 2;
    if (e.online) sc -= 3; // webinars and video calls are rarely life moments
    if (/\b(workshop|webinar|course|class|meetup|talk|lecture|conference|playbook|training|office hours|q&a)\b/i.test(e.title) && !e.start.allDay) sc -= 1;
    if (sc >= 3) scored.push({ id:"c" + scored.length, title:tidyTitle(e.title), date:e.start.d, where:e.where || "", score:sc });
  }
  // Something new you started and kept going with (lessons, a class, a club) counts too.
  const { series } = groupSeries(past);
  for (const e of series){
    if (!isLearning(e.title) || WORK.test(e.title) && !/class|lesson|academy|tutor|preply/i.test(e.title) || /bootcamp|webinar|masterclass/i.test(e.title) || have.has(e.title.toLowerCase()) || e.sessions < 4) continue;
    scored.push({ id:"c" + scored.length, title:"Started " + tidyTitle(e.title), date:e.start.d, where:e.where || "", score:7, series:true, sessions:e.sessions, until:e.until });
  }
  return scored.sort((a,b) => b.score - a.score || b.date - a.date).slice(0, 25).sort((a,b) => b.date - a.date);
}
// Groups events that repeat (same title, or a calendar repeat rule) into one "series".
function groupSeries(past){
  const groups = new Map();
  for (const e of past){ const k = seriesKey(e.title) || e.title.toLowerCase(); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  const singles = [], series = [];
  for (const g of groups.values()){
    g.sort((a,b) => a.start.d - b.start.d);
    if (g.length >= 3 || g.some(e => e.recurring)) series.push(Object.assign({}, g[0], { series:true, sessions:g.some(e => e.recurring) && g.length < 3 ? 0 : g.length, until:g[g.length - 1].start.d }));
    else singles.push(g[0]);
  }
  return { singles, series };
}
const isLearning = t => /\b(class|classes|lesson|lessons|course|tutor|tutoring|training|practice|choir|club|program|bootcamp|coaching|academy|school|preply|duolingo|studio)\b/i.test(t);
function pastYear(events){
  const now = new Date(), from = new Date(now); from.setFullYear(now.getFullYear() - 1);
  const past = events.filter(e => e.title && e.start && !e.cancelled && e.start.d >= from && e.start.d <= now && !looksLikeJunk(e.title) && !/^(busy|private|blocked)$/i.test(e.title));
  const have = new Set(moments().map(e => e.title.toLowerCase()));
  const { singles, series } = groupSeries(past);
  const keepSeries = series.filter(e => isLearning(e.title) && !WORK.test(e.title) && !e.online || isLearning(e.title) && /lesson|class|tutor|preply|academy/i.test(e.title));
  return [...singles, ...keepSeries].filter(e => !have.has(e.title.toLowerCase())).sort((a,b) => b.start.d - a.start.d).slice(0, 400);
}
async function aiCalendar(events){
  const list = pastYear(events);
  if (!list.length){ cal = { error:"That file has no events from the past year, so nothing was added." }; render(); return; }
  cal = { loading:true }; render(); document.getElementById("calCard")?.scrollIntoView?.({ behavior:"smooth" });
  const iso = d => d.getFullYear() + "-" + String(d.getMonth()+1).padStart(2,"0") + "-" + String(d.getDate()).padStart(2,"0");
  try {
    const d = await aiPost("/calendar", { events:list.map(e => ({ title:e.title, date:iso(e.start.d), where:e.where || "", online:!!e.online, days:e.end ? (e.end.d - e.start.d) / 864e5 : 0, series:!!e.series, sessions:e.sessions || 0, until:e.until ? iso(e.until) : "" })) });
    const items = (d.picks || []).map((p, k) => { const e = list[p.i]; return e && { id:"a" + k, title:p.title || e.title, orig:e.title, date:e.start.d, where:e.where || "", series:!!e.series, sessions:e.sessions || 0, until:e.until || null }; }).filter(Boolean).sort((a,b) => b.date - a.date);
    if (items.length) cal = { items, picked:new Set(items.map(x => x.id)), ai:true };
    else {
      const rules = suggestFromCalendar(events);
      cal = rules.length ? { items:rules, picked:new Set(rules.filter(x => x.score >= 5).map(x => x.id)), note:`Claude didn't pick any of the ${list.length} events, so these were found with simple rules.${d.note ? " (" + String(d.note).slice(0, 160) + ")" : ""}` }
        : { error:`I looked at ${list.length} events from the past year and didn't find likely moments, like trips, shows or celebrations, so nothing was added. You can add moments by hand above.` };
    }
  } catch(e) {
    const items = suggestFromCalendar(events);
    cal = items.length ? { items, picked:new Set(items.filter(x => x.score >= 5).map(x => x.id)), note:`Claude couldn't read it just now, so these were picked with simple rules. (${String(e && e.message || e).slice(0, 160)})` } : { error:"Couldn't read that calendar just now, so nothing was added. Try again in a bit." };
  }
  if (S.tab === "moments"){ render(); setTimeout(() => document.getElementById("calCard")?.scrollIntoView?.({ behavior:"smooth", block:"start" }), 50); }
}
function readCalendar(file){
  const r = new FileReader();
  r.onload = () => {
    const text = String(r.result || "");
    if (!/BEGIN:VCALENDAR/.test(text)){ cal = { error:"That file isn't a calendar file, so nothing was added. Choose a file that ends in .ics." }; render(); return; }
    const events = parseIcs(text);
    if (AI_URL && S.calAi !== false){ aiCalendar(events); return; }
    const items = suggestFromCalendar(events);
    cal = items.length ? { items, picked:new Set(items.filter(x => x.score >= 5).map(x => x.id)) } : { error:"I didn't find any likely moments from the past year in that file, so nothing was added. You can add moments by hand above." };
    render(); document.getElementById("calCard")?.scrollIntoView?.({ behavior:"smooth" });
  };
  r.readAsText(file);
}
function calCard(){
  const fmt = d => d.toLocaleDateString(undefined, { month:"short", day:"numeric", year:"numeric" });
  if (cal && cal.loading) return `<div class="card stack" id="calCard"><h3>Reading your past year...</h3><p class="hint">Claude is picking out the moments that mattered. This takes a few seconds.</p></div>`;
  if (cal && cal.items) return `<div class="card stack" id="calCard"><h3>From your calendar</h3><p class="hint">${cal.ai ? `Claude picked ${cal.items.length} moments worth keeping.` : `These ${cal.items.length} look like moments worth keeping.`} Scroll through, untick any that aren't, then add them at the bottom.</p>${cal.note ? `<p class="note">${esc(cal.note)}</p>` : ""}
    <p class="tiny">Tap any title to change the wording before you add it.</p>
    <ul class="calpick">${cal.items.map(x => `<li><input type="checkbox" data-cal="${x.id}" ${cal.picked.has(x.id) ? "checked" : ""} aria-label="Keep ${esc(x.title)}"><div class="calrow"><input type="text" class="caltitle" data-calt="${x.id}" value="${esc(x.title)}" aria-label="Moment title"><span class="meta">${esc([x.series ? "Started " + fmt(x.date) + (x.sessions ? `, ${x.sessions} sessions` : ", repeating") : fmt(x.date), x.where].filter(Boolean).join(" · "))}</span>${x.orig && x.orig !== x.title ? `<span class="tiny">In your calendar: ${esc(x.orig)}</span>` : ""}</div></li>`).join("")}</ul>
    <div class="row"><button class="btn small" data-a="calAdd">Add ${cal.picked.size} to My Days</button><button class="btn link" data-a="calCancel">Cancel</button></div></div>`;
  return `<div class="card stack" id="calCard"><h3>Bring in your past year</h3>
    <p class="hint">From your calendar. You choose which moments to keep.</p>
    <details class="howto"><summary>How do I get my calendar file?</summary>
      <p><b>Google Calendar</b> (on a computer): Settings, then Import &amp; export, then Export. Open the zip and choose the .ics file.</p>
      <p><b>Apple Calendar</b> (on a Mac): pick a calendar, then File, Export, Export.</p>
      <p><b>Outlook</b>: Settings, Calendar, Shared calendars, Publish a calendar, then download the ICS link.</p></details>
    ${AI_URL ? `<label class="optin"><input type="checkbox" id="calAi" ${S.calAi !== false ? "checked" : ""}><span><b>Let Claude pick the moments</b><br><span class="tiny">Sends event titles, dates and places just for this. Not kept. Untick to keep it all on this device.</span></span></label>`
      : `<p class="tiny">The file is read on this device and never uploaded.</p>`}
    ${cal && cal.error ? `<p class="note">${esc(cal.error)}</p>` : ""}
    <label class="btn small file-label" style="align-self:flex-start">Choose calendar file<input type="file" id="calFile" accept=".ics,text/calendar"></label></div>`;
}

/* ---------- Your story so far (AI) ---------- */
function storyInput(){
  // Only what the person confirmed in My Life. My Days stays private to the story until they star it.
  return { name:S.name, style:"strengths", milestones:onList().map(e => ({ title:e.title, note:e.note, why:e.why || [], size:e.size || "" })) };
}
const STORY_STYLE = 8; // bump when the story instructions change, so stories rewrite themselves
const storySig = () => String(hash(JSON.stringify([STORY_STYLE, storyInput()])));
async function writeStory(){
  if (!AI_URL || storyRun.loading || onList().length < storyMin()) return;
  storyRun = { loading:true, error:"" }; if (S.tab === "list") render();
  const sig = storySig();
  const mine = S.story && S.story.edited ? S.story.text : "";
  try { const d = await aiPost("/story", { ...storyInput(), current:mine }); if (d.story && d.story.trim().split(/\s+/).length >= 3){ S.story = { text:d.story, sig, date:todayKey(), edited:!!mine }; save(); storyRun = { loading:false, error:"" }; } else storyRun = { loading:false, error:"The story came back too short. Try again in a bit." }; }
  catch(e) { storyRun = { loading:false, error:`Couldn't write your story just now. Try again in a bit. (${String(e && e.message || e).slice(0, 160)})` }; }
  if (S.step === "app" && S.tab === "list") render();
}
const storyMin = () => 3; // strengths need at least 3 milestones; the longer story needs 2
function storyCard(){
  if (!AI_URL || S.example) return "";
  if (onList().length < storyMin()) return `<div class="story-plain stack"><p class="hint">That's OK. Let's learn more about your life so far before writing anything. Add a few things that are part of your story, and a line about you will start here.</p></div>`;
  const has = S.story && S.story.text, stale = has && S.story.sig !== storySig();
  if (S.aiOk && (!has || stale) && !storyRun.loading && !storyRun.error && onList().length) setTimeout(writeStory, 0);
  if (!has && !S.aiOk) return `<div class="story-plain stack"><p class="hint">A line about you, drawn from what you've kept here. Written by Claude, and yours to edit.</p>
    <button class="btn small" data-a="storyGo" style="align-self:flex-start">Write it</button></div>`;
  return `<div class="story-plain stack">
    ${has && storyEdit ? `<label for="storyText" class="hint">In your own words</label><textarea class="note-box" id="storyText">${esc(S.story.text)}</textarea>
      <div class="row"><button class="btn small" data-a="storySave">Save</button><button class="btn link small-link" data-a="storyCancel">Cancel</button></div>` : has ? `<p class="story-line">${esc(S.story.text)}</p>` : ""}
    ${storyRun.loading ? `<p class="hint">${has ? "Updating with your newest moments..." : "Writing..."}</p>` : ""}
    ${storyRun.error ? `<p class="note">${esc(storyRun.error)}</p><button class="btn link small-link" data-a="storyRetry" style="align-self:flex-start">Try again</button>` : ""}
    ${has && !storyRun.loading && !storyRun.error && !storyEdit ? `<div class="row story-links"><button class="btn link small-link" data-a="storyEdit">Edit</button></div>` : ""}
  </div>`;
}

/* ---------- Milestone suggestions (AI) ---------- */
let msRun = { loading:false, error:"" }, msAsk = "";
async function findMilestones(){
  if (!AI_URL || msRun.loading) return;
  msRun = { loading:true, error:"" }; render();
  const ms = moments().filter(e => e.listStatus !== "confirmed");
  try {
    const d = await aiPost("/milestones", { moments:ms.map(e => ({ title:e.title, year:e.year, note:e.note })), milestones:onList().map(e => ({ title:e.title })), passed:S.msPassed || [] });
    S.msSuggest = (d.suggestions || []).map((x, k) => ({ id:"m" + Date.now().toString(36) + k, title:x.title, why:x.why || "", from:(x.from || []).map(i => ms[i] && ms[i].title).filter(Boolean) }));
    S.msChecked = todayKey();
    msRun = { loading:false, error:S.msSuggest.length ? "" : "Claude didn't find anything new for My Life in your days this time." + (d.note ? " (" + String(d.note).slice(0, 140) + ")" : "") };
    save();
  } catch(e) { msRun = { loading:false, error:`Couldn't look just now. Try again in a bit. (${String(e && e.message || e).slice(0, 140)})` }; }
  if (S.tab === "list") render();
}
function msCard(){
  if (!AI_URL || S.example) return "";
  const ms = moments().filter(e => e.listStatus !== "confirmed");
  const sug = S.msSuggest || [];
  if (ms.length < 3 && !sug.length) return "";
  const note = `<p class="tiny">My Life and My Days are sent to Claude only to make these suggestions, and aren't kept. You decide what goes on your list.</p>`;
  return `<div class="card stack" id="msCard"><h3>Worth adding to My Life?</h3>
    ${sug.length ? `<p class="hint">Claude noticed these. Add the ones that feel true, and change the wording if you like.</p>
      <ul class="mssug">${sug.map(x => `<li><input type="text" class="caltitle" data-mst="${x.id}" value="${esc(x.title)}" aria-label="Title">
        ${x.why ? `<p class="why">${esc(x.why)}</p>` : ""}
        ${msAsk === x.id ? `<div class="ask"><p>What's off about it? This helps the next suggestions.</p><div class="pills">${["Not a milestone to me","Too everyday","Not true","Wrong words"].map(r => `<button class="pill sm" data-a="msPass" data-id="${x.id}" data-r="${esc(r)}">${esc(r)}</button>`).join("")}</div><button class="btn link" data-a="msPass" data-id="${x.id}" style="align-self:flex-start">Skip</button></div>`
          : `<div class="row"><button class="btn small" data-a="msAdd" data-id="${x.id}">Add to My Life</button><button class="btn link" data-a="msNo" data-id="${x.id}">Not quite</button></div>`}</li>`).join("")}</ul>`
      : `<p class="hint">Claude can look across your ${ms.length} moments for things worth keeping on your list: a first, something brave, or a pattern that adds up to something.</p>`}
    ${msRun.loading ? `<p class="hint">Looking through your moments...</p>` : ""}
    ${msRun.error ? `<p class="note">${esc(msRun.error)}</p>` : ""}
    ${msRun.loading ? "" : `<button class="btn small${sug.length ? " ghost" : ""}" data-a="msFind" style="align-self:flex-start">${sug.length ? "Look again" : "Find milestones in my moments"}</button>`}
    ${note}</div>`;
}

/* ---------- Example person ---------- */
function loadExample(){
  S = fresh(); S.example = true; S.name = "Maya"; S.cityId = "san-francisco"; S.loc = cityLabel("san-francisco"); S.geo = { lat:37.7749, lon:-122.4194 };
  S.interests = ["Singing","Running","Hiking and outdoors","Volunteering","Food and dining"];
  [["Raised a child",""],["Kept a friendship for decades","Dana and I have been friends since we were nine."],["Ran a race","A half marathon at 44. I couldn't run a mile when I started."],["Changed careers",""],["Moved to a new city",""]].forEach(([t,n]) => addMoment(t, { list:true, note:n, year:null }));
  addMoment("Sang a solo at the winter choir concert", { year:THIS_YEAR - 1 });
  addMoment("Volunteered at the food bank every month", { year:THIS_YEAR - 1 });
  addMoment("First trail run in the hills", { year:THIS_YEAR });
  S.todos = [{ id:uid(), title:"Community choir open rehearsal", when:"Thursday evening", where:"", done:false }];
  S.step = "app"; S.tab = "list"; save(); render(); loadCity();
}

/* ---------- Onboarding ---------- */
function progress(){ const i = STEPS.indexOf(S.step); return `<div class="progress" aria-label="Step ${i+1} of ${STEPS.length}">${STEPS.map((_,k) => `<span class="${k <= i ? "on" : ""}"></span>`).join("")}</div>`; }
function vWelcome(){ return `<div class="stack-lg">${progress()}
  <div class="stack"><h1>Let's start with your story.</h1><p class="lede">A quiet place to remember what you've done and find a few good things to do next. Everything stays on this device.</p></div>
  <div class="stack"><label for="name">What should I call you?</label><input type="text" id="name" value="${esc(S.name)}" placeholder="Your first name" autocomplete="given-name"></div>
  <div class="stack" style="gap:8px"><label for="loc">Where do you live?</label>${cityPicker("loc")}<p class="hint">Used only to show things to do near you.</p></div>
  <button class="btn full" data-a="begin">Begin</button>
  <div class="stack" style="gap:6px"><button class="btn ghost full" data-a="example">Try it with an example person</button><p class="hint">Fills in a made-up person so you can look around.</p></div></div>`; }
function interestPills(){ return `<div class="pills">${[...INTERESTS, ...S.interests.filter(v => !INTERESTS.includes(v))].map(v => { const on = S.interests.includes(v); return `<button class="pill sm ${on ? "on" : ""}" data-a="toggleInt" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}</button>`; }).join("")}</div>
  <div class="inline"><input type="text" id="ownInt" placeholder="Something else you're into" aria-label="Add your own interest"><button class="btn small ghost" data-a="addInt">Add</button></div>`; }
function cityPicker(id){ return `<div class="citybox"><input type="text" id="${id}" data-geo="1" value="${esc(S.loc)}" placeholder="Start typing your city" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list" aria-label="Your city">
  <div class="citylist" id="${id}-list" role="listbox" hidden></div></div>`; }
const geo = { results:{}, chosen:{}, timer:null, failed:false, active:{} };
function placeLabel(p){ const parts = [p.name]; if (p.admin1 && p.admin1 !== p.name) parts.push(p.admin1); if (p.country && p.country !== p.admin1) parts.push(p.country); return parts.join(", "); }
function km(a, b){ const R = 6371, t = Math.PI/180, dLa = (b.lat-a.lat)*t, dLo = (b.lon-a.lon)*t; const h = Math.sin(dLa/2)**2 + Math.cos(a.lat*t)*Math.cos(b.lat*t)*Math.sin(dLo/2)**2; return 2*R*Math.asin(Math.sqrt(h)); }
function nearestCity(g){ if (!g) return null; return CITIES.map(c => ({ c, d:km(g, c) })).filter(x => x.d <= x.c.km).sort((x,y) => x.d - y.d).map(x => x.c)[0] || null; }
function showList(id){
  const list = document.getElementById(id + "-list"), box = document.getElementById(id); if (!list || !box) return;
  const rs = geo.results[id] || [], q = box.value.trim();
  if (!q || q.length < 2 || (geo.chosen[id] && geo.chosen[id].label === q)){ list.hidden = true; box.setAttribute("aria-expanded","false"); return; }
  list.innerHTML = rs.length ? rs.map((p,i) => `<button type="button" class="cityopt${geo.active[id] === i ? " on" : ""}" role="option" aria-selected="${geo.active[id] === i}" data-a="pickCity" data-box="${id}" data-i="${i}">${esc(p.label)}</button>`).join("")
    : `<p class="hint cityempty">${geo.failed ? "Can't look up cities right now. You can keep what you typed." : "No matching places yet. Keep typing."}</p>`;
  list.hidden = false; box.setAttribute("aria-expanded","true");
}
function searchCity(id){
  clearTimeout(geo.timer); geo.chosen[id] = null; geo.active[id] = -1;
  const q = val(id).trim(); if (q.length < 2){ geo.results[id] = []; showList(id); return; }
  geo.timer = setTimeout(async () => {
    try {
      const r = await fetch(`${GEO_URL}?name=${encodeURIComponent(q)}&count=8&language=en&format=json`);
      const d = await r.json(); geo.failed = false;
      if (val(id).trim() !== q) return;
      const seen = new Set();
      geo.results[id] = (d.results || []).map(p => ({ label:placeLabel(p), lat:p.latitude, lon:p.longitude })).filter(p => !seen.has(p.label) && seen.add(p.label));
    } catch(e) { geo.failed = true; geo.results[id] = []; }
    showList(id);
  }, 250);
}
function pickCity(id, i){ const p = (geo.results[id] || [])[i]; if (!p) return; geo.chosen[id] = p; const box = document.getElementById(id); box.value = p.label; showList(id); box.focus(); }
function readCity(id){
  const typed = val(id).trim(); if (!typed) return true;
  const ch = geo.chosen[id];
  if (ch && ch.label === typed){ S.loc = ch.label; S.geo = { lat:ch.lat, lon:ch.lon }; }
  else if (typed === S.loc) return true;
  else if ((geo.results[id] || []).length){ toast("Choose your city from the list"); showList(id); document.getElementById(id)?.focus(); return false; }
  else {
    // City lookup unavailable: still match a covered city typed by name.
    const t = typed.toLowerCase(), known = CITIES.find(c => t.startsWith(c.label.split(",")[0].toLowerCase()) && (!t.includes(",") || t.includes(c.label.split(",")[1]?.trim().toLowerCase() || "")));
    S.loc = known ? known.label : typed; S.geo = known ? { lat:known.lat, lon:known.lon } : null;
  }
  const c = nearestCity(S.geo); S.cityId = c ? c.id : "other";
  return true;
}
function vInterests(){ return `<div class="stack-lg">${progress()}
  <div class="stack"><p class="eyebrow">Your interests</p><h2>What are you into these days?</h2><p class="lede">Pick as many as you like. They shape the things you'll be offered to try, and you can change them anytime.</p></div>
  ${interestPills()}
  <div class="row"><button class="btn" data-a="next">Continue</button><button class="btn link" data-a="back">Back</button></div></div>`; }
function vProud(){ const l = onList();
  return `<div class="stack-lg">${progress()}
  <div class="stack"><p class="eyebrow">My Life</p><h2>What are a few things you're proud of?</h2><p class="lede">Big or small, whether or not anyone else knows about them. These start your list, and you can add details later.</p></div>
  ${l.length ? `<div class="card"><ol class="rb-list">${l.map((e,i) => `<li class="rb"><span class="num">${i+1}</span><div class="rb-title">${esc(e.title)}</div><button class="x" data-a="unlist" data-id="${e.id}" aria-label="Remove ${esc(e.title)}">&times;</button></li>`).join("")}</ol></div>` : ""}
  <div class="pills">${IDEAS.filter(t => !l.some(e => e.title === t)).slice(0,14).map(t => `<button class="pill sm" data-a="idea" data-t="${esc(t)}">+ ${esc(t)}</button>`).join("")}</div>
  <div class="inline"><input type="text" id="ownProud" placeholder="Add your own" aria-label="Add something you're proud of"><button class="btn small ghost" data-a="addProud">Add</button></div>
  <div class="stack" style="gap:8px"><label for="words">Or write a few in your own words</label><textarea id="words" placeholder="One per line, for example: Swam a mile in the bay">${esc(S.words)}</textarea><p class="hint">Tip: tap the microphone on your phone's keyboard to talk instead of type.</p></div>
  <div class="row"><button class="btn" data-a="finish">Go to my space</button><button class="btn link" data-a="back">Back</button></div></div>`; }
function vTop(){
  if (S.step === "welcome") return "";
  if (confirmReset) return `<div class="banner"><p>Start over? This clears everything saved on this device. Export your data first if you want a copy.</p><div class="row"><button class="btn small" data-a="resetYes">Yes, start over</button><button class="btn small ghost" data-a="resetNo">Cancel</button></div></div>`;
  if (S.example) return `<div class="banner"><p>You're looking at a made-up example person. Nothing here is yours.</p><div class="row"><button class="btn small" data-a="resetYes">Start my own story</button></div></div>`;
  return "";
}

/* ---------- Shared pieces ---------- */
const WHY = ["The people I was with", "It inspired me", "Something new to me", "I learned or grew", "It was a first", "Pure fun", "It was hard", "I surprised myself"];
const SIZES = ["A small joy", "Meaningful", "One of the big ones"];
function mattered(e){ const why = e.why || [];
  return `<p class="hint">What made it matter? <span class="tiny">Optional. Helps your story know what to name and what to sum up.</span></p>
  <div class="pills">${WHY.map(v => { const on = why.includes(v); return `<button class="pill sm ${on ? "on" : ""}" data-a="toggleWhy" data-id="${e.id}" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}</button>`; }).join("")}</div>
  <p class="hint">How big was it?</p>
  <div class="pills">${SIZES.map(v => { const on = e.size === v; return `<button class="pill sm ${on ? "on" : ""}" data-a="setSize" data-id="${e.id}" data-v="${esc(v)}" aria-pressed="${on}">${esc(v)}</button>`; }).join("")}</div>`; }
function matteredTags(e){ const t = [...(e.why || []), ...(e.size ? [e.size] : [])];
  return t.length ? `<div class="chips">${t.map(v => `<span class="tag quiet">${esc(v)}</span>`).join("")}</div>` : ""; }
function editor(e, withYear, canRemove){ return `<label for="t-${e.id}" class="hint">Title</label><input type="text" id="t-${e.id}" value="${esc(e.title)}">
  ${withYear ? `<label for="y-${e.id}" class="hint">Year</label><input type="text" inputmode="numeric" id="y-${e.id}" value="${e.year || ""}" placeholder="${THIS_YEAR}">` : ""}
  <label for="n-${e.id}" class="hint">Details</label><textarea class="note-box" id="n-${e.id}" placeholder="Where, when, who, and what it meant to you">${esc(e.note)}</textarea>
  ${e.listStatus === "confirmed" ? mattered(e) : ""}
  <div class="row"><button class="btn small ghost" data-a="editDone" data-id="${e.id}">Done</button>${canRemove ? `<button class="btn link" data-a="remove" data-id="${e.id}">Remove this moment</button>` : ""}</div>`; }
function todoRow(t){ return `<li class="todo${t.done ? " done" : ""}"><button class="check" data-a="todo" data-id="${t.id}" role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.title)}">${t.done ? "&#10003;" : ""}</button>
  <div class="rb-body"><div class="t">${esc(t.title)}</div>${t.when || t.where ? `<p class="meta">${esc([t.when, t.where].filter(Boolean).join(" · "))}</p>` : ""}${t.said ? `<p class="meta">You said: ${esc(t.said)}</p>` : ""}${thoughtIdeas(t)}${!t.said && !t.done && tooLong(t.title) ? `<button class="btn link small-link" data-a="shorten" data-id="${t.id}">Shorten</button>` : ""}</div>
  <button class="x" data-a="todoDel" data-id="${t.id}" aria-label="Remove ${esc(t.title)}" title="Remove">&times;</button></li>`; }

/* ---------- My Life ---------- */
function rbItem(e, i){ const open = editing.has(e.id);
  return `<li class="rb" id="rb-${e.id}"><span class="num">${i+1}</span><div class="rb-body">${open ? editor(e, false) : `<div class="rb-title">${esc(e.title)}</div>${e.note ? `<p class="my-note">${esc(e.note)}</p>` : ""}${matteredTags(e)}<div class="links"><button class="btn link" data-a="editOpen" data-id="${e.id}">${e.note || (e.why || []).length || e.size ? "Edit" : "Add details"}</button></div>`}</div>
  <button class="x" data-a="unlist" data-id="${e.id}" aria-label="Take ${esc(e.title)} off my list" title="Take off my list">&times;</button></li>`; }
function vList(){ const c = onList(); const have = new Set(c.map(e => e.title.toLowerCase())); const ideas = IDEAS.filter(t => !have.has(t.toLowerCase())); const shown = showAllIdeas ? ideas : ideas.slice(0,10);
  return `<div class="stack-lg"><div class="brand" aria-label="Diya">${FLAME}<div class="brand-name">Diya</div><div class="brand-tag">Your life, in a different light</div></div>
  <h1>My life so far</h1>
  ${S.welcome && !S.example ? `<div class="card welcome stack"><h3>Your list has started${c.length ? ` with ${c.length} ${c.length === 1 ? "thing" : "things"}` : ""}.</h3>
    <p>Next, fill in your year. Your calendar already knows where you've been, so the quickest way is to bring it in and keep the moments that mattered.</p>
    <div class="row"><button class="btn small" data-a="goCal">Bring in my calendar</button><button class="btn small ghost" data-a="goMoments">Add moments myself</button><button class="btn link" data-a="welcomeDone">Later</button></div></div>` : ""}
  ${storyCard()}
  ${msCard()}
  <div class="stack"><p class="lede tagline-like">The moments that changed things, and what you've nurtured over the years. Big, small, or anything in between.</p>
  <div class="card stack">${c.length ? `<ol class="rb-list">${c.map(rbItem).join("")}</ol><hr>` : ""}
  <div class="inline"><input type="text" id="newList" placeholder="Add something that's part of your story" aria-label="Add something that's part of your story"><button class="btn small" data-a="addList">Add</button></div></div></div>
  ${ideas.length ? `<div class="stack"><h3>Ideas for your list</h3><p class="hint">Tap any that are true for you, then make it yours with a few details.</p>
  <div class="pills">${shown.map(t => `<button class="pill sm" data-a="idea" data-t="${esc(t)}">+ ${esc(t)}</button>`).join("")}</div>
  ${ideas.length > 10 ? `<button class="btn link" data-a="moreIdeas" style="align-self:flex-start">${showAllIdeas ? "Fewer ideas" : "More ideas"}</button>` : ""}</div>` : ""}</div>`; }

/* ---------- Moments ---------- */
function momentRow(e){ const open = editing.has(e.id), on = e.listStatus === "confirmed";
  return `<li class="mrow"><button class="star${on ? " on" : ""}" data-a="star" data-id="${e.id}" aria-pressed="${on}" aria-label="${on ? "On My Life" : "Add to My Life"}" title="${on ? "On My Life" : "Add to My Life"}">${on ? "&#9733;" : "&#9734;"}</button>
  <div class="rb-body">${open ? editor(e, true, true) : `<button class="mtitle" data-a="editOpen" data-id="${e.id}">${esc(e.title)}${e.note ? `<span class="mnote">${esc(e.note)}</span>` : ""}</button>`}</div></li>`; }
function vMoments(){ const all = moments().filter(e => e.year); const years = [...new Set(all.map(e => e.year))].sort((a,b) => b - a);
  return `<div class="stack-lg"><div class="stack"><h1>My Days</h1><p class="lede">The things you're doing in your life, year by year. Star the ones that matter most to add them to My Life.</p></div>
  <div class="inline"><input type="text" id="newMoment" placeholder="Add a moment from this year" aria-label="Add a moment"><button class="btn small" data-a="addMoment">Add</button></div>
  ${!all.length ? `<div class="stack"><p class="hint">Nothing here yet. What have you done this year? Tap one to start, or bring in your calendar below.</p>
    <div class="pills">${PROMPTS.map(t => `<button class="pill sm" data-a="prompt" data-t="${esc(t)}">${esc(t)}</button>`).join("")}</div></div>` : ""}
  ${calCard()}
  ${years.map(y => { const its = all.filter(e => e.year === y); return `<div class="stack"><div class="row" style="justify-content:space-between;align-items:baseline"><h2>${y === THIS_YEAR ? "This year, " + y : y}</h2><span class="hint">${its.length} ${its.length === 1 ? "moment" : "moments"}</span></div><div class="card"><ul class="mlist">${its.slice().reverse().map(momentRow).join("")}</ul></div></div>`; }).join("")}</div>`; }

/* ---------- Now ---------- */
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
let listening = null, thinking = false;
function weekBlock(){ const open = S.todos.filter(t => !t.done), done = S.todos.filter(t => t.done);
  return `<div class="card stack">
  <label for="newTodo" class="hint">Anything that sparks an idea or brings you joy, or something you'd like to try. Type it${SpeechRec ? " or say it" : ""}.</label>
  <div class="inline"><input type="text" id="newTodo" placeholder="What's on your mind?" aria-label="What's on your mind?">${SpeechRec ? `<button class="btn small ghost mic${listening ? " on" : ""}" data-a="mic" aria-pressed="${!!listening}" aria-label="${listening ? "Stop listening" : "Say it"}" title="${listening ? "Stop listening" : "Say it"}">${listening ? "Stop" : "&#127908;"}</button>` : ""}<button class="btn small" data-a="addTodo"${thinking ? " disabled" : ""}>${thinking ? "..." : "Add"}</button></div>
  ${listening ? `<p class="hint">Listening. Tap Stop when you're done.</p>` : ""}
  ${open.length ? `<ul class="todos">${open.map(todoRow).join("")}</ul>` : `<p class="hint">Nothing here yet. Add a thought, or save something from below. No deadlines.</p>`}
  ${done.length ? `<hr><p class="eyebrow">Done, saved to My Days</p><ul class="todos">${done.map(todoRow).join("")}</ul>` : ""}</div>`; }
function startListening(){
  if (!SpeechRec) return;
  const r = new SpeechRec(); r.lang = navigator.language || "en-US"; r.interimResults = true; r.continuous = true;
  const box = document.getElementById("newTodo"); const before = box ? box.value.trim() : "";
  r.onresult = ev => { const t = Array.from(ev.results).map(res => res[0].transcript.trim()).join(" ").replace(/\s+/g, " "); const el = document.getElementById("newTodo"); if (el) el.value = (before ? before + " " : "") + t.trim(); };
  r.onerror = ev => { listening = null; render(); toast(ev.error === "not-allowed" ? "The microphone isn't allowed. You can type instead." : "Couldn't hear that. Try again or type it."); };
  r.onend = () => { const v = document.getElementById("newTodo")?.value || ""; listening = null; render(); const el = document.getElementById("newTodo"); if (el){ el.value = v; el.focus(); } };
  listening = r; render(); r.start();
}
const tooLong = t => t.split(/\s+/).length > 15;
async function shorten(text){
  // Returns { short } or { why } so the person always knows what happened.
  if (!AI_URL) return { why:"the AI isn't set up" };
  try { const d = await aiPost("/spark", { text }); return d.short ? { short:d.short } : { why:d.tried ? `it came back as ${d.tried.split(/\s+/).length} words: ${d.tried}` : "it came back empty" }; }
  catch(e) { return { why:String(e && e.message || e).slice(0, 120) }; }
}
// Claude reads what a thought is really about and suggests a few things for it, or nothing if nothing fits.
let ideaRun = "";
async function ideasFor(t){
  if (!AI_URL || ideaRun) return;
  ideaRun = t.id; render();
  const events = ((city.data && city.data.events) || []).slice(0, 80).map((e, i) => ({ i, title:e.title, when:e.when || e.date || "", price:e.price || "" }));
  try {
    const d = await aiPost("/thought", { thought:t.title, said:t.said || "", city:typeof S.loc === "string" ? S.loc : "", events });
    t.ideas = (d.ideas || []).slice(0, 3).map(x => { const ev = Number.isInteger(x.event) && x.event >= 0 ? ((city.data && city.data.events) || [])[x.event] : null;
      return { title: ev ? ev.title : x.title, why:x.why || "", url: ev && typeof ev.url === "string" && ev.url.startsWith("https://") ? ev.url : "", when: ev ? (ev.when || "") : "" }; });
    t.ideasDate = todayKey();
  } catch(e) { toast(`Couldn't get ideas just now (${String(e && e.message || e).slice(0, 80)}).`); }
  ideaRun = ""; save(); render();
}
function thoughtIdeas(t){
  if (!t.thought || t.done || !AI_URL) return "";
  if (ideaRun === t.id) return `<p class="hint">Thinking about this one...</p>`;
  if (!t.ideas) return `<button class="btn link small-link" data-a="ideas" data-id="${t.id}">Ideas for this</button>`;
  if (!t.ideas.length) return `<p class="meta">Nothing that really fits yet, and that's OK.</p><button class="btn link small-link" data-a="ideas" data-id="${t.id}">Look again</button>`;
  return `<ul class="thought-ideas">${t.ideas.map((x, k) => `<li><div class="t">${esc(x.title)}</div>${x.when ? `<p class="meta">${esc(x.when)}</p>` : ""}${x.why ? `<p class="meta">${esc(x.why)}</p>` : ""}
    <div class="row"><button class="btn link small-link" data-a="ideaSave" data-id="${t.id}" data-k="${k}">Save for later</button>${x.url ? `<a class="btn link small-link" href="${esc(x.url)}" target="_blank" rel="noopener">Details</a>` : ""}</div></li>`).join("")}</ul>
    <button class="btn link small-link" data-a="ideas" data-id="${t.id}">Look again</button>`;
}
async function addThought(text){
  let title = text, said = "", why = "";
  if (tooLong(text)){ thinking = true; render(); const r = await shorten(text); thinking = false; if (r.short){ title = r.short; said = text; } else why = r.why; }
  S.todos.push({ id:uid(), title, said, thought:true, when:"", where:"", done:false, added:todayKey() });
  save(); render(); toast(said ? "Saved, in 15 words or fewer." : why ? `Saved as you said it. Couldn't shorten it just now (${why}). Tap Shorten to try again.` : "Saved.");
}
function locLine(){ return `<div class="row" style="justify-content:space-between"><p class="hint">Near ${esc(S.loc || "(no location yet)")}</p><button class="btn link" data-a="locOpen">${S.loc ? "Change" : "Add location"}</button></div>
  ${editLoc ? `<div class="stack" style="gap:8px">${cityPicker("locEdit")}<button class="btn small" data-a="locSave" style="align-self:flex-start">Save</button></div>` : ""}`; }
function pickCard(p){ const u = typeof p.url === "string" && p.url.startsWith("https://") ? p.url : ""; const id = esc(p.id);
  const why = passing === p.id ? `<div class="ask"><p>What made it not for you? This helps tomorrow's picks.</p>
    <div class="pills">${REASONS.map(r => `<button class="pill sm" data-a="pass" data-id="${id}" data-r="${esc(r)}">${esc(r)}</button>`).join("")}</div>
    <div class="inline"><input type="text" id="why-${id}" placeholder="Or say why in your own words" aria-label="Why it's not for you"><button class="btn small ghost" data-a="pass" data-id="${id}" data-own="1">Save</button></div>
    <button class="btn link" data-a="pass" data-id="${id}" style="align-self:flex-start">Skip</button></div>` : "";
  const fmtEnd = p.end && String(p.end).slice(0,10) !== String(p.start || "").slice(0,10) && !/through|until|thru|daily|–|to /i.test(p.when || "") ? "Runs through " + new Date(String(p.end).slice(0,10) + "T12:00:00").toLocaleDateString(undefined, { month:"short", day:"numeric" }) : "";
  const chips = [S.picks.wild === p.id ? "Wild card" : "", p.isIdea ? "Idea" : "", (!p.isIdea && p.price) ? String(p.price).slice(0,24) : p.cost === "free" ? "Free" : p.cost === "paid" ? (p.isIdea ? "Costs a little" : "Paid") : "", p.isIdea ? (p.social === "social" ? "With others" : "On your own") : ""].filter(Boolean);
  return `<div class="card pick${p.isIdea ? " idea" : ""}"><h3>${esc(p.title)}</h3>${p.isIdea ? "" : `<p class="meta">${esc([p.when, fmtEnd, p.where].filter(Boolean).join(" · "))}</p>`}
  <div class="chips">${chips.map(c => `<span class="chip${/^free/i.test(c) ? " free" : ""}${c === "From your thoughts" ? " thought" : ""}">${esc(c)}</span>`).join("")}</div>
  ${S.picks.wild === p.id ? `<p class="hint">A wild card: something outside your usual. Curious?</p>` : ""}
  <div class="row"><button class="btn small" data-a="like" data-id="${id}">Save for later</button>${passing === p.id ? "" : `<button class="btn small ghost" data-a="passAsk" data-id="${id}">Not for me</button>`}${u ? `<a class="btn link" href="${esc(u)}" target="_blank" rel="noopener">Details</a>` : ""}</div>${why}</div>`; }
function picksBlock(){
  const waiting = (S.loc && !city.data && !city.error) || ideas === null;
  if (waiting) return `<p class="hint">Loading today's picks...</p>`;
  const all = todaysPicks(); const open = all.filter(e => !isAnswered(e));
  const noEvents = !S.loc ? `<p class="hint">Add your city to get events near you. Until then, here are a few ideas.</p>`
    : city.error ? `<p class="hint">Event picks aren't in ${esc(S.loc)} yet (right now they cover ${esc(CITIES.map(c => c.name).join(" and "))}). Here are a few ideas for now.</p>`
    : (city.data && city.data.sample) ? `<p class="sample">Events here are samples until the daily event job runs.</p>` : (city.data && city.data.updated ? `<p class="hint">Events updated ${esc(city.data.updated)}</p>` : "");
  const disc = discover ? `<div class="card welcome stack"><p>You said yes to something new: <b>${esc(discover)}</b>. Add it to your interests so you see more like it?</p>
    <div class="row"><button class="btn small" data-a="discYes">Add ${esc(discover)}</button><button class="btn link" data-a="discNo">Not now</button></div></div>` : "";
  return `${noEvents}${disc}
  ${open.map(pickCard).join("")}
  <div class="card done stack"><h3>${open.length ? "That's the whole list. No more scrolling." : "That's it for today. Go live."}</h3><p class="hint">New picks arrive tomorrow, shaped by your interests and what you added or passed on.</p></div>`; }
function dataBlock(){ return `<div class="stack foot"><h3>Your data</h3><p class="hint">Everything is saved only in this browser. Export a copy now and then so you never lose it.</p>
  <div class="row"><button class="btn small ghost" data-a="export">Export my data</button><label class="btn small ghost file-label">Import<input type="file" id="importFile" accept="application/json,.json"></label><button class="btn link" data-a="startOver">Start over</button></div>
  ${importMsg ? `<p class="note">${esc(importMsg)}</p>` : ""}</div>`; }
function vNow(){ return `<div class="stack-lg"><div class="stack"><h1>Spark</h1><p class="lede">Things you might like to do, whenever the time is right. Do one and it lands in My Days.</p></div>
  ${weekBlock()}
  <div class="divider" role="separator"></div>
  <div class="stack"><h2>More inspiration</h2>${locLine()}${picksBlock()}</div>
  <div class="stack"><div class="row" style="justify-content:space-between"><h3>Your interests</h3><button class="btn link" data-a="intToggle">${editInterests ? "Done" : "Edit"}</button></div>
  ${editInterests ? interestPills() : `<div class="tags">${S.interests.map(v => `<span class="tag">${esc(v)}</span>`).join("") || `<span class="hint">None yet. Tap Edit to add some.</span>`}</div>`}
  ${shownInterests().length ? `<p class="hint">From your moments, picks also lean toward: ${esc(shownInterests().slice(0, 6).map(x => x.name).join(", "))}.</p>` : ""}</div>
  ${dataBlock()}</div>`; }

/* ---------- Render ---------- */
function render(){
  const app = document.getElementById("app"), nav = document.getElementById("nav");
  document.getElementById("top").innerHTML = vTop();
  if (S.step !== "app"){ app.innerHTML = ({ welcome:vWelcome, interests:vInterests, proud:vProud })[S.step](); nav.hidden = true; return; }
  if (!TABS.some(t => t[0] === S.tab)) S.tab = "list";
  app.innerHTML = ({ list:vList, moments:vMoments, now:vNow })[S.tab]();
  nav.hidden = false;
  nav.innerHTML = `<div class="nav-in">${TABS.map(([k,l]) => `<button class="tab ${S.tab === k ? "on" : ""}" data-a="tab" data-k="${k}" ${S.tab === k ? 'aria-current="page"' : ""}><span class="tab-ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">${TAB_ICONS[k]}</svg></span>${l}</button>`).join("")}</div>`;
}
function go(step){ S.step = step; save(); render(); window.scrollTo(0,0); }
function eventById(id){ return itemById(id); }
function markAnswer(e, ans, reason){
  if (e.isIdea){ S.answered[e.id + "@" + S.picks.date] = ans; S.ideaLog = S.ideaLog || {}; S.ideaLog[e.id] = { last:todayKey(), ans, reason:reason || "" }; }
  else S.answered[e.id] = ans;
}

/* ---------- Export and import ---------- */
function exportData(){
  const blob = new Blob([JSON.stringify({ app:"living-list", version:1, exported:new Date().toISOString(), data:S }, null, 2)], { type:"application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `diya-${todayKey()}.json`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast("Exported. Keep the file somewhere safe.");
}
function importData(file){
  const r = new FileReader();
  r.onload = () => {
    try {
      const o = JSON.parse(r.result);
      if (!o || o.app !== "living-list" || !o.data) throw new Error("bad");
      S = normalize(o.data); S.example = false; if (S.step !== "app") S.step = "app";
      importMsg = ""; save(); render(); loadCity(); toast("Your data is back.");
    } catch(e) { importMsg = "That file isn't a Diya export. Choose a file made with Export my data."; render(); }
  };
  r.readAsText(file);
}

/* ---------- Events ---------- */
document.addEventListener("input", ev => {
  const t = ev.target; if (!t.id) return;
  const k = t.id.slice(0,2), e = findExp(t.id.slice(2));
  if (k === "n-" && e){ e.note = t.value; save(); }
  if (k === "t-" && e){ const v = t.value.trim(); if (v){ e.title = v; save(); } }
  if (k === "y-" && e){ const y = parseInt(t.value, 10); if (y > 1900 && y <= THIS_YEAR + 1){ e.year = y; save(); } }
  if (t.id === "words"){ S.words = t.value; save(); }
  if (t.dataset && t.dataset.mst){ const x = (S.msSuggest || []).find(y => y.id === t.dataset.mst); if (x){ x.title = t.value; save(); } }
  if (t.dataset && t.dataset.calt && cal && cal.items){ const it = cal.items.find(x => x.id === t.dataset.calt); if (it) it.title = t.value; }
  if (t.dataset && t.dataset.geo) searchCity(t.id);
});
document.addEventListener("change", ev => {
  if (ev.target.id === "importFile" && ev.target.files && ev.target.files[0]) importData(ev.target.files[0]);
  if (ev.target.id === "calFile" && ev.target.files && ev.target.files[0]) readCalendar(ev.target.files[0]);
  if (ev.target.id === "calAi"){ S.calAi = ev.target.checked; save(); }
  const c = ev.target.dataset && ev.target.dataset.cal;
  if (c && cal && cal.picked){ ev.target.checked ? cal.picked.add(c) : cal.picked.delete(c); const b = document.querySelector('[data-a="calAdd"]'); if (b) b.textContent = `Add ${cal.picked.size} to My Days`; }
});

document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-a]"); if (!b) return;
  const a = b.dataset.a, id = b.dataset.id;
  switch (a){
  case "goCal": S.welcome = false; S.tab = "moments"; save(); render(); setTimeout(() => document.getElementById("calCard")?.scrollIntoView?.({ behavior:"smooth" }), 50); break;
  case "goMoments": S.welcome = false; S.tab = "moments"; save(); render(); window.scrollTo(0,0); document.getElementById("newMoment")?.focus(); break;
  case "welcomeDone": S.welcome = false; save(); render(); break;
  case "prompt": { const box = document.getElementById("newMoment"); if (box){ box.value = ""; box.placeholder = b.dataset.t + ": what was it?"; box.focus(); } break; }
  case "discYes": if (discover && !S.interests.includes(discover)) S.interests.push(discover); toast(`Added ${discover} to your interests`); discover = ""; save(); render(); break;
  case "discNo": discover = ""; render(); break;
  case "msFind": findMilestones(); break;
  case "msAdd": { const x = (S.msSuggest || []).find(y => y.id === id); if (!x || !x.title.trim()) break;
    addMoment(x.title.trim(), { list:true, year:null, note:x.from && x.from.length ? "From: " + x.from.slice(0, 4).join("; ") : "" });
    S.msSuggest = S.msSuggest.filter(y => y !== x); save(); render(); toast("Added to My Life"); break; }
  case "msNo": msAsk = id; render(); break;
  case "msPass": { const x = (S.msSuggest || []).find(y => y.id === id); if (!x) break;
    S.msPassed = [...(S.msPassed || []), { title:x.title, reason:b.dataset.r || "" }].slice(-60); S.msSuggest = S.msSuggest.filter(y => y !== x); msAsk = ""; save(); render(); break; }
  case "storyGo": S.aiOk = true; save(); writeStory(); break;
  case "storyEdit": storyEdit = true; render(); document.getElementById("storyText")?.focus(); break;
  case "storyCancel": storyEdit = false; render(); break;
  case "storySave": { const v = (document.getElementById("storyText")?.value || "").trim(); if (v && S.story){ S.story.text = v; S.story.edited = true; save(); toast("Saved. It's yours now."); } storyEdit = false; render(); break; }
  case "storyStyle": S.storyStyle = S.storyStyle === "plain" ? "strengths" : "plain"; save(); storyRun = { loading:false, error:"" }; writeStory(); break;
  case "storyRetry": if (S.story) S.story.edited = false; storyRun = { loading:false, error:"" }; writeStory(); break;
  case "calCancel": cal = null; render(); break;
  case "calAdd": { if (!cal || !cal.items) break; let n = 0;
    cal.items.filter(x => cal.picked.has(x.id) && x.title.trim()).forEach(x => { const e = addMoment(x.title, { year:x.date.getFullYear(), note:[(x.series ? "Started " : "") + x.date.toLocaleDateString(undefined, { month:"long", day:"numeric" }) + (x.series && x.sessions ? `, ${x.sessions} sessions` + (x.until ? " through " + new Date(x.until).toLocaleDateString(undefined, { month:"long" }) : "") : ""), x.where].filter(Boolean).join(", ") }); if (e) n++; });
    cal = null; save(); render(); window.scrollTo(0,0); toast(`Added ${n} ${n === 1 ? "moment" : "moments"}. Star the ones that matter most to add them to My Life.`); if (AI_URL && S.aiOk) setTimeout(writeStory, 0); break; }
  case "pickCity": pickCity(b.dataset.box, +b.dataset.i); break;
  case "begin": S.name = val("name").trim(); if (!readCity("loc")) break; S.example = false; city = { slug:"", data:null, error:"" }; go("interests"); break;
  case "example": loadExample(); break;
  case "back": { const i = STEPS.indexOf(S.step); go(STEPS[Math.max(0, i - 1)]); break; }
  case "next": { const i = STEPS.indexOf(S.step); go(STEPS[i + 1]); break; }
  case "toggleWhy": { const e = findExp(id); if (e){ const v = b.dataset.v, w = e.why || []; e.why = w.includes(v) ? w.filter(x => x !== v) : [...w, v]; } save(); render(); break; }
  case "setSize": { const e = findExp(id); if (e){ const v = b.dataset.v; e.size = e.size === v ? "" : v; } save(); render(); break; }
  case "toggleInt": { const v = b.dataset.v; S.interests = S.interests.includes(v) ? S.interests.filter(x => x !== v) : [...S.interests, v]; S.picks = { date:"", ids:[] }; save(); render(); break; }
  case "addInt": { const v = val("ownInt").trim(); if (v && !S.interests.includes(v)) S.interests.push(v); S.picks = { date:"", ids:[] }; save(); render(); break; }
  case "intToggle": editInterests = !editInterests; render(); break;
  case "idea": { const e = addMoment(b.dataset.t, { list:true, year:null }); if (S.step === "app" && e){ editing.add(e.id); save(); render(); document.getElementById("n-" + e.id)?.focus(); toast("Added. Make it yours with a few details."); } else { save(); render(); } break; }
  case "addProud": addMoment(val("ownProud"), { list:true, year:null }); save(); render(); break;
  case "finish": { const w = val("words").trim(); if (w){ splitWords(w).forEach(t => addMoment(t, { list:true, year:null })); S.words = ""; } S.step = "app"; S.tab = "list"; S.welcome = true; save(); render(); loadCity(); window.scrollTo(0,0); break; }
  case "tab": S.tab = b.dataset.k; if (S.tab !== "moments") cal = null; editLoc = false; editInterests = false; passing = null; editing.clear(); save(); render(); window.scrollTo(0,0); if (S.tab === "now") loadCity(); break;
  case "addTodo": { const t = val("newTodo").trim(); if (!t || thinking) break; if (listening){ try { listening.stop(); } catch(e) {} listening = null; } addThought(t); break; }
  case "ideas": { const t = S.todos.find(x => x.id === id); if (t) ideasFor(t); break; }
  case "ideaSave": { const t = S.todos.find(x => x.id === id); const x = t && t.ideas && t.ideas[+b.dataset.k]; if (!x) break;
    S.todos.push({ id:uid(), title:x.title, when:x.when || "", where:"", url:x.url || "", done:false, added:todayKey() }); t.ideas = t.ideas.filter(y => y !== x); save(); render(); toast("Saved to your list"); break; }
  case "shorten": { const t = S.todos.find(x => x.id === id); if (!t || thinking) break; thinking = true; render(); shorten(t.title).then(r => { thinking = false; if (r.short){ t.said = t.title; t.title = r.short; save(); toast("Shortened."); } else toast(`Couldn't shorten it just now (${r.why}).`); render(); }); break; }
  case "mic": { if (listening){ try { listening.stop(); } catch(e) {} } else startListening(); break; }
  case "todo": { const t = S.todos.find(x => x.id === id); if (!t) break; t.done = !t.done;
    if (t.done){ const e = addMoment(t.title, { note:[t.when, t.where].filter(Boolean).join(", ") }); t.momentId = e && e.id; toast("Done. Saved to your moments."); }
    else if (t.momentId){ const e = findExp(t.momentId); if (e && e.listStatus !== "confirmed") S.exp = S.exp.filter(x => x !== e); t.momentId = null; }
    save(); render(); break; }
  case "todoDel": S.todos = S.todos.filter(x => x.id !== id); save(); render(); break;
  case "addMoment": { const e = addMoment(val("newMoment")); if (e) toast("Saved to this year"); save(); render(); break; }
  case "star": { const e = findExp(id); if (e){ e.listStatus = e.listStatus === "confirmed" ? "none" : "confirmed"; toast(e.listStatus === "confirmed" ? "Added to My Life" : "Taken off My Life. It's still in My Days."); } save(); render(); break; }
  case "remove": { const e = findExp(id); if (e){ e.listStatus = "removed"; editing.delete(e.id); } save(); render(); toast("Removed"); break; }
  case "unlist": { const e = findExp(id); if (!e) break;
    if (S.step !== "app") S.exp = S.exp.filter(x => x !== e);
    else if (e.year){ e.listStatus = "none"; toast("Taken off My Life. It's still in My Days."); }
    else { e.listStatus = "removed"; toast("Taken off My Life."); }
    save(); render(); break; }
  case "addList": { const e = addMoment(val("newList"), { list:true, year:null }); if (e){ editing.add(e.id); toast("Added to My Life"); } save(); render(); break; }
  case "moreIdeas": showAllIdeas = !showAllIdeas; render(); break;
  case "editOpen": editing.add(id); render(); document.getElementById("t-" + id)?.focus(); break;
  case "editDone": editing.delete(id); save(); render(); break;
  case "locOpen": editLoc = !editLoc; render(); document.getElementById("locEdit")?.focus(); break;
  case "locSave": { if (readCity("locEdit")){ S.picks = { date:"", ids:[] }; editLoc = false; city = { slug:"", data:null, error:"" }; save(); render(); loadCity(); } break; }
  case "like": { const e = eventById(id); if (!e) break; markAnswer(e, "liked");
    if (S.picks.wild === id){ S.wild = S.wild || { shown:0, liked:0, passed:0 }; S.wild.liked++; const t = INTERESTS.find(i => lc(e.tags).includes(i.toLowerCase())); if (t && !S.interests.includes(t)) discover = t; } signal(e, "liked"); S.todos.push({ id:uid(), title:e.title, when:e.when || "", where:e.where || "", done:false }); save(); render(); toast("Saved to your list at the top"); break; }
  case "passAsk": passing = id; render(); break;
  case "pass": { const e = eventById(id); if (!e) break; if (S.picks.wild === id && S.wild) S.wild.passed++; const reason = b.dataset.own ? val("why-" + id).trim() : (b.dataset.r || ""); markAnswer(e, "passed", reason); signal(e, "passed", reason); passing = null; save(); render(); toast("Noted. You'll see less like this."); break; }
  case "export": exportData(); break;
  case "startOver": confirmReset = true; render(); window.scrollTo(0,0); break;
  case "resetNo": confirmReset = false; render(); break;
  case "resetYes": confirmReset = false; editLoc = false; editing.clear(); S = fresh(); save(); render(); window.scrollTo(0,0); break;
  }
});
document.addEventListener("keydown", e => {
  if (e.target.dataset && e.target.dataset.geo){
    const id = e.target.id, rs = geo.results[id] || [], list = document.getElementById(id + "-list"), open = list && !list.hidden && rs.length;
    if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")){ e.preventDefault(); const n = rs.length, cur = geo.active[id] ?? -1; geo.active[id] = e.key === "ArrowDown" ? (cur + 1) % n : (cur - 1 + n) % n; showList(id); return; }
    if (open && e.key === "Enter" && (geo.active[id] ?? -1) >= 0){ e.preventDefault(); pickCity(id, geo.active[id]); return; }
    if (e.key === "Escape" && list){ list.hidden = true; return; }
  }
  const m = { ownInt:"addInt", ownProud:"addProud", newTodo:"addTodo", newMoment:"addMoment", newList:"addList", locEdit:"locSave" }[e.target.id];
  if (e.key === "Enter" && m){ e.preventDefault(); document.querySelector(`[data-a="${m}"]`)?.click(); }
});

render();
if (S.step === "app") loadCity();
}
