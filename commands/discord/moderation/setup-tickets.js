const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { checkPermission } = require('../../../utils/checkPermission.js');
const ticketPanelStore = require('../../../utils/tickets/ticketPanelStore.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setup-tickets')
        .setDescription('Sends the ticket setup panel')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction, context) {
        const { emoji } = context;

        if (!checkPermission('setup-tickets', interaction)) {
            return interaction.reply({
                content: '❌ You do not have the required permissions to use this command.',
                flags: [MessageFlags.Ephemeral]
            });
        }

        try { await interaction.deferReply({ flags: [MessageFlags.Ephemeral] }); } catch (err) { if (err.code !== 10062) console.error(err); return true; }

        const payload = ticketPanelStore.buildPanelMessagePayload(emoji, true);
        const sentMsg = await interaction.channel.send(payload);

        // Persist panel channelId & messageId so dashboard edits update this panel live
        const currentCfg = ticketPanelStore.getConfig();
        currentCfg.panel.channelId = sentMsg.channel.id;
        currentCfg.panel.messageId = sentMsg.id;
        await ticketPanelStore.saveConfig(currentCfg).catch(err => {
            console.error('Failed to save ticket panel message ID:', err.message);
        });

        await interaction.editReply({
            content: '✅ Ticket Panel has been sent successfully!'
        });
    }
};
