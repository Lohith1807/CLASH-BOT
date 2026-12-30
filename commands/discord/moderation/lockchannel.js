const {
    SlashCommandBuilder,
    EmbedBuilder,
    PermissionFlagsBits,
    PermissionsBitField,
    ChannelType, MessageFlags } = require('discord.js');
const { checkPermission } = require('../../../utils/checkPermission.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('lockchannel')
        .setDescription('Lock a channel to prevent members from sending messages')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addChannelOption(option =>
            option.setName('channel')
                .setDescription('The channel to lock (defaults to current channel)')
                .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
                .setRequired(false)
        )
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for locking the channel')
                .setRequired(false)
        ),

    async execute(interaction, context) {
        const { config } = context;
        if (!checkPermission('lockchannel', interaction)) {
            return interaction.reply({ content: '❌ You do not have permission to use this command.', flags: [MessageFlags.Ephemeral] });
        }

        const channel = interaction.options.getChannel('channel') || interaction.channel;
        const reason = interaction.options.getString('reason') || 'No reason provided';
        const everyoneRole = interaction.guild.roles.everyone;

        const botMember = await interaction.guild.members.fetchMe();
        const botPerms = channel.permissionsFor(botMember);
        if (!botPerms.has(PermissionFlagsBits.ManageChannels)) {
            return interaction.reply({ content: `❌ I don't have **Manage Channel** permission in ${channel}.`, flags: [MessageFlags.Ephemeral] });
        }

        try {
            await interaction.deferReply();
        } catch (err) {
            if (err.code === 10062) return;
            throw err;
        }

        try {
            await channel.permissionOverwrites.edit(everyoneRole, {
                SendMessages: false,
                SendMessagesInThreads: false,
                AddReactions: false,
                CreatePublicThreads: false,
                CreatePrivateThreads: false
            }, { reason: `Locked by ${interaction.user.tag}: ${reason}` });

            const lockEmbed = new EmbedBuilder()
                .setTitle('🔒 Channel Locked')
                .setColor(0xED4245)
                .setDescription(`${channel} has been **locked**. Members can no longer send messages here.`)
                .addFields(
                    { name: '🔐 Channel', value: `${channel} (${channel.id})`, inline: true },
                    { name: '👮 Moderator', value: `${interaction.user.tag}`, inline: true },
                    { name: '📋 Reason', value: reason, inline: false }
                )
                .setTimestamp();

            await interaction.editReply({ embeds: [lockEmbed] });

            if (channel.id !== interaction.channel.id) {
                await channel.send({
                    embeds: [new EmbedBuilder()
                        .setTitle('🔒 This channel has been locked')
                        .setColor(0xED4245)
                        .setDescription(`**Reason:** ${reason}\n**Locked by:** ${interaction.user.tag}`)
                        .setTimestamp()]
                }).catch(() => null);
            }

            const logChannelId = config.MOD_LOG_CHANNEL_ID || process.env.MOD_LOG_CHANNEL_ID || '1587826902314385501';
            if (logChannelId) {
                const logChannel = interaction.guild.channels.cache.get(logChannelId)
                    || await interaction.guild.channels.fetch(logChannelId).catch(() => null);
                if (logChannel) await logChannel.send({ embeds: [lockEmbed] }).catch(() => null);
            }
        } catch (err) {
            if (err.code === 10062) return;
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ content: `❌ Failed to lock channel: ${err.message}` }).catch(() => null);
            } else {
                await interaction.reply({ content: `❌ Failed to lock channel: ${err.message}`, flags: [MessageFlags.Ephemeral] }).catch(() => null);
            }
        }
    }
};
