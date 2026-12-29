const { MessageFlags } = require('discord.js');
const { checkPermission } = require('../../../utils/checkPermission.js');

const tick = "1410137697300775026";
const tickEmoji = `<:tick:${tick}>`;
const cocfightt = "1410132596763131914";
const cocEmoji = `<a:cocfight:${cocfightt}>`;

function getRandomColor() {
    return Math.floor(Math.random() * 16777215);
}

function hasLeaderOrStaffPermission(member, config, data) {
    if (!member) return false;

    if (member.permissions && typeof member.permissions.has === "function") {
        try {
            if (member.permissions.has("Administrator") || member.permissions.has(8n)) return true;
        } catch (e) {}
    }

    const memberRoles = member.roles?.cache;
    if (!memberRoles) return false;

    const allowedRoleIds = [
        ...(config?.ADMIN_ROLE_IDS || []),
        ...(config?.STAFF_ROLE_IDS || []),
        ...(config?.ALL_STAFF_ROLE_IDS || []),
        config?.ALL_LEAD_ROLE_ID,
        config?.ALL_LEADS_ID,
        process.env.ALL_LEAD_ROLE_ID,
        process.env.ALL_LEADS_ID,
        "1394230094675050616", // FWA leads
        "1510301412280635585", // Crimson leads
        "1513940638909988874", // Server Moderator
        "1513942017196167389", // T-Moderator
        "1154276716982833154", // Staff
        "1466103376642314445", // All Staff
        "1511650426343133274", // All Staff 2
        config?.TRAINEE_ROLE_ID,
        config?.CWL_STAFF_ROLE_ID
    ].map(id => id ? id.toString().trim() : null).filter(Boolean);

    if (data && typeof data.getClanRoles === "function") {
        try {
            const clanRoles = data.getClanRoles();
            for (const tag in clanRoles) {
                if (clanRoles[tag]?.leaderRoleId) {
                    allowedRoleIds.push(clanRoles[tag].leaderRoleId.toString().trim());
                }
            }
        } catch (e) {}
    }

    if (typeof memberRoles.some === "function") {
        return memberRoles.some(r => allowedRoleIds.includes(r.id));
    }

    for (const [id] of memberRoles) {
        if (allowedRoleIds.includes(id)) return true;
    }

    return false;
}

module.exports = {
    name: "as",
    description: "Check Clash of Clans base and assign clan roles",
    async execute(message, args, context) {
        const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, coc, data, config } = context;
        if (message.deletable) message.delete().catch(() => { });

        if (!checkPermission('as', message)) {
            return message.channel.send("❌ You do not have permission to use this command.");
        }

        const errorEmbed = new EmbedBuilder()
            .setColor(getRandomColor())
            .setDescription(`<a:bluex:1410137736765243432> ❌ Kid try to utilize commands properly or learn how to use`);

        if (!args[0] && !message.mentions.users.first()) {
            return message.channel.send({ content: `${message.author}`, embeds: [errorEmbed] });
        }

        const mentionedUser = message.mentions.users.first();
        if (!mentionedUser) {
            let isValidTag = false;
            const tagRegex = /^#?[a-zA-Z0-9]{3,15}$/;
            if (tagRegex.test(args[0])) {
                try {
                    const tagToCheck = args[0].startsWith("#") ? args[0] : `#${args[0]}`;
                    const playerData = await coc.getPlayer(tagToCheck);
                    if (playerData && playerData.tag) {
                        isValidTag = true;
                    }
                } catch (e) {
                    isValidTag = false;
                }
            }

            if (!isValidTag) {
                return message.channel.send({ content: `${message.author}`, embeds: [errorEmbed] });
            }
        }

        let cleanTag, playerName;
        const targetUser = mentionedUser || message.author;
        const userdata = data.getUserData();
        const clanroles = data.getClanRoles();

        if (mentionedUser) {
            const linkedAccounts = userdata[mentionedUser.id];
            if (!linkedAccounts || linkedAccounts.length === 0) {
                return message.channel.send(`❌ ${mentionedUser} has no linked accounts.`);
            }

            if (linkedAccounts.length === 1) {
                cleanTag = linkedAccounts[0].tag.replace("#", "").toUpperCase();
                try {
                    const data = await coc.getPlayer(linkedAccounts[0].tag);
                    playerName = data.name;
                } catch (e) {
                    playerName = linkedAccounts[0].name;
                }
            } else {
                const options = [];
                for (const acc of linkedAccounts) {
                    let accName = acc.name;
                    try {
                        const data = await coc.getPlayer(acc.tag);
                        accName = data.name;
                    } catch (e) {
                    }
                    const cleanAccTag = acc.tag.replace("#", "").toUpperCase();
                    options.push({
                        label: `${accName || cleanAccTag} (#${cleanAccTag})`.slice(0, 100),
                        value: JSON.stringify({ tag: cleanAccTag, name: (accName || cleanAccTag).slice(0, 60) }).slice(0, 100)
                    });
                }

                // Discord allows max 25 options per select menu and max 5 action rows per message
                const rows = [];
                for (let i = 0; i < options.length && rows.length < 5; i += 25) {
                    const chunk = options.slice(i, i + 25);
                    const startNum = i + 1;
                    const endNum = i + chunk.length;
                    rows.push(
                        new ActionRowBuilder().addComponents(
                            new StringSelectMenuBuilder()
                                .setCustomId(`select-tag-${rows.length}`)
                                .setPlaceholder(options.length > 25 ? `Choose a Clash account (${startNum}-${endNum})` : "Choose a Clash account")
                                .addOptions(chunk)
                        )
                    );
                }

                const prompt = await message.channel.send({
                    content: `🔎 ${message.author}, please choose which account you want to check:`,
                    components: rows
                });

                const collector = prompt.createMessageComponentCollector({
                    filter: i => i.user.id === message.author.id && i.customId.startsWith("select-tag"),
                    max: 1,
                    time: 30000
                });

                collector.on("collect", async interaction => {
                    const chosen = JSON.parse(interaction.values[0]);
                    cleanTag = chosen.tag;
                    playerName = chosen.name;
                    try { await interaction.deferUpdate(); } catch (err) { if (err.code !== 10062) console.error(err); return true; }
                    prompt.delete().catch(() => { });
                    runCheck(cleanTag, playerName, targetUser, message, clanroles, context);
                });

                collector.on("end", collected => {
                    if (collected.size === 0) {
                        prompt.edit({ content: "❌ You didn't choose in time.", components: [] }).catch(() => { });
                    }
                });

                return;
            }
        } else {
            cleanTag = args[0].replace("#", "").toUpperCase();
            try {
                const data = await coc.getPlayer(`#${cleanTag}`);
                playerName = data.name;
            } catch (e) {
                for (const userId in userdata) {
                    const acc = userdata[userId].find(a => a.tag.replace("#", "").toUpperCase() === cleanTag);
                    if (acc) {
                        playerName = acc.name;
                        break;
                    }
                }
            }
        }

        runCheck(cleanTag, playerName, targetUser, message, clanroles, context);
    }
};

async function runCheck(cleanTag, playerName, targetUser, message, clanroles, context) {
    const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, coc, config, data } = context;
    const GLOBAL_ROLE_ID = config.GLOBAL_ROLE_ID;

    let playerData = null;
    try {
        playerData = await coc.getPlayer(`#${cleanTag}`);
        if (!playerName) playerName = playerData.name;
    } catch (e) {
        // Player fetch failed, we'll continue with defaults
    }

    const cosLink = `https://www.clashofstats.com/players/${cleanTag}/summary`;
    
    let clanField = "None";
    if (playerData && playerData.clan) {
        const clanLink = `https://link.clashofclans.com/en/?action=OpenClanProfile&tag=${encodeURIComponent(playerData.clan.tag)}`;
        clanField = `[${playerData.clan.name}](${clanLink})`;
    }

    const titleText = playerName ? `${playerName}  #${cleanTag}` : `Player #${cleanTag}`;

    const embed = new EmbedBuilder()
        .setColor(getRandomColor())
        .setTitle(titleText)
        .setDescription(`${cocEmoji} Please confirm base is correct and check CC.`)
        .addFields(
            { name: "Clash of Stats", value: `[View Stats](${cosLink})`, inline: true },
            { name: "Player Clan", value: clanField, inline: true },
            { name: "Actions", value: "⏳ Waiting for confirmation...", inline: false }
        )
        .setFooter({ text: `Please click the ✅ emoji if you are sure.`, iconURL: message.author.displayAvatarURL() });

    const verifyBtn = new ButtonBuilder()
        .setCustomId("cc_verify")
        .setEmoji(tick)
        .setStyle(ButtonStyle.Success);
    const row = new ActionRowBuilder().addComponents(verifyBtn);

    const sentMessage = await message.channel.send({ embeds: [embed], components: [row] });

    const invokerUserId = message.author.id;
    const filter = (interaction) => interaction.customId === "cc_verify" && !interaction.user.bot;
    const collector = sentMessage.createMessageComponentCollector({ filter, time: 60000 });

    collector.on("collect", async (interaction) => {
        const verifier = interaction.user;

        if (verifier.id !== invokerUserId) {
            await interaction.reply({
                embeds: [
                    new EmbedBuilder()
                        .setColor(0x5865F2)
                        .setDescription(`I think you can't wait, be calm or I will complaint too dexter 😢`)
                ],
                flags: [MessageFlags.Ephemeral]
            }).catch(() => {});
            return; // Don't consume the collector
        }

        try {
            const verifierMember = await message.guild.members.fetch(verifier.id);

            if (!hasLeaderOrStaffPermission(verifierMember, config, data)) {
                const deniedEmbed = EmbedBuilder.from(embed)
                    .spliceFields(2, 1, { name: "Actions", value: `❌ ${verifier.tag} does not have permission.`, inline: false })
                    .setColor(0xFF0000)
                    .setTimestamp();
                await interaction.update({ embeds: [deniedEmbed], components: [] });
                collector.stop();
                return;
            }
            
            try { await interaction.deferUpdate(); } catch (err) { if (err.code !== 10062) console.error(err); return true; }

            let targetMember;
            try {
                targetMember = await message.guild.members.fetch(targetUser.id);
            } catch (err) {
                if (err.code === 10007) {
                    await message.channel.send("❌ Player is not in the server.");
                    return;
                }
                console.error("Member fetch error:", err);
                await message.channel.send("❌ Unexpected error while fetching the player.");
                return;
            }

            const botMember = await message.guild.members.fetchMe();
            if (targetMember.roles.highest.position >= botMember.roles.highest.position) {
                const errorMsg = "❌ Cannot modify user: they have a higher or equal role than the bot.";
                await message.channel.send(errorMsg);

                const embedError = EmbedBuilder.from(embed)
                    .spliceFields(2, 1, { name: "Actions", value: errorMsg, inline: false })
                    .setColor(0xFF0000)
                    .setTimestamp();

                await sentMessage.edit({ embeds: [embedError], components: [] });
                return;
            }

            let playerData;
            let results = [];
            try {
                playerData = await coc.getPlayer(`#${cleanTag}`);
            } catch (error) {
                results.push(`❌ Could not fetch player data for \`#${cleanTag}\`. Make sure the tag is valid Noob.`);
                const errorEmbed = EmbedBuilder.from(embed)
                    .spliceFields(2, 1, { name: "Actions", value: results.join("\n"), inline: false })
                    .setColor(0xFF0000)
                    .setTimestamp();
                await sentMessage.edit({ embeds: [errorEmbed], components: [] });
                collector.stop();
                return;
            }

            if (!playerData.clan) {
                results.push("⚠ Player is not in any clan.");
            } else {
                const clanTag = playerData.clan.tag;
                const clanInfo = clanroles[clanTag];
                if (clanInfo) {
                    const role = message.guild.roles.cache.get(clanInfo.roleId);
                    if (role) {
                        const rolesToAdd = [role];
                        const familyRoleId = config.FAMILY_ROLE_ID || "1528073821343584387";
                        let extraRole = message.guild.roles.cache.get(familyRoleId);
                        if (!extraRole) {
                            extraRole = await message.guild.roles.fetch(familyRoleId).catch(() => null);
                        }
                        if (extraRole) {
                            rolesToAdd.push(extraRole);
                        } else {
                            rolesToAdd.push(familyRoleId);
                        }

                        await targetMember.roles.add(rolesToAdd)
                            .then(() => {
                                results.push(`${tickEmoji} Added role **${role.name}**.`);
                                if (extraRole) {
                                    results.push(`${tickEmoji} Added role **${extraRole.name}**.`);
                                } else {
                                    results.push(`${tickEmoji} Added role **${familyRoleId}**.`);
                                }
                            })
                            .catch(() => results.push("⚠️ Failed to add clan roles."));
                    } else {
                        results.push("⚠️ Clan role not found.");
                    }
                    
                    if ((playerData.role === 'coLeader' || playerData.role === 'leader') && clanInfo.leaderRoleId) {
                        const leaderRole = message.guild.roles.cache.get(clanInfo.leaderRoleId);
                        if (leaderRole) {
                            await targetMember.roles.add(leaderRole)
                                .then(() => results.push(`${tickEmoji} Added role **${leaderRole.name}**.`))
                                .catch(() => results.push("⚠️ Failed to add leader role."));
                        }
                    }

                    // Automatically add/update player in /clan-members data for this clan
                    if (data && typeof data.addClanMember === "function") {
                        try {
                            data.addClanMember(clanTag, {
                                tag: playerData.tag,
                                name: playerData.name,
                                thLevel: playerData.townHallLevel,
                                role: playerData.role || "member"
                            });
                            results.push(`${tickEmoji} Added to **/clan-members** roster.`);
                        } catch (cmErr) {
                            console.error("Error adding to clan-members in ;as:", cmErr);
                        }
                    }
                } else {
                    results.push("⚠️ Clan is not registered.");
                }
            }

            // Assign TH role based on selected account's Town Hall level
            if (playerData && playerData.townHallLevel && data && typeof data.getThRoles === "function") {
                const thRoles = data.getThRoles();
                const thRoleId = thRoles[String(playerData.townHallLevel)];
                if (thRoleId) {
                    let thRole = message.guild.roles.cache.get(thRoleId);
                    if (!thRole) {
                        thRole = await message.guild.roles.fetch(thRoleId).catch(() => null);
                    }
                    if (thRole) {
                        await targetMember.roles.add(thRole)
                            .then(() => results.push(`${tickEmoji} Added TH${playerData.townHallLevel} role (**${thRole.name}**).`))
                            .catch(() => results.push(`⚠️ Failed to add TH${playerData.townHallLevel} role.`));
                    } else {
                        results.push(`⚠️ TH${playerData.townHallLevel} role not found.`);
                    }
                }
            }

            if (targetMember.roles.cache.has(GLOBAL_ROLE_ID)) {
                await targetMember.roles.remove(GLOBAL_ROLE_ID)
                    .then(() => results.push(`${tickEmoji} Removed Global role.`))
                    .catch(() => results.push("⚠️ Could not remove Global role."));
            }

            const REAPPLY_ROLE_ID = config.REAPPLY_ROLE_ID || "1523186839509401701";
            if (targetMember.roles.cache.has(REAPPLY_ROLE_ID)) {
                await targetMember.roles.remove(REAPPLY_ROLE_ID)
                    .then(() => results.push(`${tickEmoji} Removed Re-Apply role.`))
                    .catch(() => results.push("⚠️ Could not remove Re-Apply role."));
            }

            // Check if user is staff (all staff role or staff roles)
            const ALL_STAFF_ROLE_IDS = (config.ALL_STAFF_ROLE_IDS || []).map(id => id.trim()).filter(Boolean);
            const STAFF_ROLE_IDS = (config.STAFF_ROLE_IDS || []).map(id => id.trim()).filter(Boolean);

            const fallbackAllStaff = ["1466103376642314445", "1511650426343133274"];
            const fallbackStaff = ["1513940638909988874", "1513942017196167389", "1154276716982833154"];

            const allStaffIds = ALL_STAFF_ROLE_IDS.length > 0 ? ALL_STAFF_ROLE_IDS : fallbackAllStaff;
            const staffIds = STAFF_ROLE_IDS.length > 0 ? STAFF_ROLE_IDS : fallbackStaff;

            const hasStaffRole = targetMember.roles.cache.some(r => 
                allStaffIds.includes(r.id) || 
                staffIds.includes(r.id) ||
                r.name.toLowerCase().includes("staff")
            );

            if (hasStaffRole) {
                results.push("⚠️ Nickname updation skipped , He/she is a staff at Blood");
            } else {
                const clanNicks = [];
                for (const [tag, info] of Object.entries(clanroles)) {
                    if (info.roleId && targetMember.roles.cache.has(info.roleId)) {
                        if (info.nickName && !clanNicks.includes(info.nickName)) {
                            clanNicks.push(info.nickName);
                        }
                    }
                }
                if (playerData.clan) {
                    const clanInfo = clanroles[playerData.clan.tag];
                    if (clanInfo && clanInfo.nickName && !clanNicks.includes(clanInfo.nickName)) {
                        clanNicks.push(clanInfo.nickName);
                    }
                }
                const clanNickStr = clanNicks.join(' • ');
                let newNickname = clanNickStr 
                    ? `BLOOD | ${playerName || targetMember.user.username} • ${clanNickStr}` 
                    : `BLOOD | ${playerName || targetMember.user.username}`;

                if (newNickname.length > 32) {
                    newNickname = newNickname.substring(0, 32);
                }

                await targetMember.setNickname(newNickname)
                    .then(() => results.push(`${tickEmoji} Nickname updated.`))
                    .catch(err => {
                        if (err.code === 50013) {
                            results.push("⚠️ Missing Permissions to change nickname.");
                        } else {
                            results.push(`⚠️ Could not change nickname: ${err.message}`);
                        }
                        console.error("Nickname error:", err);
                    });
            }



            results.push(`${tickEmoji} Verified by ${verifier.tag}`);

            const updatedEmbed = EmbedBuilder.from(embed)
                .spliceFields(2, 1, { name: "Actions", value: results.join("\n"), inline: false })
                .setColor(getRandomColor())
                .setTimestamp();

            await sentMessage.edit({ embeds: [updatedEmbed], components: [] });
            collector.stop('verified');
        } catch (err) {
            console.error(err);
        }
    });

    collector.on("end", (collected, reason) => {
        if (reason !== 'verified') {
            const expiredEmbed = EmbedBuilder.from(embed)
                .spliceFields(2, 1, { name: "Actions", value: "⌛ Timed out without confirmation.", inline: false })
                .setColor(getRandomColor())
                .setTimestamp();
            sentMessage.edit({ embeds: [expiredEmbed], components: [] }).catch(() => { });
        }
    });
}