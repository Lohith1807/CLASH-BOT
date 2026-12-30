const path = require("path");
const fs = require("fs");

// Global override: suppress all CoC API errors from console, only log real internal bugs
const originalConsoleError = console.error;
console.error = function (...args) {
  // Suppress our custom CocApiError and expected CoC errors — these are expected, user gets a reply
  if (args.some(arg =>
    (arg && arg.name === "CocApiError") ||
    (typeof arg === "string" && (
      arg.includes("Invalid Clan Tag") ||
      arg.includes("Invalid Player Tag") ||
      arg.includes("showWarClanDetail")
    )) ||
    (arg instanceof Error && (
      arg.message?.includes("Invalid Clan Tag") ||
      arg.message?.includes("Invalid Player Tag")
    ))
  )) return;

  // Suppress maintenance errors
  if (args.some(arg =>
    (arg instanceof Error && (arg.message === "API_MAINTENANCE_PAUSE" || (arg.response && arg.response.status === 503))) ||
    (typeof arg === "string" && (arg.includes("API_MAINTENANCE_PAUSE") || arg.includes("status code 503") || arg.includes("503 Service Unavailable")))
  )) return;

  // Suppress raw Axios errors from the CoC API
  if (args.some(arg =>
    arg instanceof Error && arg.config && arg.config.baseURL === "https://api.clashofclans.com/v1"
  )) return;

  // Everything else = real internal error, log fully
  originalConsoleError.apply(console, args);
};


const config = require("./config/config.js");
const {
  Client,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  Collection,
  PermissionsBitField,
  Events,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  ChannelType, PermissionFlagsBits, AttachmentBuilder } = require("discord.js");
const cheerio = require("cheerio");
const express = require("express");
const axios = require("axios");
const { createCanvas, loadImage } = require('@napi-rs/canvas');

let cachedWelcomeBackground = null;

const app = express();
const PORT = process.env.PORT || 3000;

app.get("/", (req, res) => {
  res.send("Clash Bot API is running!");
});

app.get("/proxy", async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) return res.status(400).send("No URL provided");

  const API_LOGS_ID = process.env.API_LOGS || "1482784031954305024";
  const logChannel = await client.channels.fetch(API_LOGS_ID).catch(() => null);

  const apiLogger = async (msg) => {
    if (msg) {
      const lower = msg.toLowerCase();
      const isTokenError = lower.includes("403") || lower.includes("forbidden") || lower.includes("access denied");
      const isIgnorable = lower.includes("coc api") || lower.includes("clash api") || lower.includes("fetch") ||
        lower.includes("timeout") || lower.includes("503") || lower.includes("504") ||
        lower.includes("502") || lower.includes("500") || lower.includes("network error") ||
        lower.includes("econnreset") || lower.includes("etimedout") || lower.includes("api_maintenance_pause");
      if (isIgnorable && !isTokenError) return;
    }
    if (logChannel) {
      await logChannel.send(`\`[API PROXY]\` ${msg}`).catch(() => null);
    }
  };

  try {
    const proxyFetch = require("./utils/proxyFetch");
    const data = await proxyFetch(targetUrl, apiLogger);
    res.send(data);
  } catch (error) {
    res.status(error.response?.status || 500).send(error.message);
  }
});

app.listen(PORT, () => {
  console.log(`🚀 API Server running on port ${PORT}`);
});

const { getEmoji } = require("./utils/emoji.js");
const { handleInteraction } = require("./utils/handler.js");

const COC_API_TOKEN = config.COC_API_TOKEN;
const DISCORD_TOKEN = config.DISCORD_TOKEN;
const PREFIX = config.PREFIX;

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.DirectMessages
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction, Partials.User, Partials.GuildMember]
});
client.activeTicketTimers = new Map();

function isBotOwner(user) {
  if (!user) return false;
  const userId = user.id || user;
  if (config.ADMIN_ROLE_IDS && config.ADMIN_ROLE_IDS.length > 0 && config.GUILD_ID) {
    const guild = client.guilds.cache.get(config.GUILD_ID);
    const guildMember = guild?.members.cache.get(userId);
    if (guildMember && config.ADMIN_ROLE_IDS.some(id => guildMember.roles.cache.has(id))) return true;
  }
  if (process.env.OWNER_ID && process.env.OWNER_ID === userId) return true;
  if (client.application?.owner) {
    if (client.application.owner.id === userId) return true;
    if (client.application.owner.members?.has(userId)) return true;
  }
  return false;
}


client.once(Events.ClientReady, async (c) => {
  console.log(`✅ Logged in as ${c.user.tag}`);
  await client.application?.fetch().catch(() => null);

  tools.coc.init(c); // Initialize cocManager with client for maintenance logs

  const { connectToDatabase } = require('./utils/mongodb.js');
  await connectToDatabase();

  if (process.platform !== "win32") {
    const { exec } = require("child_process");
    exec("npm cache clean --force", async (err) => {
      if (!err) {
        const logChannel = await c.channels.fetch("1507297950278221864").catch(() => null);
        if (logChannel) {
          await logChannel.send("🧹 Programmatically cleared npm cache to free up space on HostMyBot.").catch(() => null);
        }
      }
    });
  }

  client.user.setPresence({
    status: "dnd",
    activities: [
      {
        name: "Watching Blood Alliance !!",
        type: 3 // 👀 3 = Watching
      }
    ]
  });

  startWarMonitoring(c);
});

async function startWarMonitoring(client) {
  const emojiUtils = require("./utils/emoji.js");
  const mailCommand = require("./commands/discord/moderation/send-fwamails.js");
  const warmailCommand = require("./commands/discord/moderation/send-warmails.js");

  mailCommand.startAutoMonitoring(client, config, emojiUtils);
  warmailCommand.startAutoMonitoring(client, config, emojiUtils);
}

const tools = {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  coc: require("./utils/cocManager.js"),
  data: require("./utils/dataManager.js"),
  emoji: require("./utils/emoji.js"),
  config: config,
  client: client
};



const ticketHandler = require("./utils/tickets/ticketHandler.js");
client.once("ready", () => {
  if (ticketHandler.checkTimers) {
    ticketHandler.checkTimers(client, config, tools);
  }
});

const statsTracker = require("./utils/statsTracker.js");
statsTracker(client, config);



const clanTracker = require("./utils/clanTracker.js");
client.once("ready", () => {
  clanTracker.startClanTracker(client, config, tools.coc, tools.data);
});

const autoRoleManager = require("./utils/autoRoleManager.js");
client.once("ready", () => {
  autoRoleManager.startAutoRoleManager(client, config, tools.coc, tools.data);
});




const syncCommand = require("./commands/coc/war/sync.js");

client.on("messageCreate", async (message) => {
  if (message.author.bot) return;

  const isDM = !message.guild;
  if (isDM) {
    if (!isBotOwner(message.author)) return;

    const mainGuild = client.guilds.cache.get(config.GUILD_ID);
    if (mainGuild) {
      Object.defineProperty(message, 'guild', {
        value: mainGuild,
        writable: true,
        configurable: true
      });
      if (!message.member) {
        message.member = mainGuild.members.cache.get(message.author.id) || null;
      }
    }
  }

  if (client.activeTicketTimers && client.activeTicketTimers.has(message.channel.id)) {
    const ticketOwnerId = message.channel.topic;
    if (message.author.id === ticketOwnerId) {
      const timerData = client.activeTicketTimers.get(message.channel.id);
      if (timerData) {
        clearTimeout(timerData.timeout);
        client.activeTicketTimers.delete(message.channel.id);

        const tData = tools.data.getTicketTimers();
        if (tData[message.channel.id]) {
          delete tData[message.channel.id];
          tools.data.saveTicketTimers(tData);
        }

        await message.channel.send("✅ **Timer cancelled.** The ticket creator has replied.").catch(() => null);
      }
    }
  }
  if (message.content.startsWith("?")) {
    const args = message.content.slice(1).trim().split(/ +/);
    const commandName = args.shift().toLowerCase();

    if (commandName === "check") {
      try {
        const context = { ...tools, commandName, prefix: "?" };
        const command = require("./commands/discord/moderation/check.js");
        await command.execute(message, args, context);
      } catch (err) {
        console.error(err);
        message.channel.send("⚠️ There was an error executing that command.");
      }
      return;
    }
  }

  if (!message.content.startsWith(PREFIX)) return;

  const args = message.content.slice(PREFIX.length).trim().split(/ +/);
  const commandName = args.shift().toLowerCase();

  try {
    const context = { ...tools, commandName, prefix: PREFIX };

    if (commandName === "help"){
      const command = require("./commands/info/help.js");
      await command.execute(message, args, context);

    } else if (commandName === "ping") {
      const command = require("./commands/info/ping.js");
      await command.execute(message, args, context);

    } else if (commandName === "link") {
      const command = require("./commands/coc/profile/link.js");
      await command.execute(message, args, context);

    } else if (commandName === "profile" || commandName === "p") {
      const command = require("./commands/coc/profile/profile.js");
      await command.execute(message, args, context);

    } else if (commandName === "unlink") {
      const command = require("./commands/coc/profile/unlink.js");
      await command.execute(message, args, context);

    } else if (commandName === "as") {
      const command = require("./commands/discord/roles/as.js");
      await command.execute(message, args, context);
    } else if (commandName === "wel") {
      const command = require("./commands/discord/moderation/wel.js");
      await command.execute(message, args, context);
    } else if (commandName === "joinus" || commandName === "howtojoin") {
      const command = require("./commands/discord/moderation/joinus.js");
      await command.execute(message, args, context);
    } else if (commandName === "ww") {
      const command = require("./commands/coc/war/ww.js");
      await command.execute(message, args, context);
    } else if (commandName === "rww") {
      const command = require("./commands/coc/war/rww.js");
      await command.execute(message, args, context);
    } else if (commandName === "crinfo") {
      const command = require('./commands/discord/roles/crinfo.js');
      await command.execute(message, args, context);
    } else if (commandName === "reapply" || commandName === "re") {
      const command = require('./commands/discord/tickets/reapply.js');
      await command.execute(message, args, context);
    } else if (commandName === 'player') {
      const command = require('./commands/coc/profile/player.js');
      await command.execute(message, args, context);

    } else if (commandName === "clans" || commandName === "clan") {
      const command = require("./commands/coc/clan/clan.js");
      await command.execute(message, args, context);

    } else if (commandName === "r" || commandName === "rules") {
      const command = require("./commands/coc/clan/rules.js");
      await command.execute(message, args, context);

    } else if (commandName === "delc") {
      const command = require("./commands/discord/channel/delc.js");
      await command.run(message, args, context);

    } else if (commandName === "delete") {
      const command = require("./commands/discord/channel/delete.js");
      await command.run(message, args, context);

    } else if (commandName === "wel") {
      const command = require("./commands/discord/moderation/wel.js");
      await command.execute(message, args, context);

    } else if (commandName === "joinus" || commandName === "howtojoin") {
      const command = require("./commands/discord/moderation/joinus.js");
      await command.execute(message, args, context);

    } else if (commandName === "cwl") {
      const command = require("./commands/coc/war/cwl.js");
      await command.execute(message, args, context);
    } else if (commandName === "sync") {
      await syncCommand.execute(message, args, context);

    } else if (commandName === "compo") {
      const command = require("./commands/coc/clan/compo.js");
      await command.execute(message, args, context);

    } else if (commandName === "bases") {
      const command = require("./commands/coc/clan/bases.js");
      await command.execute(message, args, context);

    } else if (commandName === "fwa") {
      const command = require("./commands/coc/clan/fwa.js");
      await command.execute(message, args, context);

    } else if (commandName === "war" || commandName === "warweight") {
      const command = require("./commands/coc/war/warweight.js");
      await command.execute(message, args, context);

    } else if (commandName === "nickall") {
      const command = require("./commands/discord/roles/nickall.js");
      await command.execute(message, args, context);

    } else if (commandName === "testnick") {
      const user = message.mentions.users.first();
      if (!user) return message.channel.send("⚠️ Please mention a user.");
      const member = message.guild.members.cache.get(user.id);
      if (!member) return message.channel.send("⚠️ Member not found.");

      try {
        await member.setNickname("BLOOD | TEST");
        message.channel.send(`✅ Changed nickname for **${member.user.tag}**`);
      } catch (err) {
        message.channel.send(`❌ Error: \`${err.message}\``);
      }
    } else {
      const clanRolesData = tools.data.getClanRoles();
      const matchedClanTag = Object.keys(clanRolesData).find(tag => 
        clanRolesData[tag].nickName && clanRolesData[tag].nickName.toLowerCase() === commandName
      );
      if (matchedClanTag) {
        const command = require("./commands/discord/roles/forceclan.js");
        await command.execute(message, args, context, clanRolesData[matchedClanTag], matchedClanTag);
      }
    }

  } catch (err) {
    console.error(err);
    message.channel.send("⚠️ There was an error executing that command.");
  }
});
client.on("messageCreate", async (message) => {
  const prefix = "!";
  if (message.author.bot || !message.content.startsWith(prefix)) return;

  const isDM = !message.guild;
  if (isDM) {
    if (!isBotOwner(message.author)) return;

    const mainGuild = client.guilds.cache.get(config.GUILD_ID);
    if (mainGuild) {
      Object.defineProperty(message, 'guild', {
        value: mainGuild,
        writable: true,
        configurable: true
      });
      if (!message.member) {
        message.member = mainGuild.members.cache.get(message.author.id) || null;
      }
    }
  }

  const args = message.content.slice(prefix.length).trim().split(/ +/);
  const commandName = args.shift().toLowerCase();
  try {
    const context = { ...tools, commandName, prefix: prefix };

    if (commandName === "help") {
      const command = require("./commands/info/help.js");
      await command.execute(message, args, context);
    } else if (commandName === "ping") {
      const command = require("./commands/info/ping.js");
      await command.execute(message, args, context);
    } else if (commandName === "fwa") {
      const command = require("./commands/coc/clan/fwa.js");
      await command.execute(message, args, context);
    } else if (commandName === "bases") {
      const command = require("./commands/coc/clan/bases.js");
      await command.execute(message, args, context);
    } else if (commandName === "cwl") {
      const command = require("./commands/coc/war/cwl.js");
      await command.execute(message, args, context);

    } else if (commandName === "clan") {
      const command = require("./commands/coc/clan/clan.js");
      await command.execute(message, args, context);
    } else if (commandName === "r" || commandName === "rules") {
      const command = require("./commands/coc/clan/rules.js");
      await command.execute(message, args, context);
    } else if (commandName === "war" || commandName === "warweight") {
      const command = require("./commands/coc/war/warweight.js");
      await command.execute(message, args, context);
    } else if (commandName === "as") {
      const command = require("./commands/discord/roles/as.js");
      await command.execute(message, args, context);
    } else {
      const clanRolesData = tools.data.getClanRoles();
      const matchedClanTag = Object.keys(clanRolesData).find(tag => 
        clanRolesData[tag].nickName && clanRolesData[tag].nickName.toLowerCase() === commandName
      );
      if (matchedClanTag) {
        const command = require("./commands/discord/roles/forceclan.js");
        await command.execute(message, args, context, clanRolesData[matchedClanTag], matchedClanTag);
      }
    }
  } catch (err) {
    console.error(err);
    message.channel.send("⚠️ There was an error executing that command.");
  }
});


if (syncCommand.setupWarChecker) {
  syncCommand.setupWarChecker(client, config, tools.coc, tools.emoji, tools.EmbedBuilder);
}




const roleMention = '<@&1394230094675050616>';
const arrow = getEmoji("arrow");
const alaram = getEmoji("alaram");
const heart = getEmoji("heart");
function getRandomColor() {
  return Math.floor(Math.random() * 0xFFFFFF);
}




client.commands = new Collection();

function getCommandFiles(dir) {
  let files = [];
  if (!fs.existsSync(dir)) return files;
  const items = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of items) {
    const fullPath = path.join(dir, item.name);
    if (item.isDirectory()) {
      files = files.concat(getCommandFiles(fullPath));
    } else if (item.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }
  return files;
}

const commandFiles = getCommandFiles(path.resolve(__dirname, './commands'));
for (const file of commandFiles) {
  try {
    const command = require(file);
    if (command.data && command.data.name) {
      client.commands.set(command.data.name, command);
    }
  } catch (err) {
    console.error(`Failed to load command at ${file}:`, err.message);
  }
}

client.on("interactionCreate", async (interaction) => {
  try {
    const isDM = !interaction.guild;
    if (isDM) {
      if (!isBotOwner(interaction.user)) return;

      const mainGuild = client.guilds.cache.get(config.GUILD_ID);
      if (mainGuild) {
        Object.defineProperty(interaction, 'guild', {
          value: mainGuild,
          writable: true,
          configurable: true
        });
        if (!interaction.member) {
          interaction.member = mainGuild.members.cache.get(interaction.user.id) || null;
        }
      }
    }
    if (interaction.isButton() && interaction.customId.startsWith('view_welcome_details_')) {
      try { await interaction.deferReply({ flags: [MessageFlags.Ephemeral] }); } catch (err) { if (err.code !== 10062) console.error(err); return true; }
      const userId = interaction.customId.split('_')[3];
      const targetMember = await interaction.guild.members.fetch(userId).catch(() => null);
      const user = targetMember ? targetMember.user : await client.users.fetch(userId).catch(() => null);
      
      if (!user) {
        return interaction.editReply({ content: "⚠️ Could not fetch user details." });
      }

      const detailsEmbed = new EmbedBuilder()
        .setColor(getRandomColor())
        .setAuthor({ name: `${user.username}'s Details`, iconURL: user.displayAvatarURL({ dynamic: true }) })
        .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 512 }))
        .addFields(
          { name: "👤 Account Created", value: `<t:${Math.floor(user.createdTimestamp / 1000)}:R>`, inline: true },
          { name: "📥 Joined Server", value: targetMember && targetMember.joinedTimestamp ? `<t:${Math.floor(targetMember.joinedTimestamp / 1000)}:R>` : "Unknown", inline: true }
        )
        .setTimestamp();
        
      return interaction.editReply({ embeds: [detailsEmbed] });
    }

    // View Info button on leave messages (with pagination)
    if (interaction.isButton() && (interaction.customId.startsWith('view_leave_details_') || interaction.customId.startsWith('view_leave_page_'))) {
      const isPagination = interaction.customId.startsWith('view_leave_page_');
      let userId, page;

      if (isPagination) {
        try { await interaction.deferUpdate(); } catch (err) { if (err.code !== 10062) console.error(err); return; }
        const parts = interaction.customId.split('_'); // ['view', 'leave', 'page', userId, page]
        userId = parts[3];
        page = parseInt(parts[4], 10) || 0;
      } else {
        try { await interaction.deferReply({ flags: [MessageFlags.Ephemeral] }); } catch (err) { if (err.code !== 10062) console.error(err); return; }
        userId = interaction.customId.replace('view_leave_details_', '');
        page = 0;
      }

      const user = await client.users.fetch(userId).catch(() => null);

      const emojiUtils = require("./utils/emoji.js");
      const wrongEmoji = emojiUtils.getEmoji("wrongbox") || "❌";
      const cocEmoji = emojiUtils.getEmoji("coc") || "🎮";

      if (!user) {
        return interaction.editReply({ content: `${wrongEmoji} Could not fetch user details.` });
      }

      // Get linked accounts
      const dataManager = require("./utils/dataManager.js");
      const userData = dataManager.getUserData();
      const accounts = userData[userId] || [];

      const authorName = user.globalName && user.globalName !== user.username
        ? `${user.globalName} (@${user.username})'s Details`
        : `${user.tag || user.username}'s Details`;

      if (accounts.length === 0) {
        const detailsEmbed = new EmbedBuilder()
          .setColor(getRandomColor())
          .setAuthor({ name: authorName, iconURL: user.displayAvatarURL({ dynamic: true }) })
          .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 512 }))
          .addFields(
            { name: `${cocEmoji} Linked Players (0)`, value: `${wrongEmoji} *No linked Clash players yet.*\n\n**User ID:** ${userId}`, inline: false }
          )
          .setFooter({ text: `User ID: ${userId}` })
          .setTimestamp();

        return interaction.editReply({ embeds: [detailsEmbed], components: [] });
      }

      const PAGE_SIZE = 5;
      const totalPages = Math.ceil(accounts.length / PAGE_SIZE);
      page = Math.max(0, Math.min(page, totalPages - 1));

      const displayAccounts = accounts.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
      const cocManager = require("./utils/cocManager.js");
      const fetchPromises = displayAccounts.map(acc => cocManager.getPlayer(acc.tag).catch(() => null));
      const playerDetails = await Promise.all(fetchPromises);

      const lines = displayAccounts.map((acc, idx) => {
        const sno = page * PAGE_SIZE + idx + 1;
        const p = playerDetails[idx];
        const thEmoji = p?.townHallLevel ? (emojiUtils.getThEmoji(p.townHallLevel) || cocEmoji) : cocEmoji;
        const playerName = p?.name || acc.name || "Player";
        const playerTag = (p?.tag || acc.tag || "").replace('#', '');
        const playerUrl = `https://link.clashofclans.com/en?action=OpenPlayerProfile&tag=${playerTag}`;
        return `${sno}. ${thEmoji} [${playerName}](${playerUrl})`;
      });

      const fieldValue = `${lines.join("\n")}\n\n**User ID:** ${userId}`;
      const detailsEmbed = new EmbedBuilder()
        .setColor(getRandomColor())
        .setAuthor({ name: authorName, iconURL: user.displayAvatarURL({ dynamic: true }) })
        .setThumbnail(user.displayAvatarURL({ dynamic: true, size: 512 }))
        .addFields(
          { name: `${cocEmoji} Linked Players (${accounts.length})`, value: fieldValue.length > 1024 ? fieldValue.slice(0, 1020) + "..." : fieldValue, inline: false }
        )
        .setFooter({ text: totalPages > 1 ? `Page ${page + 1} of ${totalPages} • User ID: ${userId}` : `User ID: ${userId}` })
        .setTimestamp();

      let components = [];
      if (totalPages > 1) {
        const prevEmoji = emojiUtils.getEmojiObject('larrow') || emojiUtils.getEmojiObject('leftarrow');
        const nextEmoji = emojiUtils.getEmojiObject('rarrow');

        const prevBtn = new ButtonBuilder()
          .setCustomId(`view_leave_page_${userId}_${page - 1}`)
          .setLabel("Previous")
          .setStyle(ButtonStyle.Primary)
          .setDisabled(page <= 0);
        if (prevEmoji) prevBtn.setEmoji({ id: prevEmoji.id });

        const pageIndicator = new ButtonBuilder()
          .setCustomId(`view_leave_noop_${userId}`)
          .setLabel(`${page + 1} / ${totalPages}`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(true);

        const nextBtn = new ButtonBuilder()
          .setCustomId(`view_leave_page_${userId}_${page + 1}`)
          .setLabel("Next")
          .setStyle(ButtonStyle.Primary)
          .setDisabled(page >= totalPages - 1);
        if (nextEmoji) nextBtn.setEmoji({ id: nextEmoji.id });

        components = [new ActionRowBuilder().addComponents(prevBtn, pageIndicator, nextBtn)];
      }

      return interaction.editReply({ embeds: [detailsEmbed], components });
    }

    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (command) await command.execute(interaction, tools);
    } else if (interaction.isAutocomplete()) {
      const command = client.commands.get(interaction.commandName);
      if (command && command.autocomplete) {
        await command.autocomplete(interaction, tools);
      }
    } else {
      await handleInteraction(interaction, tools);
    }
  } catch (error) {
    if (error.code === 10062 || error.code === 40060) return;
    console.error("❌ Interaction Error:", error);
  }
});







const WELCOME_CHANNEL_ID = config.WELCOME_CHANNEL_ID || process.env.WELCOME_CHANNEL_ID || "1154293306637946890";
const SUPPORT_ROLE_ID = "1154276716982833154";
const LOG_CHANNEL_ID = config.LOG_CHANNEL_ID || "1410188192065257522";

function randomColor() {
  return Math.floor(Math.random() * 0xffffff);
}

async function sendLog(guild, embed) {
  const logChannel = guild.channels.cache.get(LOG_CHANNEL_ID) || await guild.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
  if (logChannel) await logChannel.send({ embeds: [embed] }).catch(() => null);
}


client.on(Events.GuildMemberAdd, async (member) => {
  const channel = member.guild.channels.cache.get(WELCOME_CHANNEL_ID) || await member.guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null);
  if (!channel) return;

  let welcomeImage;
  try {
    if (!cachedWelcomeBackground) {
      const bgPath = fs.existsSync('./assets/new welcome image.png')
        ? './assets/new welcome image.png'
        : fs.existsSync('./assets/images/new welcome image.png')
          ? './assets/images/new welcome image.png'
          : './assets/images/welcome image.png';
      cachedWelcomeBackground = await loadImage(bgPath);
    }

    const width = cachedWelcomeBackground.width;
    const height = cachedWelcomeBackground.height;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    ctx.drawImage(cachedWelcomeBackground, 0, 0, width, height);

    const avatarUrl = member.user.displayAvatarURL({ extension: 'png', size: 1024 });
    const avatar = await loadImage(avatarUrl);

    // Circle slot coordinates for new welcome banner: cx: 1232, cy: 390, radius: 151
    const centerX = 1232;
    const centerY = 390;
    const radius = 151;
    const avatarSize = radius * 2;
    const avatarX = centerX - radius;
    const avatarY = centerY - radius;

    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX, centerY, radius, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.clip();
    
    ctx.drawImage(avatar, avatarX, avatarY, avatarSize, avatarSize);
    
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();

    const buffer = await canvas.encode('jpeg');
    welcomeImage = new AttachmentBuilder(buffer, { name: 'welcome_image.jpg' });
  } catch (e) {
    console.error('Error generating canvas welcome image:', e);
    const fallbackPath = fs.existsSync('./assets/new welcome image.png') ? './assets/new welcome image.png' : './assets/images/welcome image.png';
    welcomeImage = new AttachmentBuilder(fallbackPath, { name: 'welcome_image.jpg' });
  }

  const embed = new EmbedBuilder()
    .setColor(randomColor())
    .setAuthor({ name: `✨ Welcome to 『✧ ${member.guild.name} ✧』`, iconURL: member.guild.iconURL({ dynamic: true, size: 1024 }) })
    .setDescription(
      `Welcome **${member.user.username}** to **『✧ Blood Alliance ✧』** ${getEmoji("heart")}\n\n` +
      `**═══ ${getEmoji("alaram")} Getting Started ═══**\n\n` +
      `${getEmoji("bluefwa")} **How to Join Us**\n` +
      `${getEmoji("parrow")} Head over to <#1565044921805705356> to learn how to join our alliance.\n\n` +
      `${getEmoji("book")} **Rules of Blood Alliance**\n` +
      `${getEmoji("parrow")} Please read and follow <#1154110353299492966> to keep our community organized.\n\n` +
      `${getEmoji("speaker")} **Event Updates**\n` +
      `${getEmoji("parrow")} Stay tuned to <#1154374955010633848> for upcoming events, important announcements, and clan updates.\n\n` +
      `**═══ ${getEmoji("chain")} Official Website ═══**\n\n` +
      `${getEmoji("bluedot")} **Blood Alliance Website**\n` +
      `${getEmoji("arrow")} [Click Here To redirect to webpage](https://blood-alliance.vercel.app)\n\n` +
      `**═══ ${getEmoji("cocfight")} Currently Recruiting ═══**\n` +
      `${require("./utils/dataManager.js").getRecruitingTHs().map(th => getEmoji(th.toLowerCase())).join(" ")}`
    )
    .setImage('attachment://welcome_image.jpg')
    .setFooter({ text: "⚔️ Blood Alliance | Stronger Together!", iconURL: member.user.displayAvatarURL({ dynamic: true, size: 1024 }) })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`view_welcome_details_${member.id}`)
      .setLabel("View details")
      .setStyle(ButtonStyle.Secondary)
      .setEmoji("📄")
  );

  await channel.send({
    content: `Hey ${member}! 🎉`,
    embeds: [embed],
    components: [row],
    files: [welcomeImage]
  }).catch(() => null);


});



const { log } = require("console");

async function getClanName(clanTag) {
  try {
    const url = `https://api.clashofclans.com/v1/clans/${encodeURIComponent(clanTag)}`;
    const response = await axios.get(url, {
      headers: {
        Authorization: `Bearer ${COC_API_TOKEN}`
      }
    });
    return response.data.name || clanTag;
  } catch (error) {
    console.error(`❌ Failed to fetch clan name for ${clanTag}:`, error?.response?.data?.message || error.message);
    return clanTag; // fallback
  }
}







client.on("guildMemberRemove", async (member) => {
  const channelId = config.LEAVE_CHANNEL_ID || process.env.LEAVE_CHANNEL_ID || "1154294780969373786";
  const channel = member.guild.channels.cache.get(channelId) || await member.guild.channels.fetch(channelId).catch(() => null);
  if (!channel) return;

  const emojiUtils = require("./utils/emoji.js");
  const bloodEmoji = emojiUtils.getEmoji("blood");
  const memEmoji = emojiUtils.getEmojiObject("mem");

  const userNickname = member.nickname || member.displayName || member.user?.displayName || member.user?.username || member.user?.tag;

  const embed = new EmbedBuilder()
    .setColor(Math.floor(Math.random() * 0xFFFFFF))
    .setTitle(`${bloodEmoji ? bloodEmoji + " " : ""}Member Left`)
    .setDescription(`${userNickname} (${member}) has left the server.`)
    .setThumbnail(member.user?.displayAvatarURL ? member.user.displayAvatarURL({ dynamic: true }) : null)
    .setFooter({ text: `User ID: ${member.id}` })
    .setTimestamp();

  const leaveRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`view_leave_details_${member.id}`)
      .setLabel("View Info")
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(memEmoji ? { id: memEmoji.id } : "👤")
  );

  channel.send({ embeds: [embed], components: [leaveRow] }).catch(() => { });
});


const CHANNEL_ID = "1398361418427793549";
const INTERVAL = 20 * 60 * 60 * 1000; // 20 hours in ms

client.once('ready', async () => {

  await deleteNonBotMessages(); // Run on startup
  setInterval(deleteNonBotMessages, INTERVAL); // Repeat every 22 hrs

  // Run FWA weight check on startup, then every 24 hours
  try {
    const fwaClanData = require("./utils/fwadata.js");
    if (fwaClanData && typeof fwaClanData.checkFWAWeights === "function") {
      console.log("🚀 Starting initial FWA weight tracker check...");
      fwaClanData.checkFWAWeights(client).catch(err => console.error("Error in FWA weight check startup:", err));
      setInterval(() => {
        console.log("⏰ Running scheduled FWA weight tracker check...");
        fwaClanData.checkFWAWeights(client).catch(err => console.error("Error in FWA weight check interval:", err));
      }, 24 * 60 * 60 * 1000);
    }
  } catch (err) {
    console.error("Failed to initialize FWA weight tracking scheduler:", err);
  }
});


async function deleteNonBotMessages() {
  const channel = await client.channels.fetch(CHANNEL_ID).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) {
    console.error("❌ Channel not found or not a text channel.");
    return;
  }

  try {
    let fetched;
    do {
      fetched = await channel.messages.fetch({ limit: 100 });

      const toDelete = fetched.filter(msg => !msg.author.bot);

      const recentMessages = toDelete.filter(
        msg => Date.now() - msg.createdTimestamp < 14 * 24 * 60 * 60 * 1000
      );

      if (recentMessages.size > 0) {
        await channel.bulkDelete(recentMessages, true).catch(err => {
          console.warn("⚠️ bulkDelete encountered an issue (likely some messages were already manually deleted):", err.message);
        });
        console.log(`🗑 Processed bulk deletion of ${recentMessages.size} recent non-bot messages from #${channel.name}`);
      }

      const oldMessages = toDelete.filter(
        msg => Date.now() - msg.createdTimestamp >= 14 * 24 * 60 * 60 * 1000
      );

      for (const msg of oldMessages.values()) {
        await msg.delete().catch(() => { });
      }

    } while (fetched.filter(msg => !msg.author.bot).size > 0);

  } catch (err) {
    console.error("⚠ Error deleting messages:", err);
  }
}

const welcomeManager = require("./utils/welcomeManager.js");
welcomeManager.startWelcomeManager(client, tools);

client.login(DISCORD_TOKEN);

require('./api.js')(client);

