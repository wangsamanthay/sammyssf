import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";

const client = new Anthropic();

const now = new Date();
const weekStart = new Date(now);
weekStart.setDate(now.getDate() - now.getDay() + 5);
const weekEnd = new Date(weekStart);
weekEnd.setDate(weekStart.getDate() + 6);
const fmt = (d) => d.toLocaleDateString("en-US", { month: "long", day: "numeric" });
const dateRange = `${fmt(weekStart)} - ${fmt(weekEnd)}, ${weekEnd.getFullYear()}`;
const issueNum = Math.ceil((now - new Date("2026-07-25")) / (7 * 24 * 60 * 60 * 1000)) + 1;

console.log(`\n🎯 Generating data for Sammy's SF - ${dateRange} (Issue #${issueNum})\n`);

// CHECK FOR SCOUT DATA (from Monday night scout)
let allResearch;
let heroPick = parseInt(process.env.HERO_PICK || "1", 10);
if (isNaN(heroPick) || heroPick < 1 || heroPick > 5) {
  console.log(`⚠️  Invalid HERO_PICK "${process.env.HERO_PICK}", defaulting to 1`);
  heroPick = 1;
}
let heroEventName = null;
let useScout = false;

if (fs.existsSync("scout.json")) {
  try {
    console.log("📋 Found scout.json from Monday scout\n");
    const scout = JSON.parse(fs.readFileSync("scout.json", "utf-8"));
    if (scout.research && scout.research.length > 100) {
      allResearch = scout.research;
      useScout = true;
      if (scout.top5 && scout.top5.length > 0) {
        const pickIndex = Math.min(heroPick, scout.top5.length) - 1;
        heroEventName = scout.top5[pickIndex].name;
        console.log(`🏆 Hero pick #${heroPick}: ${heroEventName}\n`);
      }
    } else {
      console.log("⚠️  scout.json has no/empty research, doing fresh research...\n");
    }
  } catch (err) {
    console.log(`⚠️  scout.json is corrupted (${err.message}), doing fresh research...\n`);
  }
}

if (!useScout) {
  console.log("🔍 No scout.json found, doing fresh research...\n");

  // FRESH RESEARCH (same as scout.mjs)
  async function searchBatch(label, prompt) {
    console.log(`🔍 ${label}...`);
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const r = await client.messages.create({
          model: "claude-sonnet-4-6",
          max_tokens: 3000,
          tools: [{ type: "web_search_20250305", name: "web_search" }],
          messages: [{ role: "user", content: prompt }]
        });
        const text = r.content.filter(b => b.type === "text").map(b => b.text).join("\n");
        console.log(`  ✅ Got ${text.length} chars\n`);
        return text;
      } catch (err) {
        console.error(`  ⚠️  Attempt ${attempt}/3 failed: ${err.message}`);
        if (attempt === 3) { console.error(`  ❌ ${label} failed after 3 attempts`); return ""; }
        await new Promise(r => setTimeout(r, 5000 * attempt));
      }
    }
  }

  const r1 = await searchBatch("Concerts & music",
    `Search for San Francisco concerts and live music for the week of ${dateRange}. Do 4-5 searches:
    - General SF concerts this week
    - Stern Grove concert schedule
    - Fillmore, Independent, Warfield, Great American Music Hall, Bottom of the Hill, Rickshaw Stop, The Chapel, August Hall shows
    - Chase Center and Davies Symphony Hall events
    - Greek Theatre Berkeley
    For each: name, venue, date/time, price, 2-sentence description.`);

  const r2 = await searchBatch("Food, bars & events",
    `Search for San Francisco food, restaurants, bars, and events for the week of ${dateRange}. Do 4-5 searches:
    - site:sf.eater.com new restaurant openings
    - site:theinfatuation.com san-francisco restaurants
    - site:sfchronicle.com new restaurant bar San Francisco
    - San Francisco newly opened restaurants Yelp Google Maps
    - site:dothebay.com events this week OR site:sf.funcheap.com free events OR site:lu.ma San Francisco events
    Also search for major San Francisco festivals and citywide events happening this week (Fleet Week, Outside Lands, Hardly Strictly Bluegrass, Bay to Breakers, Pride, Carnaval, Folsom, Litquake, etc.)
    For each: name, location, date, price, 1-2 sentences.`);

  const r3 = await searchBatch("Sports & arts",
    `Search for San Francisco sports and arts for the week of ${dateRange}. Do 4-5 searches:
    - SF Giants schedule this week (home games at Oracle Park) + Golden State Warriors NBA + Golden State Valkyries WNBA + Oakland Ballers
    - SFMOMA, de Young, Asian Art Museum, Minnesota Street Project, Southern Exposure, Exploratorium After Dark exhibitions
    - San Francisco comedy shows Cobb's Comedy Club Punch Line Doc's Lab
    - San Francisco theater shows SF Playhouse ACT Club Fugazi + immersive art pop-up installations
    - City Lights Booksmith Green Apple book readings poetry this week
    For each: name, venue, date/time, price, 1-2 sentences.`);

  const r4 = await searchBatch("Singles & nightlife",
    `Search for San Francisco singles events and nightlife for the week of ${dateRange}. Do 4-5 searches:
    - site:eventbrite.com San Francisco singles mixer speed dating
    - San Francisco social sports leagues running clubs meetups
    - site:ra.co San Francisco DJ events electronic music
    - San Francisco EDM events 19hz.info The Midway Public Works Audio SF 1015 Folsom Halcyon Temple Nightclub
    For each: name, venue, date/time, price, 1-2 sentences.`);

  const r5 = await searchBatch("Partiful SF events",
    `Search for San Francisco events on Partiful for the week of ${dateRange}. Do 2-3 searches:
    - site:partiful.com san francisco events
    - site:partiful.com explore sf
    - partiful SF pop-up market mixer party this week
    Look for: pop-ups, markets, mixers, parties, art events, community gatherings, holiday events.
    For each: name, date/time, location, description, price if listed.`);


  allResearch = `CONCERTS & MUSIC:\n${r1}\n\nFOOD & EVENTS:\n${r2}\n\nSPORTS & ARTS:\n${r3}\n\nSINGLES & NIGHTLIFE:\n${r4}\n\nPARTIFUL SF EVENTS:\n${r5}`;
}

console.log(`📝 Total research: ${allResearch.length} chars. Generating JSON...\n`);

// BUILD HERO INSTRUCTION
const heroInstruction = heroEventName
  ? `\n- HERO OVERRIDE: The event "${heroEventName}" MUST be the first pick with "hero":true and the highest score. This was Sammy's personal pick.`
  : "";

// GENERATE JSON
let gen;
try {
  gen = await client.messages.create({
  model: "claude-sonnet-4-6",
  max_tokens: 14000,
  messages: [{
    role: "user",
    content: `Generate content for "Sammy's SF" weekly guide.

VOICE GUIDE:
You are Sammy, writing a weekly SF events guide for friends. Your tone is bright, bubbly, and enthusiastic, like texting a friend about plans you are excited about. You also have specific taste and real opinions, so back up the excitement with concrete details about WHY something is worth going to.

BANNED PHRASES (do not use any of these, ever):
- "genuinely" or "is genuinely"
- "honestly" or "you honestly"
- "one of the most" or "one of those"
- "do not sleep on this"
- "you will be talking about this for years"
- "is the perfect room/venue/pairing"
- "this is the kind of"
- "in the best possible way"
- "hits different"
- "full stop"
- "bucket-list"
- "reminds you why you live here"
- "from the first note"
- "a full sensory experience"
- "where the night takes you"
- "peak [X] energy"
- "clear your Sunday/morning"
- "zero dollars, maximum vibes"
- "the most purely"

WRITING RULES:
- Say WHAT makes each event specific and interesting, not just that it IS interesting
- Name a concrete detail: the opener, the food vendor, the view from the venue, the setlist theme
- Vary your sentence structure. Not every description should end with a command ("go", "grab tickets", "do not miss")
- The editorialHook must NOT mention fog, holiday lights, or the city being magical/cozy/packed. Find a different angle each week: a specific smell, a neighborhood, a news story, a seasonal shift, a weird coincidence about this week
- Each event description should feel like it was written from scratch, not assembled from a template

RESEARCH:
${allResearch}

Return ONLY valid JSON. No markdown fences. Structure:
{
  "dateRange": "${dateRange}",
  "issue": "${String(issueNum).padStart(2,'0')}",
  "editorialHook": "One atmospheric sentence about the vibe in SF this week. Warm, inviting, short.",
  "picks": [
    {"t":"Event name","w":"Day Mon DD · Time","d":"2-3 fun sentences","cats":"music","price":"free","badge":"Free","tags":["Free","Music"],"hero":true,"score":11}
  ],
  "ongoing": [{"t":"Name","d":"One line"}],
  "eats": {
    "new": [{"type":"Cuisine · Hood","name":"Place","d":"One line","price":"$$ · $30/pp"}],
    "classic": [{"type":"Cuisine · Hood","name":"Place","d":"One line","price":"$$ · $30/pp"}]
  },
  "bars": [{"type":"Style · Hood","name":"Bar","d":"One line","price":"$ · $12/drink"}],
  "sports": [{"section":"⚾ Team · Venue","games":[{"teams":"vs Team","detail":"Info","when":"Day\\nTime","price":"$25"}],"note":"Optional"}],
  "concerts": [{"t":"Artist","w":"Day · Time","d":"2-3 sentences","venue":"Venue · Price","tags":["Genre"],"hi":false}],
  "concertsOngoing": [{"t":"Name","d":"One line"}],
  "singles": [{"t":"Event","w":"Day · Time","d":"2-3 sentences","tags":["Type"],"badge":"$$ · ~$30","link":"https://...","linkText":"Tickets"}],
  "singlesOngoing": [{"t":"Name","d":"One line"}],
  "playbooks": {
    "date": [{"tier":"free","badge":"The Free One","est":"$0","title":"Plan","tagline":"Line","steps":[{"time":"6pm","title":"Step","detail":"Detail"}]}],
    "solo": [same format, 3 plans],
    "birthday": [same format, 3 plans],
    "friends": [same format, 3 plans],
    "parents": [same format, 3 plans]
  }
}

RULES:
- picks: 10-14 items sorted by score. First item must have "hero":true
- SCORING: one-night-only=5, weekend=4, opening week=3, ongoing=0 | new opening=4, selling out=3, notable venue=2 | iconic location=2 | free=2, deal=1
- MAJOR FESTIVAL BONUS: If it's a major annual SF event (Fleet Week, Outside Lands, Hardly Strictly Bluegrass, Bay to Breakers, Pride, Carnaval, Chinese New Year Parade, Folsom Street Fair, etc.) add +3 points${heroInstruction}
- editorialHook: one evocative sentence about SF this week (weather, mood, season). Keep it warm and short.
- DIVERSITY: must include 1 music, 1 food, 1 free, 1 cultural, 1 outdoors
- eats.new: 4-6, eats.classic: 4-6, bars: 6-8, concerts: 6-10, singles: 4-6
- Each playbook: exactly 3 plans (free/$$/$$$ tiers), 3-5 steps each using THIS WEEK's events
- cats from: music,shows,food,nightlife,active,sports. price from: free,$,$$,$$$
- Use ONLY real events from the research. Never invent events.
- NEVER use em dashes (—) or en dashes (–) anywhere. Use commas, periods, or hyphens instead.`
  }]
  });
} catch (err) {
  console.error(`❌ JSON generation API call failed: ${err.message}`);
  console.error("Keeping existing data.json");
  process.exit(1);
}

let raw = gen.content.filter(b => b.type === "text").map(b => b.text).join("\n")
  .replace(/^```json?\n?/, "").replace(/\n?```$/, "").trim();

let data;

function cleanJson(str) {
  str = str.replace(/,\s*}/g, '}').replace(/,\s*]/g, ']');
  str = str.replace(/\t/g, ' ');
  const openQuotes = (str.match(/"/g) || []).length;
  if (openQuotes % 2 !== 0) str += '"';
  const openBrackets = (str.match(/\[/g) || []).length - (str.match(/\]/g) || []).length;
  const openBraces = (str.match(/\{/g) || []).length - (str.match(/\}/g) || []).length;
  for (let i = 0; i < openBrackets; i++) str += ']';
  for (let i = 0; i < openBraces; i++) str += '}';
  str = str.replace(/,\s*}/g, '}').replace(/,\s*]/g, ']');
  return str;
}

try {
  data = JSON.parse(cleanJson(raw));
  console.log("✅ JSON parsed successfully");
} catch(e) {
  console.error("❌ JSON parse failed:", e.message);
  const posMatch = e.message.match(/position (\d+)/);
  if (posMatch) {
    const pos = parseInt(posMatch[1]);
    console.log("🔧 Problem near:", raw.substring(Math.max(0, pos - 40), pos + 40));
    let fixed = raw.substring(0, pos) + raw.substring(pos + 1);
    try {
      data = JSON.parse(cleanJson(fixed));
      console.log("✅ Fixed by removing bad character");
    } catch(e2) {
      try {
        let lastGood = raw.lastIndexOf('}]', pos);
        if (lastGood < 0) lastGood = raw.lastIndexOf('},', pos);
        if (lastGood > 0) {
          data = JSON.parse(cleanJson(raw.substring(0, lastGood + 2)));
          console.log("✅ Parsed truncated JSON");
        } else { throw e2; }
      } catch(e3) {
        console.error("❌ All fixes failed. Keeping existing data.json");
        process.exit(1);
      }
    }
  } else {
    console.error("❌ Keeping existing data.json");
    process.exit(1);
  }
}

// SAFETY CHECK
const picks = data.picks || [];
if (picks.length < 3 || (picks[0] && picks[0].t && picks[0].t.includes("No research"))) {
  console.error("❌ Generated content looks empty or placeholder. Keeping existing data.json");
  process.exit(1);
}

// ENFORCE HERO PICK (don't trust Claude to follow the prompt)
if (heroEventName && picks.length > 0) {
  // Clear any existing hero flags
  picks.forEach(p => { p.hero = false; });

  // Find the picked event (fuzzy match on name)
  const heroLower = heroEventName.toLowerCase();
  let heroIdx = picks.findIndex(p => p.t && p.t.toLowerCase().includes(heroLower));
  if (heroIdx < 0) {
    // Try matching first few words
    const firstWords = heroLower.split(/\s+/).slice(0, 3).join(" ");
    heroIdx = picks.findIndex(p => p.t && p.t.toLowerCase().includes(firstWords));
  }

  if (heroIdx > 0) {
    // Move it to position 0
    const [heroPick] = picks.splice(heroIdx, 1);
    heroPick.hero = true;
    picks.unshift(heroPick);
    console.log(`🏆 Enforced hero: "${heroPick.t}" moved to #1`);
  } else if (heroIdx === 0) {
    picks[0].hero = true;
    console.log(`🏆 Hero already at #1: "${picks[0].t}"`);
  } else {
    // Event not found in picks at all — just make #1 the hero
    picks[0].hero = true;
    console.log(`⚠️  Hero "${heroEventName}" not found in picks, defaulting #1: "${picks[0].t}"`);
  }
  data.picks = picks;
} else if (heroPick > 1 && picks.length >= heroPick) {
  // No heroEventName but a pick number was specified -- reorder by index
  picks.forEach(p => { p.hero = false; });
  const [picked] = picks.splice(heroPick - 1, 1);
  picked.hero = true;
  picks.unshift(picked);
  data.picks = picks;
  console.log(`Hero pick #${heroPick}: "${picked.t}" moved to #1`);
} else if (picks.length > 0) {
  // No hero override -- make sure #1 has hero flag
  picks.forEach(p => { p.hero = false; });
  picks[0].hero = true;
}


// AUTO-FIND HERO IMAGE via web search
if (data.picks && data.picks[0]) {
  const heroTitle = data.picks[0].t;
  const heroWhen = data.picks[0].w || "";
  console.log(`\n🖼️  Searching for promotional image: "${heroTitle}"...`);
  try {
    const imgSearch = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1500,
      tools: [{ type: "web_search_20250305", name: "web_search" }],
      messages: [{
        role: "user",
        content: `Find a high-quality promotional image for this San Francisco event: "${heroTitle}" (${heroWhen}).

Search for this event on:
1. The event's official website
2. The venue's website
3. Eventbrite, TodayTix, or other ticketing sites

Look for:
- og:image meta tags on event pages
- Large hero/banner images on event or venue pages
- Event poster or flyer images

Return ONLY a single direct image URL (must start with https://).

The URL should point to an actual image file or image CDN (e.g. ending in .jpg, .jpeg, .png, .webp, or from domains like images.ctfassets.net, img.evbuc.com, cdn.eventbrite.com, images.squarespace-cdn.com).

If you cannot find a suitable promotional image, return exactly the word: NONE

Do NOT return:
- Placeholder or "coming soon" images
- Tiny thumbnails or icons (under 200px)
- Generic stock photos
- Logo-only images
- URLs that are not direct image links`
      }]
    });

    // Extract text from response
    const imgText = imgSearch.content
      .filter(b => b.type === "text")
      .map(b => b.text)
      .join("\n")
      .trim();

    // Find a URL in the response
    const urlMatch = imgText.match(/https?:\/\/[^\s"'<>\)]+\.(jpg|jpeg|png|webp|gif)/i)
      || imgText.match(/https?:\/\/[^\s"'<>\)]*(?:images\.ctfassets|img\.evbuc|cdn\.eventbrite|squarespace-cdn|imgix|cloudinary|akamaized)[^\s"'<>\)]*/i);

    if (urlMatch && urlMatch[0] && !imgText.includes("NONE")) {
      data.picks[0].img = urlMatch[0];
      console.log(`✅ Found hero image: ${urlMatch[0].substring(0, 100)}...`);
    } else {
      console.log("⏭️  No suitable image found, card will use full-width text layout");
    }
  } catch (err) {
    console.error(`⚠️  Image search failed: ${err.message}`);
    console.log("⏭️  Continuing without image");
  }
}


// FIX DAY-OF-WEEK LABELS (the AI sometimes gets them wrong)
function fixDays(str) {
  if (!str || typeof str !== "string") return str;
  const months = { Jan:0, Feb:1, Mar:2, Apr:3, May:4, Jun:5, Jul:6, Aug:7, Sep:8, Oct:9, Nov:10, Dec:11 };
  const dayNames = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  return str.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\b/g,
    (match, claimedDay, mon, dd) => {
      const m = months[mon];
      if (m === undefined) return match;
      const d = new Date(weekEnd.getFullYear(), m, parseInt(dd));
      if (isNaN(d.getTime())) return match;
      const correct = dayNames[d.getDay()];
      if (correct !== claimedDay) {
        console.log(`  \u{1f4c5} Fixed: ${claimedDay} ${mon} ${dd} \u{2192} ${correct} ${mon} ${dd}`);
      }
      return `${correct} ${mon} ${dd}`;
    });
}

function fixDaysInObject(obj) {
  if (typeof obj === "string") return fixDays(obj);
  if (Array.isArray(obj)) return obj.map(fixDaysInObject);
  if (obj && typeof obj === "object") {
    for (const key of Object.keys(obj)) {
      obj[key] = fixDaysInObject(obj[key]);
    }
  }
  return obj;
}

console.log("\u{1f4c5} Checking day-of-week labels...");
data = fixDaysInObject(data);

// DATE RANGE VALIDATION - remove events with dates outside this week
function validateDateRange(items, start, end) {
  const months = { Jan:0, Feb:1, Mar:2, Apr:3, May:4, Jun:5, Jul:6, Aug:7, Sep:8, Oct:9, Nov:10, Dec:11 };
  const year = end.getFullYear();
  const removed = [];
  const valid = items.filter(p => {
    if (!p.w && !p.when) return true;
    const dateStr = p.w || p.when || "";
    const dateMatches = [...dateStr.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\b/g)];
    if (dateMatches.length === 0) return true;
    let inRange = false;
    for (const m of dateMatches) {
      const mon = months[m[1]];
      const day = parseInt(m[2]);
      const eventDate = new Date(year, mon, day);
      // 1-day buffer on each side
      const bufStart = new Date(start); bufStart.setDate(bufStart.getDate() - 1);
      const bufEnd = new Date(end); bufEnd.setDate(bufEnd.getDate() + 1);
      if (eventDate >= bufStart && eventDate <= bufEnd) inRange = true;
    }
    if (!inRange) {
      removed.push(p.t || p.teams || "unknown");
      return false;
    }
    return true;
  });
  return { valid, removed };
}

console.log("\u{1f4c5} Validating event dates are within " + dateRange + "...");
{
  const { valid, removed } = validateDateRange(data.picks || [], weekStart, weekEnd);
  if (removed.length > 0) {
    console.log("  \u26a0\ufe0f  Removed " + removed.length + " picks with out-of-range dates:");
    removed.forEach(t => console.log("    - " + t));
    data.picks = valid;
    // Re-assign hero if it was removed
    if (data.picks.length > 0 && !data.picks.some(p => p.hero)) {
      data.picks[0].hero = true;
      console.log("  \u{1f451} New hero: " + data.picks[0].t);
    }
  } else {
    console.log("  \u2705 All pick dates in range");
  }
}
// Also validate concerts
if (data.concerts) {
  const { valid, removed } = validateDateRange(data.concerts, weekStart, weekEnd);
  if (removed.length > 0) {
    console.log("  \u26a0\ufe0f  Removed " + removed.length + " concerts with out-of-range dates");
    data.concerts = valid;
  }
}
// Validate sports game dates
if (data.sports) {
  for (const section of data.sports) {
    if (section.games) {
      const { valid, removed } = validateDateRange(section.games, weekStart, weekEnd);
      if (removed.length > 0) {
        console.log("  \u26a0\ufe0f  Removed " + removed.length + " sports games with out-of-range dates from " + section.section);
        section.games = valid;
      }
    }
  }
  // Remove empty sports sections
  data.sports = data.sports.filter(s => !s.games || s.games.length > 0);
}


// STRIP EM DASHES AND EN DASHES (use commas/hyphens instead)
function stripDashes(obj) {
  if (typeof obj === "string") return obj.replace(/—/g, ", ").replace(/–/g, "-");
  if (Array.isArray(obj)) return obj.map(stripDashes);
  if (obj && typeof obj === "object") {
    for (const key of Object.keys(obj)) {
      obj[key] = stripDashes(obj[key]);
    }
  }
  return obj;
}
console.log("✏️  Removing em/en dashes...");
data = stripDashes(data);


fs.writeFileSync("data.json", JSON.stringify(data, null, 2));
console.log(`✅ data.json written (${(Buffer.byteLength(JSON.stringify(data)) / 1024).toFixed(1)} KB)`);
console.log(`📊 ${picks.length} picks, Issue #${issueNum}\n`);

// Newsletter (only if key exists)
const bk = process.env.BUTTONDOWN_API_KEY;
if (bk) {
  console.log("📧 Sending newsletter...\n");
  const nr = await client.messages.create({
    model: "claude-sonnet-4-6", max_tokens: 3000,
    messages: [{ role: "user", content: `Generate an email newsletter for "Sammy's SF" using this event data. Output ONLY the HTML body, no markdown fences.

VOICE & STYLE (match this exactly, this is critical):
- You are Sammy, writing to a friend. Bright, bubbly, and enthusiastic, but with specific taste and real opinions. Back up the excitement with concrete details about WHY something is worth going to.
- Start with "Hey friend!" and a punchy 2-sentence hook. The hook should NOT mention fog, lights, cozy vibes, or the city being magical. Find a specific, surprising angle about THIS week.
- Do NOT use these words/phrases: genuinely, honestly, one of the most, one of those, do not sleep on, hits different, full stop, peak energy, bucket-list, for years, the perfect room, zero dollars maximum vibes, reminds you why you live here, in the best possible way, a full sensory experience, this is the kind of, the most purely
- Short punchy sentences mixed with longer ones. Use <em> tags for emphasis.
- For each event, name one SPECIFIC detail that makes it worth going (not just that it is good)
- Vary your closers. Not every description should end with "go" or "do not miss" or "grab tickets"
- CRITICAL: NEVER use em dashes anywhere in the output. Not a single one. Use periods, commas, semicolons, or "and" instead. Use hyphens only in date ranges like "Oct 2-4".

Use this structure:
<div style="max-width:520px;margin:0 auto;font-family:Arial,sans-serif;">
  <div style="background:linear-gradient(135deg,#C4724A 0%,#B85A6A 50%,#5A7A9A 100%);padding:28px 24px;text-align:center;border-radius:12px 12px 0 0;">
    <div style="font-size:10px;letter-spacing:3px;text-transform:uppercase;color:rgba(255,255,255,0.7);">WEEKLY PICKS FROM YOUR BFF SAMMY</div>
    <div style="font-size:28px;color:#fff;font-family:Georgia,serif;">Sammy's <em>SF</em></div>
    <div style="font-size:13px;color:rgba(255,255,255,0.5);">${dateRange}</div>
  </div>
  <div style="background:#fff;padding:24px;border:1px solid #eee;border-radius:0 0 12px 12px;">
    STRUCTURE (follow this exactly):

    1. INTRO: 2 fun sentences about this week. No em dashes.

    2. THIS WEEK'S PICKS: Top 5-6 events. For each:
    <div style="margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;">
        <strong style="font-size:14px;color:#333;">Event Name</strong>
        <span style="font-size:10px;color:#C4724A;">PRICE</span>
      </div>
      <div style="font-size:13px;color:#666;margin-top:2px;">Day Date · Time. One line description.</div>
    </div>
    LINK RULES (critical):
    - ONLY link to stable, well-known venue or festival homepages (e.g. thefillmore.com, fleetweeksf.org, exploratorium.edu, chasecenter.com)
    - NEVER link to specific event pages, Eventbrite listings, or ticket URLs. Those break.
    - If an event has a clear, major venue or festival homepage, add: <div style="margin-top:4px;"><a href="VENUE_HOMEPAGE" style="font-size:12px;color:#C4724A;text-decoration:none;font-weight:bold;">Visit venue →</a></div>
    - If there's no obvious stable homepage (pop-ups, block parties, small bars, meetups), just skip the link entirely. No link is better than a broken link.

    3. PLAYBOOK OF THE WEEK: Pick the best date night or solo date plan from the playbooks data. Format:
    <div style="font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#999;border-bottom:1px solid #eee;padding-bottom:6px;margin:20px 0 12px;">PLAYBOOK OF THE WEEK</div>
    <div style="background:#f8f6f4;border-radius:8px;padding:12px 14px;">
      <strong style="font-size:14px;color:#333;">Plan Title · ~$X for two</strong>
      <div style="font-size:13px;color:#666;line-height:1.6;margin-top:4px;">
        Time: Step one<br>Time: Step two<br>Time: Step three
      </div>
      <div style="margin-top:8px;"><a href="https://sammyssf-1.vercel.app" style="font-size:12px;color:#C4724A;text-decoration:none;font-weight:bold;">See all 5 playbooks on the site →</a></div>
    </div>

    4. CTA BUTTON:
    <div style="text-align:center;margin:24px 0 8px;">
      <a href="https://sammyssf-1.vercel.app" style="display:inline-block;background:linear-gradient(135deg,#C4724A,#B85A6A);color:#fff;font-size:13px;font-weight:bold;padding:10px 28px;border-radius:100px;text-decoration:none;">See the full guide →</a>
    </div>

    5. FORWARD NUDGE + SIGN-OFF:
    <div style="text-align:center;margin-top:20px;padding-top:16px;border-top:1px solid #eee;">
      <div style="font-size:13px;color:#666;margin-bottom:12px;">Know someone who needs plans this weekend? <a href="mailto:?subject=Check out Sammy's SF&body=Weekly SF event guide: https://sammyssf-1.vercel.app" style="color:#C4724A;font-weight:bold;text-decoration:none;">Forward this →</a></div>
      <div style="font-family:Georgia,serif;font-size:15px;color:#333;">See you out there.</div>
      <div style="font-size:11px;color:#999;margin-top:4px;">Sammy's SF · ${dateRange}</div>
    </div>
  </div>
</div>

REMEMBER: Zero em dashes anywhere in the output. Not a single one.

Data: ${JSON.stringify(data).substring(0,5000)}` }]
  });
  let body = nr.content.filter(b=>b.type==="text").map(b=>b.text).join("\n").replace(/^```html?\n?/,"").replace(/\n?```$/,"").trim();
  // Strip any em dashes or en dashes that slipped through
  body = body.replace(/—/g, ', ').replace(/–/g, '-');
  const r = await fetch("https://api.buttondown.com/v1/emails", {
    method:"POST",
    headers:{"Content-Type":"application/json",Authorization:`Token ${bk}`,"X-Buttondown-Live-Dangerously":"true"},
    body: JSON.stringify({subject:`Sammy's SF - ${dateRange}`,body,status:"about_to_send"})
  });
  if (r.ok) { console.log("✅ Newsletter sent!\n"); }
  else {
    const errText = await r.text();
    console.error("❌ Newsletter failed:", r.status, errText);
    // Don't exit(1) — data.json was already written successfully, site will still update
    // But log loudly so the GitHub Action shows a warning
    console.error("⚠️  SITE UPDATED but NEWSLETTER DID NOT SEND. Check Buttondown.");
  }
} else console.log("⏭️  No BUTTONDOWN_API_KEY\n");
