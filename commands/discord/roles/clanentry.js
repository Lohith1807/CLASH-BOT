const { SlashCommandBuilder, EmbedBuilder, PermissionFlagsBits, ChannelType, PermissionsBitField, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { checkPermission } = require('../../../utils/checkPermission.js');
const fs = require("fs");
const path = require("path");
const emojiUtils = require("../../../utils/emoji.js");
module.exports = {
    data: new SlashCommandBuilder()
        .setName("clanentry")
        .setDescription("Add or update a clan entry with role, channels, leaders, and type")
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addStringOption(option =>
            option.setName("clantag")
                .setDescription("Clan tag (e.g. #CYQVL002)")
                .setRequired(true)
        )

        .addStringOption(option =>
            option.setName("nickname")
                .setDescription("Short nickname for the clan (e.g. BB, TL)")
                .setRequired(true)
        )
        .addStringOption(option =>
            option.setName("clanstatus")
                .setDescription("Clan status")
                .setRequired(true)
                .addChoices(
                    { name: "Official", value: "official" },
                    { name: "Unofficial", value: "unofficial" }
                )
        )
        .addStringOption(option =>
            option.setName("clantype")
                .setDescription("Clan type")
                .setRequired(true)
                .addChoices(
                    { name: "FWA", value: "fwa" },
                    { name: "War", value: "war" }
                )
        )
        .addStringOption(option =>
            option.setName("welcomemessage")
                .setDescription("Send welcome message when member joins?")
                .setRequired(true)
                .addChoices(
                    { name: "Yes", value: "yes" },
                    { name: "No", value: "no" }
                )
        )

        .addUserOption(option =>
            option.setName("leader")
                .setDescription("Leader of this clan")
                .setRequired(true)
        )
        .addUserOption(option =>
            option.setName("coleader1")
                .setDescription("Co-Leader 1")
                .setRequired(true)
        )
        .addUserOption(option =>
            option.setName("coleader2")
                .setDescription("Co-Leader 2")
                .setRequired(false)
        )
        .addUserOption(option =>
            option.setName("coleader3")
                .setDescription("Co-Leader 3")
                .setRequired(false)
        )
        .addUserOption(option =>
            option.setName("coleader4")
                .setDescription("Co-Leader 4")
                .setRequired(false)
        ),

    async execute(interaction, context) {
        try {
            const { data: dataManager, config } = context;
            if (!checkPermission('clanentry', interaction)) {
                return interaction.reply({ content: "❌ You do not have permission to use this command.", flags: [MessageFlags.Ephemeral] });
            }

            try { await interaction.deferReply({ flags: [MessageFlags.Ephemeral] }); } catch (err) { if (err.code !== 10062) console.error(err); return true; }

            const botMember = await interaction.guild.members.fetchMe();
            if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles) || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
                return interaction.editReply({ content: "❌ I do not have sufficient permissions (**Manage Roles** and **Manage Channels**) to complete this setup." });
            }

            var clanTag = interaction.options.getString("clantag").toUpperCase();
            if (!clanTag.startsWith("#")) clanTag = "#" + clanTag;


            var nickName = interaction.options.getString("nickname");
            var clanStatus = interaction.options.getString("clanstatus");
            var clanType = interaction.options.getString("clantype");
            var welcomeMsgOpt = interaction.options.getString("welcomemessage");
            var leader = interaction.options.getUser("leader");
            var co1 = interaction.options.getUser("coleader1");
            var co2 = interaction.options.getUser("coleader2") || null;
            var co3 = interaction.options.getUser("coleader3") || null;
            var co4 = interaction.options.getUser("coleader4") || null;


            var clanroles = dataManager.getClanRoles();
            var existing = clanroles[clanTag] || {};

            let officialClanName = nickName; // Fallback to nickname
            try {
                const cocData = await context.coc.getClan(clanTag);
                if (cocData && cocData.name) {
                    officialClanName = cocData.name;
                }
            } catch (err) {
                console.warn(`⚠️ Could not fetch clan data for ${clanTag}:`, err.message);
            }

            var finalStatus = clanStatus || existing.clanStatus || "official";
            var finalType = clanType || existing.clanType || "fwa";

            var leaders = existing.leaders || [];
            if (leader) {
                leaders = ["<@" + leader.id + ">"];
            }

            var coLeaders = existing.coLeaders || [];
            var newCoLeaders = [];
            if (co1) newCoLeaders.push("<@" + co1.id + ">");
            if (co2) newCoLeaders.push("<@" + co2.id + ">");
            if (co3) newCoLeaders.push("<@" + co3.id + ">");
            if (co4) newCoLeaders.push("<@" + co4.id + ">");
            if (newCoLeaders.length > 0) {
                coLeaders = newCoLeaders;
            }

            const statusEmbed = new EmbedBuilder()
                .setTitle("Clan Setup in Progress...")
                .setColor("Blue")
                .setDescription("⏳ **Creating Roles...**")
                .setTimestamp();

            await interaction.editReply({ embeds: [statusEmbed] });

            let finalRoleId, finalChannelId, finalMailChannelId, finalLeadChannelId, finalFeedChannelId;
            let setupWarnings = [];

            let leaderIconPath = path.join(__dirname, "../../../assets/leader.png");
            let memberIconPath = path.join(__dirname, "../../../assets/member.png");

            const canAddRoleIcon = Boolean(interaction.guild.features && interaction.guild.features.includes("ROLE_ICONS"));

            const createRoleSafely = async (options) => {
                const roleOptions = { ...options };
                if (!canAddRoleIcon && roleOptions.icon) {
                    delete roleOptions.icon;
                }
                try {
                    return await interaction.guild.roles.create(roleOptions);
                } catch (err) {
                    if (roleOptions.icon) {
                        console.warn(`Could not create role "${roleOptions.name}" with icon:`, err.message);
                        delete roleOptions.icon;
                        setupWarnings.push(`⚠️ Skipped role icon for "${roleOptions.name}" (server boost level insufficient or expired).`);
                        return await interaction.guild.roles.create(roleOptions);
                    }
                    throw err;
                }
            };

            let leaderRoleOptions = {
                name: `〢・🩸${officialClanName} Leader`,
                color: 0xfd0303,
                hoist: true,
                reason: `Automated setup for ${clanTag}`
            };
            if (canAddRoleIcon && fs.existsSync(leaderIconPath)) {
                leaderRoleOptions.icon = leaderIconPath;
            }

            let leaderRole = await createRoleSafely(leaderRoleOptions);

            let memberRoleOptions = {
                name: `〢・🩸${officialClanName} Member`,
                color: 0xe99898,
                hoist: true,
                reason: `Automated setup for ${clanTag}`
            };
            if (canAddRoleIcon && fs.existsSync(memberIconPath)) {
                memberRoleOptions.icon = memberIconPath;
            }

            let memberRole = await createRoleSafely(memberRoleOptions);
            finalRoleId = memberRole.id;

            const assignRoles = async (user) => {
                if (!user) return;
                try {
                    const guildMember = await interaction.guild.members.fetch(user.id).catch(() => null);
                    if (guildMember) {
                        await guildMember.roles.add(leaderRole).catch(err => {
                            console.warn(`Could not add leader role to ${user.id}:`, err.message);
                            setupWarnings.push(`⚠️ Could not add Leader role to <@${user.id}>`);
                        });
                        await guildMember.roles.add(memberRole).catch(err => {
                            console.warn(`Could not add member role to ${user.id}:`, err.message);
                            setupWarnings.push(`⚠️ Could not add Member role to <@${user.id}>`);
                        });
                    } else {
                        setupWarnings.push(`⚠️ Could not find user <@${user.id}> in the server.`);
                    }
                } catch (err) {
                    console.warn(`Error fetching member ${user.id}:`, err.message);
                    setupWarnings.push(`⚠️ Error processing <@${user.id}>: ${err.message}`);
                }
            };

            await assignRoles(leader);
            if (co1) await assignRoles(co1);
            if (co2) await assignRoles(co2);
            if (co3) await assignRoles(co3);
            if (co4) await assignRoles(co4);

            let roleMsg = "✅ **Roles created successfully.**";
            if (setupWarnings.length > 0) {
                roleMsg += "\n\n**Warnings:**\n" + setupWarnings.join("\n");
            }
            statusEmbed.setDescription(roleMsg + "\n\n⏳ **Creating Category and Channels...**");
            await interaction.editReply({ embeds: [statusEmbed] });

            const overwrites = [
                {
                    id: interaction.guild.roles.everyone.id,
                    deny: [PermissionsBitField.Flags.ViewChannel]
                }
            ];

            const category = await interaction.guild.channels.create({
                name: `╭───𒌋${officialClanName.toUpperCase()} 𒀖`,
                type: ChannelType.GuildCategory,
                permissionOverwrites: overwrites
            });

            const leadChan = await interaction.guild.channels.create({
                name: "〢🔱┃𝗟𝗲𝗮𝗱𝗲𝗿-𝗦𝗵𝗶𝗽-𝗖𝗵𝗮𝘁",
                type: ChannelType.GuildText,
                parent: category.id,
                permissionOverwrites: [
                    ...overwrites,
                    {
                        id: leaderRole.id,
                        allow: [
                            PermissionsBitField.Flags.ViewChannel,
                            PermissionsBitField.Flags.SendMessages,
                            PermissionsBitField.Flags.ReadMessageHistory,
                            PermissionsBitField.Flags.ManageMessages,
                            PermissionsBitField.Flags.AttachFiles,
                            PermissionsBitField.Flags.MentionEveryone
                        ]
                    }
                ]
            });
            finalLeadChannelId = leadChan.id;

            const mailChan = await interaction.guild.channels.create({
                name: "〢📪┃𝗖𝗹𝗮𝗻-𝗠𝗮𝗶𝗹𝘀",
                type: ChannelType.GuildText,
                parent: category.id,
                permissionOverwrites: [
                    ...overwrites,
                    {
                        id: leaderRole.id,
                        allow: [
                            PermissionsBitField.Flags.ViewChannel,
                            PermissionsBitField.Flags.SendMessages,
                            PermissionsBitField.Flags.ReadMessageHistory,
                            PermissionsBitField.Flags.ManageMessages,
                            PermissionsBitField.Flags.AttachFiles,
                            PermissionsBitField.Flags.MentionEveryone
                        ]
                    },
                    {
                        id: memberRole.id,
                        allow: [
                            PermissionsBitField.Flags.ViewChannel,
                            PermissionsBitField.Flags.ReadMessageHistory
                        ],
                        deny: [
                            PermissionsBitField.Flags.SendMessages,
                            PermissionsBitField.Flags.ManageMessages
                        ]
                    }
                ]
            });
            finalMailChannelId = mailChan.id;

            const membersChan = await interaction.guild.channels.create({
                name: "〢🏡┃𝗖𝗹𝗮𝗻-𝗠𝗲𝗺𝗯𝗲𝗿𝘀",
                type: ChannelType.GuildText,
                parent: category.id,
                permissionOverwrites: [
                    ...overwrites,
                    {
                        id: leaderRole.id,
                        allow: [
                            PermissionsBitField.Flags.ViewChannel,
                            PermissionsBitField.Flags.SendMessages,
                            PermissionsBitField.Flags.ReadMessageHistory,
                            PermissionsBitField.Flags.ManageMessages,
                            PermissionsBitField.Flags.AttachFiles,
                            PermissionsBitField.Flags.MentionEveryone,
                            PermissionsBitField.Flags.AddReactions
                        ]
                    },
                    {
                        id: memberRole.id,
                        allow: [
                            PermissionsBitField.Flags.ViewChannel,
                            PermissionsBitField.Flags.SendMessages,
                            PermissionsBitField.Flags.ReadMessageHistory,
                            PermissionsBitField.Flags.AttachFiles,
                            PermissionsBitField.Flags.MentionEveryone,
                            PermissionsBitField.Flags.AddReactions
                        ],
                        deny: [PermissionsBitField.Flags.ManageMessages]
                    }
                ]
            });
            finalChannelId = membersChan.id;

            const feedChan = await interaction.guild.channels.create({
                name: "〢📰┃𝖈𝖑𝖆𝖓-𝖋𝖊𝖊𝖉",
                type: ChannelType.GuildText,
                parent: category.id,
                permissionOverwrites: [
                    ...overwrites,
                    {
                        id: leaderRole.id,
                        allow: [
                            PermissionsBitField.Flags.ViewChannel,
                            PermissionsBitField.Flags.SendMessages,
                            PermissionsBitField.Flags.ReadMessageHistory,
                            PermissionsBitField.Flags.AttachFiles,
                            PermissionsBitField.Flags.MentionEveryone
                        ]
                    },
                    {
                        id: memberRole.id,
                        allow: [
                            PermissionsBitField.Flags.ViewChannel,
                            PermissionsBitField.Flags.ReadMessageHistory
                        ],
                        deny: [
                            PermissionsBitField.Flags.SendMessages,
                            PermissionsBitField.Flags.ManageMessages
                        ]
                    }
                ]
            });
            finalFeedChannelId = feedChan.id;

            let chanMsg = "✅ **Channels created successfully.**";
            if (setupWarnings.length > 0) {
                chanMsg += "\n\n**Warnings:**\n" + setupWarnings.join("\n");
            }
            statusEmbed.setDescription(chanMsg + "\n\n⏳ **Finalizing setup and saving data...**");
            await interaction.editReply({ embeds: [statusEmbed] });

            clanroles[clanTag] = {
                roleId: finalRoleId,
                leaderRoleId: leaderRole.id,
                channelId: finalChannelId,
                mailChannelId: finalMailChannelId,
                leadChannelId: finalLeadChannelId,
                feedChannelId: finalFeedChannelId,
                clanStatus: finalStatus,
                clanType: finalType,
                welcomeMessage: (welcomeMsgOpt === "yes")
            };

            if (nickName) clanroles[clanTag].nickName = nickName;
            if (leaders.length > 0) clanroles[clanTag].leaders = leaders;
            if (coLeaders.length > 0) clanroles[clanTag].coLeaders = coLeaders;

            dataManager.saveClanRoles(clanroles);

            // Automatically add or sync clan entry in clanrules.json with basic rules and official clan name
            try {
                if (typeof dataManager.addClanRuleEntry === 'function') {
                    dataManager.addClanRuleEntry(clanTag, {
                        name: officialClanName,
                        nickName: nickName,
                        clanType: finalType
                    });
                }
            } catch (err) {
                console.error(`[ClanEntry] Error adding clan rules entry for ${clanTag}:`, err.message);
            }

            // If registered clan is an FWA clan, automatically add to ww.json for war weight reminders
            if (finalType && finalType.toLowerCase() === "fwa") {
                try {
                    const wwPath = path.join(__dirname, "../../../data/ww.json");
                    let wwData = {};
                    if (fs.existsSync(wwPath)) {
                        try {
                            wwData = JSON.parse(fs.readFileSync(wwPath, "utf8"));
                        } catch (e) {}
                    }
                    if (!wwData[clanTag]) {
                        const now = new Date();
                        const day = String(now.getDate()).padStart(2, '0');
                        const month = String(now.getMonth() + 1).padStart(2, '0');
                        const year = now.getFullYear();
                        const todayStr = `${day}/${month}/${year}`;
                        
                        wwData[clanTag] = {
                            clanName: officialClanName || nickName || clanTag,
                            lastUpdated: todayStr
                        };
                        fs.writeFileSync(wwPath, JSON.stringify(wwData, null, 2), "utf8");
                    }
                } catch (wwErr) {
                    console.error("Error auto-adding FWA clan to ww.json:", wwErr);
                }
            }

            var desc =
                "✅ Clan **" + clanTag + "** has been registered:\n\n" +
                "• **Member Role:** <@&" + finalRoleId + ">\n" +
                "• **Leader Role:** <@&" + leaderRole.id + ">\n" +
                "• **Channel:** <#" + finalChannelId + ">\n" +
                "• **Mail Channel:** <#" + finalMailChannelId + ">\n" +
                "• **Leadership Chat:** <#" + finalLeadChannelId + ">\n" +
                "• **Clan Feed:** <#" + finalFeedChannelId + ">\n" +
                "• **Clan Status:** " + (finalStatus === "official" ? "Official" : "Unofficial") + "\n" +
                "• **Clan Type:** " + finalType + "\n" +
                "• **Welcome Messages:** " + (welcomeMsgOpt === "yes" ? "Enabled ✅" : "Disabled ❌") + "\n";

            if (nickName) desc += "• **Nickname:** " + nickName + "\n";
            if (leaders.length > 0) desc += "• **Leader:** " + leaders.join(", ") + "\n";
            if (coLeaders.length > 0) desc += "• **Co-Leaders:** " + coLeaders.join(", ") + "\n";

            if (setupWarnings.length > 0) {
                desc += "\n⚠️ **Warnings during setup:**\n" + setupWarnings.join("\n") + "\n";
            }

            var embed = new EmbedBuilder()
                .setTitle("Clan Entry Saved")
                .setColor(0x2ecc71)
                .setDescription(desc)
                .setTimestamp();

            await interaction.editReply({ embeds: [embed] });

            // Log new clan addition to Clan-Logs
            try {
                const clanLogChannelId = config?.CLAN_LOG_CHANNEL_ID || process.env.CLAN_LOG_CHANNEL_ID || "1587828884307709972";
                const clanLogChannel = interaction.guild.channels.cache.get(clanLogChannelId) || await interaction.guild.channels.fetch(clanLogChannelId).catch(() => null);
                if (clanLogChannel && clanLogChannel.isTextBased()) {
                    const statusLabel = (finalStatus || "official").toLowerCase() === "unofficial" ? "Unofficial" : "Official";
                    const typeLabel = (finalType || "fwa").toUpperCase();
                    const clanLogEmbed = new EmbedBuilder()
                        .setTitle("🆕 New Clan Added")
                        .setColor(0x2ecc71)
                        .addFields(
                            { name: "Clan", value: `${officialClanName || nickName || clanTag} (\`${clanTag}\`)`, inline: true },
                            { name: "Status", value: statusLabel, inline: true },
                            { name: "Type", value: typeLabel, inline: true },
                            { name: "Added By", value: `${interaction.user.tag} (<@${interaction.user.id}>)`, inline: false }
                        )
                        .setTimestamp();
                    await clanLogChannel.send({ embeds: [clanLogEmbed] }).catch(() => null);
                }
            } catch (_) {}

            // Send welcome embed to the clan's leadership channel
            if (finalLeadChannelId) {
                try {
                    const leadChannel = await interaction.guild.channels.fetch(finalLeadChannelId).catch(() => null);
                    if (leadChannel && leadChannel.isTextBased()) {
                        const leaderRolePing = leaderRole && leaderRole.id ? `<@&${leaderRole.id}>` : "";
                        const statusLabel = (finalStatus || "official").toLowerCase() === "unofficial" ? "Unofficial" : "Official";
                        const typeLabel = (finalType || "fwa").toUpperCase();
                        const welcomeEmbed = new EmbedBuilder()
                            .setTitle("🎉 Welcome to Blood Alliance!")
                            .setColor(0x2ecc71)
                            .setDescription(
                                `Congratulations! **${officialClanName || nickName || clanTag}** (\`${clanTag}\`) has been added to **Blood Alliance**!\n` +
                                `We're excited to have you and your team with us.\n\n` +
                                `**Clan Status:** ${statusLabel}\n` +
                                `**Clan Type:** ${typeLabel}`
                            )
                            .setTimestamp();
                        await leadChannel.send({
                            content: leaderRolePing || undefined,
                            embeds: [welcomeEmbed]
                        }).catch(() => null);
                    }
                } catch (welcomeErr) {
                    console.error("Failed to send welcome message to leadership chat:", welcomeErr);
                }
            }

            // If registered clan is an FWA clan, immediately send war weight submission prompt to leadership chat
            if (finalType && finalType.toLowerCase() === "fwa" && finalLeadChannelId) {
                try {
                    const leadChannel = await interaction.guild.channels.fetch(finalLeadChannelId).catch(() => null);
                    if (leadChannel) {
                        const tagMatch = clanTag.match(/#([A-Z0-9]+)/i);
                        const cleanTag = tagMatch ? tagMatch[1].toUpperCase() : clanTag.replace("#", "").toUpperCase();
                        const submissionUrl = `https://fwastats.com/Clan/${cleanTag}/Weight`;
                        const leaderRolePing = leaderRole && leaderRole.id ? `<@&${leaderRole.id}>` : "";

                        const alaramEmoji = emojiUtils.getEmoji("alaram") || "⏰";
                        const arrowEmoji = emojiUtils.getEmoji("arrow") || "➡️";
                        const heartEmoji = emojiUtils.getEmoji("heart") || "❤️";

                        const submissionEmbed = new EmbedBuilder()
                            .setTitle(`${alaramEmoji} **War Weight Submission Required**`)
                            .setDescription(
                                `Hey Chief,\n` +
                                `Welcome to FWA! Please make sure to submit the war weight for **${officialClanName || nickName || clanTag}**.\n\n` +
                                `**Submission Link :** ${arrowEmoji} [Click here](${submissionUrl})\n\n` +
                                `After submitting on FWA Stats, click the **Submitted** button below to update records.\n\n` +
                                `Yours Truly\n` +
                                `${heartEmoji} **Blood Team**`
                            )
                            .setColor("Orange")
                            .setTimestamp();

                        const submittedBtn = new ButtonBuilder()
                            .setCustomId(`ww_submit_update_${cleanTag}`)
                            .setLabel("Submitted")
                            .setStyle(ButtonStyle.Success)
                            .setEmoji(emojiUtils.getEmojiObject("gtick") || "✅");

                        const btnRow = new ActionRowBuilder().addComponents(submittedBtn);

                        await leadChannel.send({
                            content: leaderRolePing,
                            embeds: [submissionEmbed],
                            components: [btnRow]
                        });
                    }
                } catch (leadMsgErr) {
                    console.error("Failed to send war weight prompt to leadership chat:", leadMsgErr);
                }
            }

        } catch (error) {
            console.error("❌ Error in clanentry command:", error);
            try {
                if (interaction.replied || interaction.deferred) {
                    await interaction.followUp({ content: "❌ An error occurred.", flags: [MessageFlags.Ephemeral] });
                } else {
                    await interaction.reply({ content: "❌ An error occurred.", flags: [MessageFlags.Ephemeral] });
                }
            } catch (e) {}
        }
    }
};
