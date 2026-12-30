const {
    SlashCommandBuilder,
    EmbedBuilder,
    PermissionFlagsBits, MessageFlags } = require('discord.js');
const { checkPermission } = require('../../../utils/checkPermission.js');

function parseDuration(str) {
    const match = str.match(/^(\d+)(s|m|h|d)$/i);
    if (!match) return null;
    const value = parseInt(match[1]);
    const unit = match[2].toLowerCase();
    const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
    return value * multipliers[unit];
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('mute')
        .setDescription('Timeout (mute) a member for a specified duration')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
        .addUserOption(option =>
            option.setName('target')
                .setDescription('The member to mute')
                .setRequired(true)
        )
        .addStringOption(option =>
            option.setName('duration')
                .setDescription('Duration (e.g. 10m, 1h, 2d, 30s) — max 28 days')
                .setRequired(true)
        )
        .addStringOption(option =>
            option.setName('reason')
                .setDescription('Reason for the mute')
                .setRequired(false)
        ),

    async execute(interaction, context) {
        const { config } = context;
        if (!checkPermission('mute', interaction)) {
            return interaction.reply({ content: '❌ You do not have permission to use this command.', flags: [MessageFlags.Ephemeral] });
        }

        const target = interaction.options.getMember('target');
        const targetUser = interaction.options.getUser('target');
        const durationStr = interaction.options.getString('duration');
        const reason = interaction.options.getString('reason') || 'No reason provided';

        if (!target) {
            return interaction.reply({ content: '❌ Could not find that member in this server.', flags: [MessageFlags.Ephemeral] });
        }

        if (targetUser.id === interaction.user.id) {
            return interaction.reply({ content: '❌ You cannot mute yourself.', flags: [MessageFlags.Ephemeral] });
        }

        if (!target.moderatable) {
            return interaction.reply({ content: '❌ I cannot timeout that user. They may have higher permissions than me.', flags: [MessageFlags.Ephemeral] });
        }

        const durationMs = parseDuration(durationStr);
        if (!durationMs) {
            return interaction.reply({
                content: '❌ Invalid duration format. Use: `10s`, `10m`, `1h`, `2d` (max 28 days).',
                flags: [MessageFlags.Ephemeral]
            });
        }

        const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;
        if (durationMs > MAX_TIMEOUT_MS) {
            return interaction.reply({ content: '❌ Timeout duration cannot exceed **28 days**.', flags: [MessageFlags.Ephemeral] });
        }

        try {
            await interaction.deferReply({ flags: [MessageFlags.Ephemeral] });
        } catch (err) {
            if (err.code === 10062) return;
            throw err;
        }

        try {
            await target.timeout(durationMs, `${reason} | Muted by: ${interaction.user.tag}`);

            const unmuteTime = Math.floor((Date.now() + durationMs) / 1000);

            await target.send({
                embeds: [new EmbedBuilder()
                    .setTitle(`🔇 You have been muted in ${interaction.guild.name}`)
                    .setColor(0xFFA500)
                    .setDescription(
                        `**Reason:** ${reason}\n` +
                        `**Duration:** ${durationStr}\n` +
                        `**Expires:** <t:${unmuteTime}:R>\n` +
                        `**Moderator:** ${interaction.user.tag}`
                    )
                    .setTimestamp()]
            }).catch(() => null);

            const successEmbed = new EmbedBuilder()
                .setTitle('🔇 Member Muted (Timed Out)')
                .setColor(0xFFA500)
                .setDescription(`**${targetUser.tag}** has been timed out.`)
                .addFields(
                    { name: '🎯 Target', value: `${targetUser.tag} (${targetUser.id})`, inline: true },
                    { name: '👮 Moderator', value: `${interaction.user.tag}`, inline: true },
                    { name: '⏱️ Duration', value: durationStr, inline: true },
                    { name: '🕐 Expires', value: `<t:${unmuteTime}:R>`, inline: true },
                    { name: '📋 Reason', value: reason, inline: false }
                )
                .setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
                .setTimestamp();

            await interaction.editReply({ embeds: [successEmbed] });

            const logChannelId = config.MOD_LOG_CHANNEL_ID || process.env.MOD_LOG_CHANNEL_ID || '1587826902314385501';
            if (logChannelId) {
                const logChannel = interaction.guild.channels.cache.get(logChannelId)
                    || await interaction.guild.channels.fetch(logChannelId).catch(() => null);
                if (logChannel) await logChannel.send({ embeds: [successEmbed] }).catch(() => null);
            }
        } catch (err) {
            if (err.code === 10062) return;
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ content: `❌ Failed to mute: ${err.message}` }).catch(() => null);
            } else {
                await interaction.reply({ content: `❌ Failed to mute: ${err.message}`, flags: [MessageFlags.Ephemeral] }).catch(() => null);
            }
        }
    }
};
