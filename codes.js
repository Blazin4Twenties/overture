// ==========================================
// SWORD X STAFF GIFT CODE WATCHER
// ==========================================

const fs = require("fs");
const path = require("path");
const cheerio = require("cheerio");
const { EmbedBuilder } = require("discord.js");

const SOURCE_URL = "https://www.pocketgamer.com/sword-x-staff/codes/";
const DEFAULT_CHANNEL_ID = "1581114272803586220";
const CHECK_INTERVAL = 60 * 60 * 1000;
const STATE_FILE = path.join(__dirname, "codes-data.json");
const PURPLE = 0xA020F0;
const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// ---------- Parsing ----------

function clean(text) {
    return text.replace(/\s+/g, " ").trim();
}

// Returns the moment a code stops being valid (end of that day in game time, UTC-5).
function expiryTime(text, now = Date.now()) {
    const match = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/);
    const month = match ? MONTHS.indexOf(match[1].slice(0, 3).toLowerCase()) : -1;
    if (month < 0) return null;

    const at = year => Date.UTC(year, month, Number(match[2]) + 1, 5);
    if (match[3]) return at(Number(match[3]));

    // No year on the page: use whichever year puts the date closest to today.
    const year = new Date(now).getUTCFullYear();
    return [at(year - 1), at(year), at(year + 1)]
        .sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
}

function parseEntry(text, boldText) {
    let line = clean(text).replace(/\(\s*new!?\s*\)/gi, "").trim();

    let expires = null;
    line = line.replace(/\(\s*(?:expires?|valid until)\s*:?\s*([^)]*)\)/i, (_, date) => {
        expires = clean(date);
        return "";
    }).trim();

    const bold = clean(boldText).replace(/[\s\-–—:]+$/, "");
    let code;
    let reward;

    if (bold && !/\s/.test(bold) && line.startsWith(bold)) {
        code = bold;
        reward = line.slice(bold.length);
    } else {
        const match = line.match(/^([^\s:–—]+?)(?:\s*[–—:]|\s+-|-(?=\s)|$)(.*)$/);
        if (!match) return null;
        [, code, reward] = match;
    }

    if (!/^[A-Za-z0-9_!-]{3,40}$/.test(code)) return null;

    reward = clean(reward.replace(/^[\s\-–—:]+/, ""));
    if (!reward || /^rewards?$/i.test(reward)) reward = "Reward not listed";

    return { code, reward, expires };
}

function removeExpired(codes, now = Date.now()) {
    return codes.filter(entry => {
        const end = entry.expires ? expiryTime(entry.expires, now) : null;
        return end === null || now < end;
    });
}

// Returns the codes under the "Active ... codes" heading. Throws if the page
// layout is not recognised, so a bad read never wipes the posted list.
function parseCodes(html, now = Date.now()) {
    const $ = cheerio.load(html);
    const heading = $("h1, h2, h3, h4, p > strong")
        .filter((_, el) => {
            const text = clean($(el).text());
            return /\b(active|working|new)\b.*\bcodes\b/i.test(text) &&
                !/expired/i.test(text) && text.length < 80 && el.tagName !== "h1";
        })
        .first();

    if (!heading.length) throw new Error("Active codes section not found on the page.");

    // Walk every element after the heading, in document order.
    const all = $("body *").toArray();
    const start = heading[0];
    const found = new Map();
    let listed = 0;

    for (const el of all.slice(all.indexOf(start) + 1)) {
        if ($.contains(start, el)) continue;
        const tag = el.tagName;

        if (/^h[1-4]$/.test(tag) && found.size) break;
        if (/^(h[1-6]|p|strong|summary|button)$/.test(tag) && !$(el).closest("li").length) {
            const text = clean($(el).text());
            if (text.length < 120 && /\bexpired\b|how (to|do)\b.*redeem/i.test(text)) break;
        }
        if (tag !== "li") continue;

        const entry = parseEntry($(el).text(), $(el).find("strong, b").first().text());
        // Real codes are bold or capitalised; this skips unrelated link lists.
        const looksLikeCode = entry &&
            ($(el).find("strong, b").length || /^[A-Z0-9_!-]+$/.test(entry.code));
        if (!looksLikeCode) continue;

        listed++;
        found.set(entry.code.toUpperCase(), entry);
    }

    if (!listed) throw new Error("No codes could be read from the active section.");

    return removeExpired([...found.values()], now);
}

async function fetchCodes() {
    const response = await fetch(SOURCE_URL, {
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "en-US,en;q=0.9",
            "Cache-Control": "no-cache"
        },
        signal: AbortSignal.timeout(20000)
    });

    if (!response.ok) throw new Error(`Website returned HTTP ${response.status}.`);

    return parseCodes(await response.text());
}

// ---------- Embeds ----------

function formatExpiry(expires) {
    const end = expiryTime(expires);
    if (end === null) return expires;

    return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" })
        .format(new Date(end - DAY));
}

function buildEmbeds(codes, checkedAt) {
    const blocks = codes.map(entry =>
        `**\`${entry.code}\`** (Active)\n` +
        `Reward: ${entry.reward.slice(0, 500)}` +
        (entry.expires ? `\nExpires: ${formatExpiry(entry.expires)}` : "")
    );

    if (!blocks.length) blocks.push("There are no active codes right now.");
    blocks.push(`**Active codes: ${codes.length}**`);

    const pages = [""];
    for (const block of blocks) {
        const last = pages.length - 1;
        if (pages[last] && pages[last].length + block.length + 2 > 4000) pages.push(block);
        else pages[last] += (pages[last] ? "\n\n" : "") + block;
    }

    return pages.map((description, index) =>
        new EmbedBuilder()
            .setColor(PURPLE)
            .setTitle(
                "OVERTURE | Sword x Staff Codes" +
                (pages.length > 1 ? ` (${index + 1}/${pages.length})` : "")
            )
            .setURL(SOURCE_URL)
            .setDescription(description)
            .setFooter({ text: "Source: Pocket Gamer | Checked hourly | Last successful check" })
            .setTimestamp(checkedAt)
    );
}

// ---------- State and posting ----------

function loadState() {
    const state = { channelId: DEFAULT_CHANNEL_ID, messageIds: [], codes: [], checkedAt: null };

    try {
        if (fs.existsSync(STATE_FILE)) {
            Object.assign(state, JSON.parse(fs.readFileSync(STATE_FILE, "utf8")));
        }
    } catch (error) {
        console.error("CODE STATE LOAD ERROR:", error);
    }

    return state;
}

let state = loadState();

function saveState() {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

// Ignore "message/channel no longer exists"; anything else is a real failure.
function ignoreMissing(error) {
    if (error.code !== 10008 && error.code !== 10003) throw error;
    return null;
}

// Edits the existing post in place, reposting only if it is missing or moved.
async function publish(client, channelId) {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased() || !channel.send) throw new Error("That is not a text channel.");

    const oldChannel = state.channelId === channelId
        ? channel
        : await client.channels.fetch(state.channelId).catch(() => null);
    const oldMessages = [];

    for (const id of state.messageIds) {
        const message = await oldChannel?.messages.fetch(id).catch(ignoreMissing);
        if (message) oldMessages.push(message);
    }

    const embeds = buildEmbeds(state.codes, new Date(state.checkedAt));
    const reuse = state.channelId === channelId && oldMessages.length === embeds.length;
    const messageIds = [];

    for (const [index, embed] of embeds.entries()) {
        const message = reuse
            ? await oldMessages[index].edit({ embeds: [embed] })
            : await channel.send({ embeds: [embed] });
        messageIds.push(message.id);
    }

    state.channelId = channelId;
    state.messageIds = messageIds;
    saveState();

    if (!reuse) {
        for (const message of oldMessages) {
            await message.delete().catch(error => console.error("OLD CODE POST DELETE FAILED:", error.message));
        }
    }
}

async function runCheck(client, newChannelId) {
    const channelId = newChannelId || state.channelId;
    const previous = state.codes;
    let fetchError = null;

    try {
        state.codes = await fetchCodes();
        state.checkedAt = Date.now();
    } catch (error) {
        fetchError = error;
        state.codes = removeExpired(previous);
        console.error("CODE CHECK FAILED:", error.message);
    }

    const before = new Set(previous.map(entry => entry.code.toUpperCase()));
    const after = new Set(state.codes.map(entry => entry.code.toUpperCase()));
    const result = {
        channelId,
        fetchError,
        total: state.codes.length,
        added: state.codes.filter(entry => !before.has(entry.code.toUpperCase())).map(entry => entry.code),
        removed: previous.filter(entry => !after.has(entry.code.toUpperCase())).map(entry => entry.code)
    };

    saveState();

    // Nothing to show until the site has been read at least once.
    if (state.checkedAt) await publish(client, channelId);
    else if (newChannelId) {
        state.channelId = newChannelId;
        saveState();
    }

    return result;
}

// Runs checks one at a time so /force and the hourly timer never double-post.
let queue = Promise.resolve();

function checkCodes(client, newChannelId) {
    const run = queue.then(() => runCheck(client, newChannelId));
    queue = run.catch(() => {});
    return run;
}

function startCodeWatcher(client) {
    const tick = () => checkCodes(client).catch(error =>
        console.error("CODE WATCHER ERROR:", error)
    );

    setInterval(tick, CHECK_INTERVAL);
    tick();
    console.log("CODE WATCHER STARTED.");
}

module.exports = { parseCodes, buildEmbeds, checkCodes, startCodeWatcher };
