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
    ButtonStyle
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
    registration: {
        label: "Registration",
        days: [0, 2, 4],
        hour: 8,
        minute: 30,
        endHour: 8,
        endMinute: 30,
        endDayOffset: 1
    },
    match: {
        label: "Matchmaking",
        days: [1, 3, 5],
        hour: 8,
        minute: 30
    },
    battle: {
        label: "Battle Phase",
        days: [1, 3, 5],
        hour: 10,
        minute: 0,
        endHour: 22,
        endMinute: 0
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
                eventNames: saved.eventNames || {}
            };
        }
    } catch (error) {
        console.error("DATA LOAD ERROR:", error);
    }

    return {
        subscriptions: {},
        sentNotifications: [],
        eventNames: {}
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
        .setDescription("Display all OVERTURE commands and descriptions."),

    new SlashCommandBuilder()
        .setName("links")
        .setDescription("View official Sword x Staff links and game resources."),

    new SlashCommandBuilder()
        .setName("events")
        .setDescription("Subscribe to OVERTURE event notifications.")
        .addStringOption(option =>
            option
                .setName("event_type")
                .setDescription("Choose the event you want notifications for.")
                .setRequired(true)
                .addChoices(
                    { name: "Registration", value: "registration" },
                    { name: "Matchmaking", value: "match" },
                    { name: "Battle Phase", value: "battle" }
                )
        )
        .addIntegerOption(option =>
            option
                .setName("notify_before")
                .setDescription("Choose when OVERTURE sends your reminder.")
                .setRequired(true)
                .addChoices(
                    { name: "5 minutes", value: 5 },
                    { name: "10 minutes", value: 10 },
                    { name: "15 minutes", value: 15 },
                    { name: "20 minutes", value: 20 },
                    { name: "25 minutes", value: 25 },
                    { name: "30 minutes", value: 30 }
                )
        ),

    new SlashCommandBuilder()
        .setName("event_debug")
        .setDescription("Administrative event debugging tools.")
        
        .addSubcommand(subcommand =>
            subcommand
                .setName("status")
                .setDescription("View event scheduler status.")
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("force_notify")
                .setDescription("Force an event reminder DM.")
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
            subcommand
                .setName("test_dm")
                .setDescription("Send a test DM to verify delivery.")
                .addUserOption(option =>
                    option.setName("user")
                        .setDescription("User receiving the test DM.")
                        .setRequired(true)
                )
        )
        .addSubcommand(subcommand =>
            subcommand
                .setName("reset_notification")
                .setDescription("Reset the next reminder for a user.")
                .addUserOption(option =>
                    option.setName("user")
                        .setDescription("User whose reminder will be reset.")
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
            subcommand
                .setName("restart_scheduler")
                .setDescription("Restart the event notification scheduler.")
        ),

    new SlashCommandBuilder()
        .setName("list")
        .setDescription("View and manage your private event subscriptions."),

    new SlashCommandBuilder()
        .setName("guild_events")
        .setDescription("Check the next Sword x Staff Guild Battle event.")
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
            "Use `/events` to choose an event and timezone."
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

    for (let offset = 0; offset < 8; offset++) {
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
client.on("interactionCreate", async interaction => {
    try {
        // SLASH COMMANDS

        if (interaction.isChatInputCommand()) {
            if (interaction.commandName === "commands") {
                const embed = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle("OVERTURE | Command Directory")
                    .setDescription(
                        "Here are all available OVERTURE commands and their functions."
                    )
                    .addFields(
                        {
                            name: "GENERAL COMMANDS",
                            value:
                                "`/commands` - Display this command directory.\n" +
                                "`/guild_events` - View upcoming Guild Battle events and start times.\n" +
                                "`/events` - Subscribe to event reminders and choose your notification time.\n" +
                                "`/list` - View, change, or remove your event subscriptions.\n" +
                                "`/links` - View official Sword x Staff social media, community, and download links."
                        },
                        {
                            name: "EVENT DEBUGGING",
                            value:
                                "`/event_debug status` - View scheduler status and upcoming events.\n" +
                                "`/event_debug force_notify` - Send a test event notification to a selected user.\n" +
                                "`/event_debug test_dm` - Test direct message delivery.\n" +
                                "`/event_debug reset_notification` - Reset a user's next scheduled reminder.\n" +
                                "`/event_debug restart_scheduler` - Restart the event notification scheduler."
                        }
                    )
                    .setFooter({ text: "OVERTURE | Command Directory" })
                    .setTimestamp();

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }

            if (interaction.commandName === "links") {
                const embed = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle("OVERTURE | Sword x Staff Links")
                    .setDescription(
                        "Official game pages, community resources, and download links."
                    )                    .addFields(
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
                    .setFooter({ text: "OVERTURE | Sword x Staff Resources" })
                    .setTimestamp();

                return interaction.reply({
                    embeds: [embed],
                    ephemeral: true
                });
            }

            if (interaction.commandName === "guild_events") {
                const eventMenu = new StringSelectMenuBuilder()
                    .setCustomId("guild_event_type")
                    .setPlaceholder("Choose a Guild Battle event")
                    .addOptions(
                        {
                            label: "Registration",
                            value: "registration",
                            description: "Check the next Registration start."
                        },
                        {
                            label: "Matchmaking",
                            value: "match",
                            description: "Check the next Matchmaking start."
                        },
                        {
                            label: "Battle Phase",
                            value: "battle",
                            description: "Check the next Battle Phase start."
                        }
                    );

                return interaction.reply({
                    content: "Select the Guild Battle event you want to check.",
                    components: [
                        new ActionRowBuilder().addComponents(eventMenu)
                    ],
                    ephemeral: true
                });
            }

            if (interaction.commandName === "events") {
                const type = interaction.options.getString("event_type");
                const notifyMinutes = interaction.options.getInteger("notify_before");
                const config = EVENT_TYPES[type];

                if (!config || ![5, 10, 15, 20, 25, 30].includes(notifyMinutes)) {
                    return interaction.reply({
                        content: "Invalid event or notification timing.",
                        ephemeral: true
                    });
                }

                return interaction.reply({
                    content:
                        `You selected **${config.label}**.\n` +
                        `Your reminder is set for **${notifyMinutes} minutes before** the event.\n\n` +
                        "Now choose your timezone to complete registration.",
                    components: timezoneRows(`event_timezone:${type}:${notifyMinutes}`),
                    ephemeral: true
                });
            }

            if (interaction.commandName === "event_debug") {


                const action = interaction.options.getSubcommand();

                if (action === "status") {
                    const subscriptions = Object.values(data.subscriptions)
                        .reduce((total, user) => total + Object.keys(user.events || {}).length, 0);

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
                        content: "The event scheduler has been restarted. The Discord bot remains online.",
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
                                    .setDescription("Your direct messages are working. OVERTURE successfully delivered this test message.")
                                    .setTimestamp()
                            ]
                        });

                        console.log(`DEBUG TEST DM SENT: ${target.tag}`);

                        return interaction.editReply(
                            `Test DM successfully sent to ${target.tag}.`
                        );
                    } catch (error) {
                        console.error("DEBUG TEST DM FAILED:", error);

                        return interaction.editReply(
                            `DM failed for ${target.tag}. Discord error: ${error.code || error.message}`
                        );
                    }
                }

                if (action === "force_notify") {
                    await interaction.deferReply({ ephemeral: true });

                    const target = interaction.options.getUser("user");
                    const type = interaction.options.getString("event_type");
                    const config = EVENT_TYPES[type];

                    if (!config) {
                        return interaction.editReply("Invalid event type.");
                    }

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
                                `This is a forced administrative notification.\n\n` +
                                `Event: **${config.label}**\n` +
                                `Scheduled reminder: **${selection.notifyMinutes || 5} minutes before**\n` +
                                `Timezone: **${selection.city}**`
                            )
                            .setFooter({ text: "OVERTURE | Administrative Test" })
                            .setTimestamp();

                        if (nextEvent) {
                            embed.addFields({
                                name: "Next Scheduled Start",
                                value: formatLocalEventTime(nextEvent.start, selection.zone)
                            });
                        }

                        await target.send({ embeds: [embed] });

                        console.log(
                            `FORCED EVENT DM SENT: ${target.tag} | ${config.label} | Admin: ${interaction.user.tag}`
                        );

                        return interaction.editReply(
                            `Forced ${config.label} notification successfully sent to ${target.tag}. This test did not change the scheduled reminder.`
                        );
                    } catch (error) {
                        console.error("FORCED EVENT DM FAILED:", error);

                        return interaction.editReply(
                            `Could not send the forced notification. Discord error: ${error.code || error.message}`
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
                            content: "No upcoming event was found.",
                            ephemeral: true
                        });
                    }

                    const eventKey = `${type}:${nextEvent.start.toISOString()}:${target.id}`;

                    data.sentNotifications = data.sentNotifications.filter(
                        key => key !== eventKey
                    );

                    saveData();
                    dmRetryAfter.delete(eventKey);

                    return interaction.reply({
                        content:
                            `Reminder status reset for ${target.tag}.\n` +
                            `Event: **${EVENT_TYPES[type].label}**\n` +
                            "The scheduler will attempt the reminder again at the user's selected notification time.",
                        ephemeral: true
                    });
                }
            }
            if (interaction.commandName === "list") {
                return interaction.reply({
                    embeds: [subscriptionEmbed(interaction.user.id)],
                    components: listEventMenu(interaction.user.id),
                    ephemeral: true
                });
            }
        }

        // TIMEZONE SELECTION

        if (interaction.isStringSelectMenu()) {

            // Guild Events: first dropdown selects event type.
            if (interaction.customId === "guild_event_type") {
                const type = interaction.values[0];

                if (!EVENT_TYPES[type]) {
                    return interaction.reply({
                        content: "Invalid event selection.",
                        ephemeral: true
                    });
                }

                return interaction.update({
                    content: `You selected **${EVENT_TYPES[type].label}**. Now select the timezone to view its next start time.`,
                    components: timezoneRows(`guild_event_timezone:${type}`)
                });
            }

            // Guild Events: second dropdown selects timezone.
            if (interaction.customId.startsWith("guild_event_timezone:")) {
                const [, type] = interaction.customId.split(":");
                const zone = interaction.values[0];

                const selected = TIMEZONES.find(item => item[1] === zone);
                const config = EVENT_TYPES[type];

                if (!selected || !config) {
                    return interaction.reply({
                        content: "Your selection was not recognized.",
                        ephemeral: true
                    });
                }

                const nextEvent = getUpcomingEvents().find(
                    event => event.type === type && event.start > new Date()
                );

                if (!nextEvent) {
                    return interaction.update({
                        content: "No upcoming event was found. Please try again.",
                        components: []
                    });
                }

                const now = new Date();
                const remaining = nextEvent.start.getTime() - now.getTime();

                const days = Math.floor(remaining / 86400000);
                const hours = Math.floor((remaining % 86400000) / 3600000);
                const minutes = Math.floor((remaining % 3600000) / 60000);

                const countdown = [
                    days ? `${days}d` : null,
                    hours ? `${hours}h` : null,
                    `${minutes}m`
                ].filter(Boolean).join(" ");

                const embed = new EmbedBuilder()
                    .setColor(PURPLE)
                    .setTitle(`Sword x Staff | ${config.label}`)
                    .setDescription(
                        `**Next ${config.label} Start**\n\n` +
                        `Date: **${formatLocalEventTime(nextEvent.start, zone).split(" at ")[0]}**\n` +
                        `Start time: **${formatLocalEventTime(nextEvent.start, zone)}**\n` +
                        `Timezone: **${selected[0]}**\n` +
                        `UTC offset: **${utcOffset(zone)}**\n\n` +
                        `Time remaining: **${countdown}**`
                    )
                    .setFooter({ text: "Sword x Staff | Guild Battle Schedule (UTC-5)" })
                    .setTimestamp();

                if (nextEvent.end) {
                    embed.addFields({
                        name: "Scheduled End",
                        value: `**${formatLocalEventTime(nextEvent.end, zone)}**`
                    });
                }

                return interaction.update({
                    content: "",
                    embeds: [embed],
                    components: []
                });
            }

            if (interaction.customId.startsWith("event_timezone:") ||
                interaction.customId.startsWith("list_timezone:")) {

                const parts = interaction.customId.split(":");
                const action = parts[0];
                const type = parts[1];
                const zone = interaction.values[0];
                const notifyMinutes = Number(parts[2]);

                const selected = TIMEZONES.find(item => item[1] === zone);

                if (!selected || !EVENT_TYPES[type]) {
                    return interaction.reply({
                        content: "Your selection was not recognized.",
                        ephemeral: true
                    });
                }

                if (action === "event_timezone") {
                    if (![5, 10, 15, 20, 25, 30].includes(notifyMinutes)) {
                        return interaction.reply({
                            content: "Invalid notification timing. Please run /events again.",
                            ephemeral: true
                        });
                    }

                    const user = getUserSubscriptions(interaction.user.id);

                    user.events[type] = {
                        zone,
                        city: selected[0],
                        notifyMinutes
                    };

                    saveData();

                    let confirmationSent = true;

                    try {
                        const confirmationEmbed = new EmbedBuilder()
                            .setColor(PURPLE)
                            .setTitle("OVERTURE | Registration Confirmed")
                            .setDescription(
                                `You are registered for **${EVENT_TYPES[type].label}** notifications.\n\n` +
                                `Timezone: **${selected[0]}**\n` +
                                `Reminder: **${notifyMinutes} minutes before the event**\n\n` +
                                "OVERTURE will send you a separate DM when your selected reminder time arrives."
                            )
                            .setFooter({ text: "OVERTURE | Event Notifications" })
                            .setTimestamp();

                        await interaction.user.send({ embeds: [confirmationEmbed] });

                        console.log(
                            `REGISTRATION DM SENT: ${interaction.user.tag} | ${EVENT_TYPES[type].label} | ${notifyMinutes} minutes`
                        );
                    } catch (dmError) {
                        confirmationSent = false;
                        console.error(
                            `REGISTRATION DM FAILED | User: ${interaction.user.id} | Code: ${dmError.code || "Unknown"} | ${dmError.message}`
                        );
                    }

                    const nextEvent = getUpcomingEvents().find(
                        item => item.type === type && item.start > new Date()
                    );

                    let nextStartText = "No upcoming start time found.";

                    if (nextEvent) {
                        nextStartText =
                            `Next start: **${formatLocalEventTime(nextEvent.start, zone)}**`;
                    }

                    return interaction.update({
                        content:
                            `Your **${EVENT_TYPES[type].label}** subscription has been saved.\n\n` +
                            `Timezone: **${selected[0]}**\n` +
                            `DM reminder: **${notifyMinutes} minutes before**\n` +
                            `${nextStartText}\n\n` +
                            (confirmationSent
                                ? "Your registration confirmation was sent to your DMs."
                                : "Your subscription was saved, but Discord blocked the confirmation DM. Check your DM privacy settings."),
                        components: []
                    });
                }

                const user = getUserSubscriptions(interaction.user.id);
                const previous = user.events[type] || {};

                user.events[type] = {
                    ...previous,
                    zone,
                    city: selected[0],
                    notifyMinutes: previous.notifyMinutes || 5
                };

                saveData();

                return interaction.update({
                    content:
                        `Your **${EVENT_TYPES[type].label}** timezone has been updated.\n` +
                        `Timezone: **${selected[0]}**\n` +
                        `DM reminder: **${user.events[type].notifyMinutes} minutes before**`,
                    embeds: [subscriptionEmbed(interaction.user.id)],
                    components: listEventMenu(interaction.user.id)
                });
            }

            if (interaction.customId === "list_manage_event") {
                const type = interaction.values[0];

                if (!getUserSubscriptions(interaction.user.id).events[type]) {
                    return interaction.update({
                        content: "You no longer have that subscription.",
                        embeds: [subscriptionEmbed(interaction.user.id)],
                        components: listEventMenu(interaction.user.id)
                    });
                }

                return interaction.update({
                    content: `Manage your **${EVENT_TYPES[type].label}** subscription.`,
                    embeds: [subscriptionEmbed(interaction.user.id)],
                    components: managementButtons(type)
                });
            }
        }

        // LIST BUTTONS

        if (interaction.isButton()) {
            const [action, type] = interaction.customId.split(":");

            if (!EVENT_TYPES[type]) return;

            const user = getUserSubscriptions(interaction.user.id);

            if (action === "list_change") {
                if (!user.events[type]) {
                    return interaction.reply({
                        content: "You are not subscribed to this event.",
                        ephemeral: true
                    });
                }

                return interaction.update({
                    content: `Choose your new timezone for **${EVENT_TYPES[type].label}**.`,
                    embeds: [],
                    components: timezoneRows(`list_timezone:${type}`)
                });
            }

            if (action === "list_remove") {
                delete user.events[type];

                if (Object.keys(user.events).length === 0) {
                    delete data.subscriptions[interaction.user.id];
                }

                saveData();

                return interaction.update({
                    content: `Your **${EVENT_TYPES[type].label}** subscription has been removed.`,
                    embeds: [],
                    components: []
                });
            }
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


