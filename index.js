require("dotenv").config({ quiet: true });

const fs = require("fs");
const path = require("path");

const {
    Client,
    GatewayIntentBits,
    REST,
    Routes,
    SlashCommandBuilder,
    EmbedBuilder,
    ActivityType,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    PermissionFlagsBits
} = require("discord.js");

// ==========================================
// CONFIGURATION
// ==========================================

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const GUILD_ID = process.env.GUILD_ID;
const SERVER_ID = process.env.SERVER_ID;

const WELCOME_CHANNEL_ID = process.env.WELCOME_CHANNEL_ID;
const ANNOUNCEMENTS_CHANNEL_ID = process.env.ANNOUNCEMENTS_CHANNEL_ID;
const READ_ME_CHANNEL_ID = process.env.READ_ME_CHANNEL_ID;

const PURPLE = 0xA020F0;
const DATA_FILE = path.join(__dirname, "overture-data.json");

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers
    ]
});

// ==========================================
// EVENT TYPES AND SCHEDULE
// All game event times use fixed UTC-5.
// ==========================================

const EVENT_TYPES = {
    // Official schedule is UTC+9 (Mon/Wed/Fri); converted here to UTC-5 (14h earlier).
    registration: {
        label: "Registration",
        days: [6, 1, 3],
        hour: 8,
        minute: 30,
        endHour: 8,
        endMinute: 30,
        endDayOffset: 1
    },
    match: {
        label: "Matchmaking",
        days: [0, 2, 4],
        hour: 18,
        minute: 30
    },
    battle: {
        label: "Battle Phase",
        days: [0, 2, 4],
        hour: 20,
        minute: 0,
        endHour: 8,
        endMinute: 0,
        endDayOffset: 1
    }
};

// ==========================================
// TIMEZONES
// ==========================================

const TIMEZONES = [
    ["Baker Island", "Etc/GMT+12"],
    ["Pago Pago", "Pacific/Pago_Pago"],
    ["Honolulu", "Pacific/Honolulu"],
    ["Anchorage", "America/Anchorage"],
    ["Los Angeles", "America/Los_Angeles"],
    ["Denver", "America/Denver"],
    ["Chicago", "America/Chicago"],
    ["New York", "America/New_York"],
    ["Halifax", "America/Halifax"],
    ["St. John's", "America/St_Johns"],
    ["Buenos Aires", "America/Argentina/Buenos_Aires"],
    ["South Georgia", "Atlantic/South_Georgia"],
    ["Azores", "Atlantic/Azores"],
    ["London", "Europe/London"],
    ["Paris", "Europe/Paris"],
    ["Athens", "Europe/Athens"],
    ["Moscow", "Europe/Moscow"],
    ["Tehran", "Asia/Tehran"],
    ["Dubai", "Asia/Dubai"],
    ["Kabul", "Asia/Kabul"],
    ["Karachi", "Asia/Karachi"],
    ["Kolkata", "Asia/Kolkata"],
    ["Kathmandu", "Asia/Kathmandu"],
    ["Dhaka", "Asia/Dhaka"],
    ["Yangon", "Asia/Yangon"],
    ["Bangkok", "Asia/Bangkok"],
    ["Shanghai", "Asia/Shanghai"],
    ["Eucla", "Australia/Eucla"],
    ["Tokyo", "Asia/Tokyo"],
    ["Darwin", "Australia/Darwin"],
    ["Sydney", "Australia/Sydney"],
    ["Lord Howe", "Australia/Lord_Howe"],
    ["Noumea", "Pacific/Noumea"],
    ["Auckland", "Pacific/Auckland"],
    ["Chatham Islands", "Pacific/Chatham"],
    ["Apia", "Pacific/Apia"],
    ["Kiritimati", "Pacific/Kiritimati"],
    ["Reykjavik", "Atlantic/Reykjavik"]
];

function localTime(zone) {
    return new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        dateStyle: "medium",
        timeStyle: "short",
        hour12: true
    }).format(new Date());
}

function utcOffset(zone) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        timeZoneName: "shortOffset"
    }).formatToParts(new Date());

    return parts.find(part => part.type === "timeZoneName")?.value || "UTC";
}

function timezoneOptions(group) {
    return TIMEZONES.slice(group * 25, group * 25 + 25).map(([city, zone]) => ({
        label: city,
        value: zone,
        description: `${localTime(zone)} | ${utcOffset(zone)}`.slice(0, 100)
    }));
}

function timezoneRows(customPrefix) {
    return [0, 1].map(group =>
        new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId(`${customPrefix}:${group}`)
                .setPlaceholder(`Choose your timezone (${group + 1} of 2)`)
                .addOptions(timezoneOptions(group))
        )
    );
}

// ==========================================`n// DATA STORAGE
// ==========================================

function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const saved = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));

            return {
                subscriptions: saved.subscriptions || {},
                sentNotifications: saved.sentNotifications || [],
                eventNames: saved.eventNames || {},
                timerPanels: saved.timerPanels || []
            };
        }
    } catch (error) {
        console.error("DATA LOAD ERROR:", error);
    }

    return {
        subscriptions: {},
        sentNotifications: [],
        eventNames: {},
        timerPanels: []
    };
}

let data = loadData();

function saveData() {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function getUserSubscriptions(userId) {
    if (!data.subscriptions[userId]) {
        data.subscriptions[userId] = { events: {} };
    }

    if (!data.subscriptions[userId].events) {
        data.subscriptions[userId].events = {};
    }

    return data.subscriptions[userId];
}

// ==========================================
// SLASH COMMANDS
// ==========================================

const commands = [
    new SlashCommandBuilder()
        .setName("commands")
        .setDescription("Display OVERTURE commands."),

    new SlashCommandBuilder()
        .setName("timers")
        .setDescription("Post a live Sword x Staff phase timer with game time and world clocks.")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
        .addChannelOption(option =>
            option
                .setName("channel")
                .setDescription("Channel to post in (defaults to this channel).")
                .setRequired(false)
        ),

    new SlashCommandBuilder()
        .setName("links")
        .setDescription("View official Sword x Staff social links."),

    new SlashCommandBuilder()
        .setName("list")
        .setDescription("View and manage your event notification settings."),

    new SlashCommandBuilder()
        .setName("event_setup")
        .setDescription("Post the permanent event registration panel.")
        .addChannelOption(option =>
            option
                .setName("channel")
                .setDescription("Choose the registration channel.")
                .setRequired(true)
        ),

    new SlashCommandBuilder()
        .setName("event_debug")
        .setDescription("Administrative event debugging tools.")
        .addSubcommand(subcommand =>
            subcommand.setName("status")
                .setDescription("View scheduler status.")
        )
        .addSubcommand(subcommand =>
            subcommand.setName("force_notify")
                .setDescription("Send a test event notification.")
                .addUserOption(option =>
                    option.setName("user")
                        .setDescription("User receiving the notification.")
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option.setName("event_type")
                        .setDescription("Choose the event.")
                        .setRequired(true)
                        .addChoices(
                            { name: "Registration", value: "registration" },
                            { name: "Matchmaking", value: "match" },
                            { name: "Battle Phase", value: "battle" }
                        )
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("test_dm")
                .setDescription("Test direct message delivery.")
                .addUserOption(option =>
                    option.setName("user")
                        .setDescription("User receiving the test.")
                        .setRequired(true)
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("reset_notification")
                .setDescription("Reset a user's next reminder.")
                .addUserOption(option =>
                    option.setName("user")
                        .setDescription("User whose reminder will reset.")
                        .setRequired(true)
                )
                .addStringOption(option =>
                    option.setName("event_type")
                        .setDescription("Choose the event.")
                        .setRequired(true)
                        .addChoices(
                            { name: "Registration", value: "registration" },
                            { name: "Matchmaking", value: "match" },
                            { name: "Battle Phase", value: "battle" }
                        )
                )
        )
        .addSubcommand(subcommand =>
            subcommand.setName("restart_scheduler")
                .setDescription("Restart the event notification scheduler.")
        )
];

// ==========================================
// REGISTER COMMANDS
// ==========================================

async function registerCommands() {
    const rest = new REST({ version: "10" }).setToken(TOKEN);

    await rest.put(
        Routes.applicationCommands(CLIENT_ID),
        { body: [] }
    );

    await rest.put(
        Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
        { body: commands.map(command => command.toJSON()) }
    );

    console.log("OVERTURE commands registered:", commands.map(command => command.name).join(", "));
}

// ==========================================
// PRIVATE TIMEZONE SUBSCRIPTION
// ==========================================

function subscriptionEmbed(userId) {
    const user = getUserSubscriptions(userId);
    const entries = Object.entries(user.events);

    const embed = new EmbedBuilder()
        .setColor(PURPLE)
        .setTitle("OVERTURE | Your Event Subscriptions")
        .setFooter({ text: "Only you can view these settings." })
        .setTimestamp();

    if (!entries.length) {
        embed.setDescription(
            "You have no event subscriptions yet.\n\n" +
            "Use the permanent OVERTURE registration panel to subscribe to events."
        );
        return embed;
    }

    embed.setDescription("Your current event notification settings:");

    for (const [type, selection] of entries) {
        const event = EVENT_TYPES[type];
        if (!event) continue;

        embed.addFields({
            name: event.label,
            value:
                `Timezone: **${selection.city}**\n` +
                `Local time: **${localTime(selection.zone)}**\n` +
                `UTC offset: **${utcOffset(selection.zone)}**\n` +
            `DM reminder: **${selection.notifyMinutes || 5} minutes before**`,
            inline: true
        });
    }

    return embed;
}

function listEventMenu(userId) {
    const events = getUserSubscriptions(userId).events;
    const options = Object.keys(events)
        .filter(type => EVENT_TYPES[type])
        .map(type => ({
            label: EVENT_TYPES[type].label,
            value: type,
            description: `Manage your ${EVENT_TYPES[type].label} subscription`
        }));

    if (!options.length) return [];

    return [
        new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder()
                .setCustomId("list_manage_event")
                .setPlaceholder("Choose a subscription to manage")
                .addOptions(options)
        )
    ];
}

function managementButtons(type) {
    return [
        new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId(`list_change:${type}`)
                .setLabel("Change Timezone")
                .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
                .setCustomId(`list_reminder:${type}`)
                .setLabel("Change Reminder")
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId(`list_remove:${type}`)
                .setLabel("Unsubscribe")
                .setStyle(ButtonStyle.Danger)
        )
    ];
}

// ==========================================
// EVENT SCHEDULE CALCULATIONS
// ==========================================

function getUpcomingEvents() {
    const now = new Date();

    // Sword x Staff Guild Battle uses UTC-5 year-round.
    const gameTime = new Date(now.getTime() - 5 * 60 * 60 * 1000);

    const results = [];

    // Start at -1 so phases that began yesterday and are still running are included.
    for (let offset = -1; offset < 8; offset++) {
        const day = new Date(gameTime);
        day.setUTCDate(day.getUTCDate() + offset);

        for (const [type, config] of Object.entries(EVENT_TYPES)) {
            if (!config.days.includes(day.getUTCDay())) continue;

            const start = new Date(Date.UTC(
                day.getUTCFullYear(),
                day.getUTCMonth(),
                day.getUTCDate(),
                config.hour + 5,
                config.minute
            ));

            let end = null;

            if (config.endHour !== undefined) {
                const endDay = new Date(day);
                endDay.setUTCDate(
                    endDay.getUTCDate() + (config.endDayOffset || 0)
                );

                end = new Date(Date.UTC(
                    endDay.getUTCFullYear(),
                    endDay.getUTCMonth(),
                    endDay.getUTCDate(),
                    config.endHour + 5,
                    config.endMinute
                ));
            }

            results.push({ type, start, end });
        }
    }

    return results.sort((a, b) => a.start - b.start);
}

function formatLocalEventTime(date, zone) {
    return new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        weekday: "long",
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true
    }).format(date);
}

// ==========================================
// LIVE PHASE TIMERS
// Game clock + main player-region clocks, split across embeds in one message.
// ==========================================

const GAME_ZONE = ["Game Time", "Etc/GMT+5"];
// Main player regions only: North America, Europe, Southeast Asia, East Asia.
const TIMER_ROWS = [
    GAME_ZONE,
    ["Los Angeles", "America/Los_Angeles"],
    ["Denver", "America/Denver"],
    ["Chicago", "America/Chicago"],
    ["New York", "America/New_York"],
    ["London", "Europe/London"],
    ["Paris", "Europe/Paris"],
    ["Athens", "Europe/Athens"],
    ["Bangkok", "Asia/Bangkok"],
    ["Singapore", "Asia/Singapore"],
    ["Hong Kong", "Asia/Hong_Kong"],
    ["Tokyo", "Asia/Tokyo"]
];
const TIMER_PHASE_ICONS = { registration: "\u{1F4DD}", match: "\u{1F50D}", battle: "\u2694\uFE0F" };
const TIMER_REFRESH_MS = 20 * 1000;

function fmtTime(date, zone, withDay) {
    return new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        ...(withDay ? { weekday: "short" } : {}),
        hour: "numeric",
        minute: "2-digit",
        hour12: true
    }).format(date);
}

// Current (in progress) or next occurrence of a phase.
function getPhaseWindow(type, now = Date.now()) {
    for (const event of getUpcomingEvents().filter(item => item.type === type)) {
        // Matchmaking has no end in the schedule; it runs until Battle Phase.
        const end = event.end || new Date(event.start.getTime() + 90 * 60 * 1000);
        if (end.getTime() > now) return { start: event.start, end, live: event.start.getTime() <= now };
    }
    return null;
}

function progressBar(fraction, size = 12) {
    const filled = Math.round(Math.min(Math.max(fraction, 0), 1) * size);
    return "\u25B0".repeat(filled) + "\u25B1".repeat(size - filled);
}

const PHASE_ICONS = { registration: "\u{1F7E1}", match: "\u{1F534}", battle: "\u{1F7E2}" };
const IDLE_ICON = "\u26AA";

// Game-wide phase in progress right now (same instant for every zone), or null between phases.
function currentPhase(now = Date.now()) {
    for (const type of ["battle", "match", "registration"]) {
        const window = getPhaseWindow(type, now);
        if (window?.live) return { type, ...window };
    }
    return null;
}

// Compact local time like "10a" or "6:30p" so rows fit on mobile.
function shortTime(date, zone) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: zone, hour: "numeric", minute: "2-digit", hour12: true
    }).formatToParts(date);
    const get = t => parts.find(p => p.type === t).value;
    const minute = get("minute") === "00" ? "" : `:${get("minute")}`;
    return `${get("hour")}${minute}${get("dayPeriod")[0].toLowerCase()}`;
}

// One row per zone: phase icon, city, local time, and the current phase's start-end in that zone.
function clockFields(nowDate, phase) {
    const icon = phase ? PHASE_ICONS[phase.type] : IDLE_ICON;
    const rows = TIMER_ROWS.slice(1).map(([city, zone]) => [
        city,
        fmtTime(nowDate, zone),
        phase ? `${shortTime(phase.start, zone)}-${shortTime(phase.end, zone)}` : ""
    ]);
    const cityWidth = Math.max(...rows.map(([city]) => city.length)) + 1;
    const timeWidth = Math.max(...rows.map(([, time]) => time.length)) + 1;
    const lines = rows.map(([city, time, range]) =>
        `${icon} ${city.padEnd(cityWidth)}${time.padEnd(timeWidth)}${range}`.trimEnd());
    const half = Math.ceil(lines.length / 2);
    return [lines.slice(0, half), lines.slice(half)]
        .filter(column => column.length)
        .map((column, i) => ({
            name: i === 0 ? "\u{1F310} World Clocks (current phase window, local)" : "\u200B",
            value: "```\n" + column.join("\n") + "\n```",
            inline: false
        }));
}

function buildTimerEmbeds() {
    const nowDate = new Date();
    const phase = currentPhase(nowDate.getTime());
    const phaseText = phase
        ? `${PHASE_ICONS[phase.type]} **${EVENT_TYPES[phase.type].label}**`
        : `${IDLE_ICON} **No active phase**`;

    const embed = new EmbedBuilder()
        .setColor(PURPLE)
        .setTitle("OVERTURE | Live Phase Timers")
        .setDescription(
            `\u{1F550} **Game Time (UTC-5): ${fmtTime(nowDate, GAME_ZONE[1])}**\nCurrent phase: ${phaseText}\n\n` +
            "\u{1F7E1} Registration\n\u{1F534} Matchmaking\n\u{1F7E2} Battle Phase\n\u26AA No active phase"
        );

    embed.addFields(clockFields(nowDate, phase));
    embed.setFooter({ text: "OVERTURE | Updates every 20s" });
    return [embed];
}

async function refreshTimerPanels() {
    if (!data.timerPanels.length) return;

    const embeds = buildTimerEmbeds();
    let changed = false;

    for (const panel of [...data.timerPanels]) {
        try {
            const channel = await client.channels.fetch(panel.channelId);
            const message = await channel.messages.fetch(panel.messageId);
            await message.edit({ embeds });
        } catch (error) {
            // 10003/10008/50001 = channel or message deleted or inaccessible; drop the panel.
            if ([10003, 10008, 50001].includes(error.code)) {
                data.timerPanels = data.timerPanels.filter(item => item !== panel);
                changed = true;
            } else {
                console.error("TIMER REFRESH ERROR:", error.message);
            }
        }
    }

    if (changed) saveData();
}

function startTimerRefresh() {
    const interval = setInterval(() => {
        refreshTimerPanels().catch(error => console.error("TIMER ERROR:", error));
    }, TIMER_REFRESH_MS);
    interval.unref?.();
    refreshTimerPanels().catch(error => console.error("TIMER ERROR:", error));
}

// ==========================================
// EVENT NOTIFICATIONS
// ==========================================

const dmRetryAfter = new Map();

let eventScheduler = null;

async function checkEventSchedule() {
    const now = Date.now();

    for (const event of getUpcomingEvents()) {
        const config = EVENT_TYPES[event.type];

        for (const [userId, userData] of Object.entries(data.subscriptions)) {
            const selection = userData.events?.[event.type];
            if (!selection) continue;

            const notifyMinutes = [5, 10, 15, 20, 25, 30].includes(Number(selection.notifyMinutes))
                ? Number(selection.notifyMinutes)
                : 5;

            const notificationTime = event.start.getTime() - notifyMinutes * 60000;

            // Only send during the selected reminder window.
            // Do not send an old reminder after the event has already started.
            if (now < notificationTime || now >= event.start.getTime()) continue;

            const eventKey = `${event.type}:${event.start.toISOString()}:${userId}`;

            if (data.sentNotifications.includes(eventKey)) continue;

            const retryAfter = dmRetryAfter.get(eventKey) || 0;
            if (now < retryAfter) continue;

            try {
                const user = await client.users.fetch(userId);

                const embed = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle(`OVERTURE | ${config.label}`)
                    .setDescription(
                        `Your **${config.label}** event starts in **${notifyMinutes} minutes**.\n\n` +
                        `Event start: **${formatLocalEventTime(event.start, selection.zone)}**\n` +
                        `Timezone: **${selection.city} (${utcOffset(selection.zone)})**`
                    )
                    .setFooter({ text: "OVERTURE | Event Notification" })
                    .setTimestamp();

                if (event.end) {
                    embed.addFields({
                        name: "Scheduled End",
                        value: formatLocalEventTime(event.end, selection.zone)
                    });
                }

                await user.send({ embeds: [embed] });

                data.sentNotifications.push(eventKey);
                saveData();
                dmRetryAfter.delete(eventKey);

                console.log(
                    `EVENT DM SENT: ${user.tag} | ${config.label} | ${notifyMinutes} minutes before`
                );
            } catch (error) {
                const errorCode = error.code || error.rawError?.code || "Unknown";
                const errorMessage = error.message || "No error message supplied";

                console.error(
                    `EVENT DM FAILED | User: ${userId} | Event: ${config.label} | Discord Code: ${errorCode} | Error: ${errorMessage}`
                );

                // Discord error 50007 means the user does not accept this DM.
                // Do not repeatedly retry a DM Discord has rejected for this reason.
                if (String(errorCode) === "50007") {
                    dmRetryAfter.set(eventKey, event.start.getTime());
                } else {
                    // Retry other failures after one minute.
                    dmRetryAfter.set(eventKey, now + 60000);
                }
            }
        }
    }
}

// ==========================================
// INTERACTION HANDLER
// ==========================================


// ==========================================
// EVENT SCHEDULER CONTROLS
// ==========================================

function startEventScheduler() {
    if (eventScheduler) {
        clearInterval(eventScheduler);
        eventScheduler = null;
    }

    eventScheduler = setInterval(() => {
        checkEventSchedule().catch(error =>
            console.error("EVENT SCHEDULER ERROR:", error)
        );
    }, 10000);

    checkEventSchedule().catch(error =>
        console.error("EVENT SCHEDULER ERROR:", error)
    );

    console.log("EVENT SCHEDULER STARTED.");
}

function restartEventScheduler() {
    if (eventScheduler) {
        clearInterval(eventScheduler);
        eventScheduler = null;
    }

    startEventScheduler();
}
const pendingEventRegistrations = new Map();

client.on("interactionCreate", async interaction => {
    try {
        // SLASH COMMANDS
        if (interaction.isChatInputCommand()) {

            if (interaction.commandName === "timers") {
                const channel = interaction.options.getChannel("channel") || interaction.channel;

                if (!channel?.isTextBased()) {
                    return interaction.reply({ content: "Choose a text channel.", ephemeral: true });
                }

                try {
                    const message = await channel.send({ embeds: buildTimerEmbeds() });
                    data.timerPanels.push({ channelId: channel.id, messageId: message.id });
                    saveData();
                } catch (error) {
                    console.error("TIMER POST ERROR:", error);
                    return interaction.reply({
                        content: "I couldn't post there. Check my permissions in that channel.",
                        ephemeral: true
                    });
                }

                return interaction.reply({
                    content: `Live timer posted in ${channel}. It updates automatically.`,
                    ephemeral: true
                });
            }

            if (interaction.commandName === "commands") {
                const embed = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle("OVERTURE | Commands")
                    .setDescription(
                        "**/timers** - Post live phase timers with world clocks.\n" +
                        "**/event_setup** - Post the event registration panel.\n" +
                        "**/event_debug** - Administrative event tools.\n" +
                        "**/links** - View official Sword x Staff social links.\n" +
                        "**/commands** - View this command directory."
                    )
                    .setFooter({ text: "OVERTURE | Command Directory" });

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }

            if (interaction.commandName === "links") {
                const embed = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle("OVERTURE | Sword x Staff Links")
                    .setDescription("Official social media and community links.")
                    .addFields(
                        {
                            name: "OFFICIAL SOCIAL MEDIA",
                            value:
                                "[Facebook](https://www.facebook.com/profile.php?id=61579592385490) | " +
                                "[YouTube](https://www.youtube.com/@SwordxStaff) | " +
                                "[Instagram](https://www.instagram.com/swordxstaff/) | " +
                                "[X](https://x.com/SwordxStaff)"
                        },
                        {
                            name: "COMMUNITY",
                            value:
                                "[Official Reddit](https://www.reddit.com/r/SwordxStaff_Official/) | " +
                                "[Official Discord](https://discord.gg/b6xekW7U8z)"
                        }
                    )
                    .setFooter({ text: "OVERTURE | Social Links" })
                    .setTimestamp();

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }

            if (interaction.commandName === "list") {
                const user = getUserSubscriptions(interaction.user.id);
                const hasSubscriptions = Object.keys(user.events)
                    .some(type => EVENT_TYPES[type]);

                const components = hasSubscriptions
                    ? listEventMenu(interaction.user.id)
                    : [
                        new ActionRowBuilder().addComponents(
                            new ButtonBuilder()
                                .setCustomId("event_panel_register")
                                .setLabel("Register for Events")
                                .setEmoji("📅")
                                .setStyle(ButtonStyle.Primary)
                        )
                    ];

                return interaction.reply({
                    embeds: [subscriptionEmbed(interaction.user.id)],
                    components,
                    ephemeral: true
                });
            }
            if (interaction.commandName === "event_setup") {
                const channel = interaction.options.getChannel("channel");

                if (!channel || !channel.isTextBased() || !channel.send) {
                    return interaction.reply({
                        content: "Select a valid text channel.",
                        ephemeral: true
                    });
                }

                const embed = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle("OVERTURE | Guild Battle Notifications")
                    .setDescription(
                        "Register for automatic Sword x Staff event reminders.\n\n" +
                        "**Available events**\n" +
                        "Registration\n" +
                        "Matchmaking\n" +
                        "Battle Phase\n\n" +
                        "Select Register / Manage to choose one or more events."
                    )
                    .addFields({
                        name: "PERSONAL NOTIFICATION SETTINGS",
                        value:
                            "Choose your timezone and reminder interval.\n" +
                            "OVERTURE will send your reminders through direct messages."
                    })
                    .setFooter({ text: "OVERTURE | Event Registration" })
                    .setTimestamp();

                const row = new ActionRowBuilder().addComponents(
                    new ButtonBuilder()
                        .setCustomId("event_panel_register")
                        .setLabel("Register / Manage")
                        .setEmoji("📅")
                        .setStyle(ButtonStyle.Primary)
                );

                const message = await channel.send({
                    embeds: [embed],
                    components: [row]
                });

                return interaction.reply({
                    content: `Registration panel posted in ${channel}.`
                });
            }

            if (interaction.commandName === "event_debug") {
                const action = interaction.options.getSubcommand();

                if (action === "status") {
                    const subscriptions = Object.values(data.subscriptions)
                        .reduce((total, user) =>
                            total + Object.keys(user.events || {}).length, 0);

                    const upcoming = getUpcomingEvents()
                        .filter(event => event.start > new Date())
                        .slice(0, 3)
                        .map(event =>
                            `${EVENT_TYPES[event.type].label}: ${event.start.toISOString()}`
                        );

                    return interaction.reply({
                        content:
                            "**OVERTURE EVENT DEBUG**\n\n" +
                            `Scheduler: **${eventScheduler ? "Running" : "Stopped"}**\n` +
                            `Subscriptions: **${subscriptions}**\n` +
                            `Tracked notifications: **${data.sentNotifications.length}**\n\n` +
                            "**Next Events**\n" +
                            (upcoming.join("\n") || "No upcoming events found."),
                        ephemeral: true
                    });
                }

                if (action === "restart_scheduler") {
                    restartEventScheduler();

                    return interaction.reply({
                        content: "Event scheduler restarted.",
                        ephemeral: true
                    });
                }

                if (action === "test_dm") {
                    await interaction.deferReply({ ephemeral: true });

                    const target = interaction.options.getUser("user");

                    try {
                        await target.send({
                            embeds: [
                                new EmbedBuilder()
                                    .setColor(PURPLE)
                                    .setTitle("OVERTURE | DM Test")
                                    .setDescription("Your direct messages are working.")
                                    .setTimestamp()
                            ]
                        });

                        return interaction.editReply(
                            `Test DM successfully sent to ${target.tag}.`
                        );
                    } catch (error) {
                        return interaction.editReply(
                            `DM failed. Discord error: ${error.code || error.message}`
                        );
                    }
                }

                if (action === "force_notify") {
                    await interaction.deferReply({ ephemeral: true });

                    const target = interaction.options.getUser("user");
                    const type = interaction.options.getString("event_type");
                    const config = EVENT_TYPES[type];
                    const selection = data.subscriptions[target.id]?.events?.[type];

                    if (!selection) {
                        return interaction.editReply(
                            `${target.tag} is not subscribed to ${config.label}.`
                        );
                    }

                    try {
                        const nextEvent = getUpcomingEvents().find(
                            event => event.type === type && event.start > new Date()
                        );

                        const embed = new EmbedBuilder()
                            .setColor(PURPLE)
                            .setTitle(`OVERTURE | ${config.label}`)
                            .setDescription(
                                "This is an administrative test notification.\n\n" +
                                `Event: **${config.label}**\n` +
                                `Timezone: **${selection.city}**`
                            )
                            .setTimestamp();

                        if (nextEvent) {
                            embed.addFields({
                                name: "Next Scheduled Start",
                                value: formatLocalEventTime(nextEvent.start, selection.zone)
                            });
                        }

                        await target.send({ embeds: [embed] });

                        return interaction.editReply(
                            `Test notification sent to ${target.tag}.`
                        );
                    } catch (error) {
                        return interaction.editReply(
                            `Notification failed: ${error.code || error.message}`
                        );
                    }
                }

                if (action === "reset_notification") {
                    const target = interaction.options.getUser("user");
                    const type = interaction.options.getString("event_type");

                    const nextEvent = getUpcomingEvents().find(
                        event => event.type === type && event.start > new Date()
                    );

                    if (!nextEvent) {
                        return interaction.reply({
                            content: "No upcoming event found.",
                            ephemeral: true
                        });
                    }

                    const eventKey =
                        `${type}:${nextEvent.start.toISOString()}:${target.id}`;

                    data.sentNotifications = data.sentNotifications.filter(
                        key => key !== eventKey
                    );

                    saveData();
                    dmRetryAfter.delete(eventKey);

                    return interaction.reply({
                        content: `Reminder reset for ${target.tag}.`,
                        ephemeral: true
                    });
                }
            }
        }

        // LIST: SELECT A SUBSCRIPTION
        if (interaction.isStringSelectMenu() &&
            interaction.customId === "list_manage_event") {

            const type = interaction.values[0];
            const selection = getUserSubscriptions(interaction.user.id).events[type];

            if (!selection || !EVENT_TYPES[type]) {
                return interaction.update({
                    content: "This subscription no longer exists. Run /list again.",
                    embeds: [],
                    components: []
                });
            }

            const embed = new EmbedBuilder()
                .setColor(PURPLE)
                .setTitle(`OVERTURE | ${EVENT_TYPES[type].label}`)
                .setDescription(
                    `Timezone: **${selection.city}**\n` +
                    `Local time: **${localTime(selection.zone)}**\n` +
                    `Reminder: **${selection.notifyMinutes || 5} minutes before**`
                );

            return interaction.update({
                content: "Manage your selected event subscription.",
                embeds: [embed],
                components: managementButtons(type)
            });
        }

        // LIST: CHANGE TIMEZONE
        if (interaction.isButton() &&
            interaction.customId.startsWith("list_change:")) {

            const type = interaction.customId.split(":")[1];
            const selection = getUserSubscriptions(interaction.user.id).events[type];

            if (!selection || !EVENT_TYPES[type]) {
                return interaction.update({
                    content: "This subscription no longer exists. Run /list again.",
                    embeds: [],
                    components: []
                });
            }

            return interaction.update({
                content: `Choose a new timezone for **${EVENT_TYPES[type].label}**.`,
                embeds: [],
                components: timezoneRows(`list_timezone:${type}`)
            });
        }

        // LIST: SAVE TIMEZONE
        if (interaction.isStringSelectMenu() &&
            interaction.customId.startsWith("list_timezone:")) {

            const parts = interaction.customId.split(":");
            const type = parts[1];
            const zone = interaction.values[0];
            const selected = TIMEZONES.find(item => item[1] === zone);
            const user = getUserSubscriptions(interaction.user.id);
            const selection = user.events[type];

            if (!selected || !selection || !EVENT_TYPES[type]) {
                return interaction.update({
                    content: "Unable to update this subscription. Run /list again.",
                    embeds: [],
                    components: []
                });
            }

            selection.zone = zone;
            selection.city = selected[0];
            saveData();

            return interaction.update({
                content: `Timezone updated for **${EVENT_TYPES[type].label}**.`,
                embeds: [subscriptionEmbed(interaction.user.id)],
                components: listEventMenu(interaction.user.id)
            });
        }

        // LIST: CHANGE REMINDER INTERVAL
        if (interaction.isButton() &&
            interaction.customId.startsWith("list_reminder:")) {

            const type = interaction.customId.split(":")[1];
            const selection = getUserSubscriptions(interaction.user.id).events[type];

            if (!selection || !EVENT_TYPES[type]) {
                return interaction.update({
                    content: "This subscription no longer exists. Run /list again.",
                    embeds: [],
                    components: []
                });
            }

            const reminderMenu = new StringSelectMenuBuilder()
                .setCustomId(`list_reminder_select:${type}`)
                .setPlaceholder("Choose your reminder interval")
                .addOptions(
                    { label: "5 minutes before", value: "5", default: Number(selection.notifyMinutes) === 5 },
                    { label: "10 minutes before", value: "10", default: Number(selection.notifyMinutes) === 10 },
                    { label: "15 minutes before", value: "15", default: Number(selection.notifyMinutes) === 15 },
                    { label: "20 minutes before", value: "20", default: Number(selection.notifyMinutes) === 20 },
                    { label: "25 minutes before", value: "25", default: Number(selection.notifyMinutes) === 25 },
                    { label: "30 minutes before", value: "30", default: Number(selection.notifyMinutes) === 30 }
                );

            return interaction.update({
                content: `Choose a new reminder interval for **${EVENT_TYPES[type].label}**.`,
                embeds: [],
                components: [
                    new ActionRowBuilder().addComponents(reminderMenu)
                ]
            });
        }

        // LIST: SAVE REMINDER INTERVAL
        if (interaction.isStringSelectMenu() &&
            interaction.customId.startsWith("list_reminder_select:")) {

            const type = interaction.customId.split(":")[1];
            const minutes = Number(interaction.values[0]);
            const selection = getUserSubscriptions(interaction.user.id).events[type];

            if (!selection || !EVENT_TYPES[type] ||
                ![5, 10, 15, 20, 25, 30].includes(minutes)) {

                return interaction.update({
                    content: "Unable to update your reminder. Run /list again.",
                    embeds: [],
                    components: []
                });
            }

            selection.notifyMinutes = minutes;
            saveData();

            return interaction.update({
                content: `Reminder updated for **${EVENT_TYPES[type].label}**.`,
                embeds: [subscriptionEmbed(interaction.user.id)],
                components: listEventMenu(interaction.user.id)
            });
        }

        // LIST: UNSUBSCRIBE FROM ONE EVENT
        if (interaction.isButton() &&
            interaction.customId.startsWith("list_remove:")) {

            const type = interaction.customId.split(":")[1];
            const user = getUserSubscriptions(interaction.user.id);

            if (!user.events[type] || !EVENT_TYPES[type]) {
                return interaction.update({
                    content: "This subscription no longer exists. Run /list again.",
                    embeds: [],
                    components: []
                });
            }

            delete user.events[type];
            saveData();

            const hasSubscriptions = Object.keys(user.events)
                .some(eventType => EVENT_TYPES[eventType]);

            const components = hasSubscriptions
                ? listEventMenu(interaction.user.id)
                : [
                    new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId("event_panel_register")
                            .setLabel("Register for Events")
                            .setEmoji("📅")
                            .setStyle(ButtonStyle.Primary)
                    )
                ];

            return interaction.update({
                content: hasSubscriptions
                    ? `You unsubscribed from **${EVENT_TYPES[type].label}**. Your other subscriptions are unchanged.`
                    : `You unsubscribed from **${EVENT_TYPES[type].label}**. You have no remaining event subscriptions.`,
                embeds: [subscriptionEmbed(interaction.user.id)],
                components
            });
        }
        // REGISTRATION PANEL BUTTON
        if (interaction.isButton() &&
            interaction.customId === "event_panel_register") {

            const currentEvents =
                getUserSubscriptions(interaction.user.id).events || {};

            const eventMenu = new StringSelectMenuBuilder()
                .setCustomId("event_panel_events")
                .setPlaceholder("Select your events")
                .setMinValues(0)
                .setMaxValues(3)
                .addOptions(
                    {
                        label: "Registration",
                        value: "registration",
                        description: "Registration reminders",
                        default: Boolean(currentEvents.registration)
                    },
                    {
                        label: "Matchmaking",
                        value: "match",
                        description: "Matchmaking reminders",
                        default: Boolean(currentEvents.match)
                    },
                    {
                        label: "Battle Phase",
                        value: "battle",
                        description: "Battle Phase reminders",
                        default: Boolean(currentEvents.battle)
                    }
                );

            return interaction.reply({
                content:
                    "Select every event you want reminders for. " +
                    "Your existing selections are already checked. " +
                    "Remove all selections to unsubscribe.",
                components: [
                    new ActionRowBuilder().addComponents(eventMenu)
                ],
                ephemeral: true
            });
        }

        // EVENT SELECTION
        if (interaction.isStringSelectMenu() &&
            interaction.customId === "event_panel_events") {

            const selectedEvents = interaction.values;

            if (!selectedEvents.length) {
                delete data.subscriptions[interaction.user.id];
                saveData();

                return interaction.update({
                    content: "You have unsubscribed from all OVERTURE event reminders.",
                    components: [],
                    embeds: []
                });
            }

            const pending = {
                events: selectedEvents
            };

            pendingEventRegistrations.set(interaction.user.id, pending);

            return interaction.update({
                content:
                    `Selected: ${selectedEvents.map(type => EVENT_TYPES[type].label).join(", ")}\n\n` +
                    "Choose your timezone.",
                components: timezoneRows("event_panel_timezone"),
                embeds: []
            });
        }

        // TIMEZONE SELECTION
        if (interaction.isStringSelectMenu() &&
            interaction.customId.startsWith("event_panel_timezone:")) {

            const zone = interaction.values[0];
            const selected = TIMEZONES.find(item => item[1] === zone);
            const pending = pendingEventRegistrations.get(interaction.user.id);

            if (!selected || !pending) {
                pendingEventRegistrations.delete(interaction.user.id);

                return interaction.update({
                    content: "Registration expired. Please start again from the panel.",
                    components: [],
                    embeds: []
                });
            }

            pending.zone = zone;
            pending.city = selected[0];

            const reminderMenu = new StringSelectMenuBuilder()
                .setCustomId("event_panel_reminder")
                .setPlaceholder("Choose your reminder interval")
                .addOptions(
                    { label: "5 minutes before", value: "5" },
                    { label: "10 minutes before", value: "10" },
                    { label: "15 minutes before", value: "15" },
                    { label: "20 minutes before", value: "20" },
                    { label: "25 minutes before", value: "25" },
                    { label: "30 minutes before", value: "30" }
                );

            return interaction.update({
                content:
                    `Timezone: **${selected[0]} (${utcOffset(zone)})**\n\n` +
                    "Choose your reminder interval.",
                components: [
                    new ActionRowBuilder().addComponents(reminderMenu)
                ],
                embeds: []
            });
        }

        // SAVE REGISTRATION
        if (interaction.isStringSelectMenu() &&
            interaction.customId === "event_panel_reminder") {

            const pending = pendingEventRegistrations.get(interaction.user.id);
            const notifyMinutes = Number(interaction.values[0]);

            if (!pending || !pending.zone ||
                ![5, 10, 15, 20, 25, 30].includes(notifyMinutes)) {

                pendingEventRegistrations.delete(interaction.user.id);

                return interaction.update({
                    content: "Registration expired. Please start again.",
                    components: [],
                    embeds: []
                });
            }

            const user = getUserSubscriptions(interaction.user.id);

            // Remove subscriptions no longer selected.
            for (const type of Object.keys(user.events)) {
                if (!pending.events.includes(type)) {
                    delete user.events[type];
                }
            }

            // Save all selected events.
            for (const type of pending.events) {
                user.events[type] = {
                    zone: pending.zone,
                    city: pending.city,
                    notifyMinutes
                };
            }

            saveData();
            pendingEventRegistrations.delete(interaction.user.id);

            const labels = pending.events.map(type => EVENT_TYPES[type].label);

            let dmSent = true;

            try {
                const confirmation = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle("OVERTURE | Notifications Saved")
                    .setDescription(
                        labels.map(label => `• **${label}**`).join("\n") +
                        `\n\nTimezone: **${pending.city}**` +
                        `\nReminder: **${notifyMinutes} minutes before**`
                    )
                    .setFooter({ text: "OVERTURE | Event Notifications" })
                    .setTimestamp();

                await interaction.user.send({ embeds: [confirmation] });
            } catch (error) {
                dmSent = false;
                console.error("PANEL CONFIRMATION DM FAILED:", error);
            }

            return interaction.update({
                content:
                    "**Your event notification settings have been saved.**\n\n" +
                    labels.map(label => `• ${label}`).join("\n") +
                    `\n\nTimezone: **${pending.city}**` +
                    `\nReminder: **${notifyMinutes} minutes before**\n\n` +
                    (dmSent
                        ? "A confirmation was sent to your DMs."
                        : "Your settings were saved, but Discord blocked the confirmation DM."),
                components: [],
                embeds: []
            });
        }

    } catch (error) {
        console.error("INTERACTION ERROR:", error);

        const response = {
            content: "An error occurred while processing your request.",
            ephemeral: true
        };

        if (interaction.deferred || interaction.replied) {
            await interaction.followUp(response).catch(() => {});
        } else {
            await interaction.reply(response).catch(() => {});
        }
    }
});

// ==========================================
// WELCOME SYSTEM
// ==========================================

client.on("guildMemberAdd", async member => {
    if (member.guild.id !== SERVER_ID) return;

    try {
        const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID);

        if (!channel || !channel.isTextBased()) return;

        const welcomeEmbed = new EmbedBuilder()
            .setColor(PURPLE)
            .setTitle("WELCOME TO OVERTURE")
            .setDescription(
                `Welcome ${member} to the OVERTURE Discord Server!\n\n` +
                "Please take a moment to check out our announcements and read the server information."
            )
            .addFields(
                {
                    name: "In-Game Name",
                    value: "Please change discord name to in-game name for easier identification"
                },
                {
                    name: "Announcements",
                    value: `[View Server Announcements](https://discord.com/channels/${SERVER_ID}/${ANNOUNCEMENTS_CHANNEL_ID})`
                },
                {
                    name: "Read Me",
                    value: `[Read Server Information](https://discord.com/channels/${SERVER_ID}/${READ_ME_CHANNEL_ID})`
                }
            )
            .setThumbnail(member.user.displayAvatarURL())
            .setFooter({ text: "OVERTURE | Welcome Message" })
            .setTimestamp();

        await channel.send({ embeds: [welcomeEmbed] });
        console.log(`WELCOME MESSAGE SENT: ${member.user.tag}`);
    } catch (error) {
        console.error("WELCOME ERROR:", error);
    }
});

// ==========================================
// BOT READY
// ==========================================

client.once("clientReady", async () => {
    console.log("----------------------------------");
    console.log(`OVERTURE ONLINE: ${client.user.tag}`);
    console.log(`SERVER: ${GUILD_ID}`);
    console.log("WELCOME SYSTEM: ENABLED");
    console.log("EVENT SUBSCRIPTIONS: ENABLED");
    console.log("----------------------------------");

    const overturePresences = [
        { name: "Sword x Staff", type: ActivityType.Playing },
        { name: "OVERTURE", type: ActivityType.Watching },
        { name: "Commands", type: ActivityType.Listening }
    ];

    let presenceIndex = 0;

    const rotateOverturePresence = () => {
        const presence = overturePresences[presenceIndex];

        client.user.setActivity(presence.name, {
            type: presence.type
        });

        console.log(`OVERTURE PRESENCE: ${presence.type} ${presence.name}`);

        presenceIndex = (presenceIndex + 1) % overturePresences.length;
    };

    rotateOverturePresence();

    const presenceInterval = setInterval(rotateOverturePresence, 10000);
    presenceInterval.unref?.();

    try {
        await registerCommands();
        startEventScheduler();
        startTimerRefresh();
        console.log("EVENT SCHEDULER STARTED.");
    } catch (error) {
        console.error("STARTUP ERROR:", error);
    }
});

// ==========================================
// ERROR HANDLING
// ==========================================

client.on("error", error => {
    console.error("CLIENT ERROR:", error);
});

process.on("unhandledRejection", error => {
    console.error("UNHANDLED REJECTION:", error);
});

process.on("uncaughtException", error => {
    console.error("UNCAUGHT EXCEPTION:", error);
});

// ==========================================
// START OVERTURE
// ==========================================

if (!TOKEN || !CLIENT_ID || !GUILD_ID || !SERVER_ID || !WELCOME_CHANNEL_ID) {
    console.error("Missing required settings in .env");
    process.exit(1);
}

client.login(TOKEN).catch(error => {
    console.error("BOT LOGIN FAILED:", error);
    process.exit(1);
});


