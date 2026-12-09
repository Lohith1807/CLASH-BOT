const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    MessageFlags
} = require('discord.js');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const defaultEmojiUtils = require('../../../utils/emoji.js');

const WEIGHTS_URL = 'https://fwastats.com/Weights.json';

function normalizeTag(tag) {
    if (!tag || typeof tag !== 'string') return '';
    const cleaned = tag.trim().toUpperCase().replace(/O/g, '0');
    return cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
}

function getThresholds() {
    const dataPath = path.join(__dirname, '../../../data/ww_thresholds.json');
    if (!fs.existsSync(dataPath)) return null;
    try {
        return JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    } catch (e) {
        return null;
    }
}

/**
 * Existing TH-bracket logic reused across all /weight modes.
 */
function getEquivalentTh(weight, townHallLevel) {
    const baseTh = townHallLevel || 10;
    const thresholds = getThresholds();
    let equivalent;

    if (thresholds && Object.keys(thresholds).length > 0) {
        const sortedTHs = Object.keys(thresholds).map(Number).sort((a, b) => b - a);
        equivalent = baseTh > 10 ? 10 : baseTh;
        for (const th of sortedTHs) {
            if (weight > thresholds[th]) {
                equivalent = th;
                break;
            }
        }
    } else {
        if (weight > 170000) equivalent = 18;
        else if (weight > 160000) equivalent = 17;
        else if (weight > 150000) equivalent = 16;
        else if (weight > 140000) equivalent = 15;
        else if (weight > 130000) equivalent = 14;
        else if (weight > 120000) equivalent = 13;
        else if (weight > 110000) equivalent = 12;
        else if (weight > 90000) equivalent = 11;
        else equivalent = baseTh > 10 ? 10 : baseTh;
    }

    return equivalent;
}

function formatThEmoji(emojiUtils, th) {
    if (!th) return '';
    if (emojiUtils && typeof emojiUtils.getThEmoji === 'function') {
        return emojiUtils.getThEmoji(th, `TH${th}`);
    }
    return emojiUtils?.getEmoji?.(`th${th}`) || `TH${th}`;
}

/**
 * Reuse /claninfo loading animation style (alaram emoji + "Fetching Information ..." every 1500ms).
 */
async function startLoadingAnimation(interaction, emojiUtils) {
    const loadingEmoji = emojiUtils?.getEmoji?.('alaram') || '⏳';
    let dotCount = 0;
    const loadingColor = Math.floor(Math.random() * 16777215);
    const loadingEmbed = new EmbedBuilder()
        .setColor(loadingColor)
        .setDescription(`${loadingEmoji} Fetching Information`);

    const replyMsg = await interaction.editReply({ embeds: [loadingEmbed] }).catch(() => null);
    let animationInterval = null;

    if (replyMsg) {
        animationInterval = setInterval(async () => {
            dotCount = (dotCount + 1) % 4;
            const dots = '.'.repeat(dotCount);
            const updatedEmbed = new EmbedBuilder()
                .setColor(loadingColor)
                .setDescription(`${loadingEmoji} Fetching Information ${dots}`);

            await interaction.editReply({ embeds: [updatedEmbed] }).catch(() => {
                if (animationInterval) clearInterval(animationInterval);
            });
        }, 1500);
    }

    return {
        stop: () => {
            if (animationInterval) {
                clearInterval(animationInterval);
                animationInterval = null;
            }
        }
    };
}

/**
 * Converts a date value (ISO string or epoch seconds/ms) to Unix seconds, or null.
 */
function toUnixSeconds(value) {
    if (!value) return null;
    let ms;
    if (typeof value === 'number') {
        ms = value < 1e12 ? value * 1000 : value;
    } else {
        let str = String(value).trim();
        // Treat date-times without a timezone as UTC
        if (/^\d{4}-\d{2}-\d{2}[T ][\d:.]+$/.test(str)) str = `${str.replace(' ', 'T')}Z`;
        ms = Date.parse(str);
    }
    return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : null;
}

function formatUpdated(entry) {
    if (entry?.updated) return `Last Updated: <t:${entry.updated}:D> (<t:${entry.updated}:R>)`;
    if (entry?.fileUpdated) return `FWAStats File Updated: <t:${entry.fileUpdated}:D> (<t:${entry.fileUpdated}:R>)`;
    return 'Last Updated: **Not available**';
}

/**
 * Fetch fresh Weights.json once per command run (no caching).
 * Returns a plain object keyed by normalized tag -> { weight, townhall, updated, fileUpdated }.
 */
async function fetchWeightsDict() {
    const dict = {};
    try {
        const res = await axios.get(WEIGHTS_URL, {
            timeout: 30000,
            headers: {
                'User-Agent': 'ClashBot/1.0',
                'Accept': 'application/json',
                'Cache-Control': 'no-cache'
            }
        });
        const list = Array.isArray(res.data) ? res.data : [];
        const fileUpdated = toUnixSeconds(res.headers?.['last-modified']);
        for (const item of list) {
            if (!item || !item.tag) continue;
            const norm = normalizeTag(item.tag);
            if (!norm) continue;
            dict[norm] = {
                weight: typeof item.weight === 'number' ? item.weight : parseInt(item.weight, 10),
                townhall: item.townhall || null,
                updated: toUnixSeconds(item.lastModified || item.lastUpdated || item.updatedAt || item.updated || item.date),
                fileUpdated
            };
        }
    } catch (_) {
        // Treat all tags as unavailable on fetch failure
    }
    return dict;
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('weight')
        .setDescription('Check war weights and TH brackets from FWAStats or manual input')
        .addUserOption(option =>
            option.setName('user')
                .setDescription('Select a user (optional, defaults to yourself)')
                .setRequired(false)
        )
        .addStringOption(option =>
            option.setName('player_tag')
                .setDescription('Player tag to check (optional)')
                .setRequired(false)
        ),

    normalizeTag,
    getEquivalentTh,
    fetchWeightsDict,

    async execute(interaction, context) {
        const coc = context?.coc;
        const dataManager = context?.data;
        const emojiUtils = context?.emoji || defaultEmojiUtils;

        const targetUserOption = interaction.options.getUser('user');
        const playerTagOption = interaction.options.getString('player_tag');

        // Defer immediately so we can display the /claninfo loading animation while fetching Weights.json
        try {
            await interaction.deferReply();
        } catch (err) {
            if (err.code !== 10062) console.error(err);
            return;
        }

        const loader = await startLoadingAnimation(interaction, emojiUtils);

        try {
            const weightsDict = await fetchWeightsDict();

            // Mode 2: /weight player_tag:<tag>
            if (playerTagOption) {
                const normTag = normalizeTag(playerTagOption);
                const entry = weightsDict[normTag];

                if (entry && Number.isFinite(entry.weight) && entry.weight > 0) {
                    let player = null;
                    try {
                        player = await coc.getPlayer(normTag);
                    } catch (_) { }

                    const townHallLevel = player?.townHallLevel || entry.townhall || 10;
                    const equivalent = getEquivalentTh(entry.weight, townHallLevel);
                    const embed = this.buildSingleReportEmbed(
                        player?.name || normTag,
                        normTag,
                        townHallLevel,
                        entry.weight,
                        equivalent,
                        player?.league?.iconUrls?.medium || null,
                        emojiUtils,
                        formatUpdated(entry)
                    );

                    loader.stop();
                    return await interaction.editReply({ embeds: [embed], components: [] });
                }

                // Not in Weights.json (or fetch failed) -> fall back to manual input via modal button
                loader.stop();
                const warnEmoji = emojiUtils?.getEmoji?.('bluex') || '❌';
                const arrowEmoji = emojiUtils?.getEmoji?.('rarrow') || emojiUtils?.getEmoji?.('white_right') || '▸';
                const btnId = `weight_manual_${interaction.id}`;

                const manualBtn = new ButtonBuilder()
                    .setCustomId(btnId)
                    .setLabel('Enter War Weight')
                    .setStyle(ButtonStyle.Primary);

                const row = new ActionRowBuilder().addComponents(manualBtn);
                const fallbackMsg = await interaction.editReply({
                    content: `${warnEmoji} Weight for \`${normTag}\` was not found in FWAStats.\n${arrowEmoji} Click below to enter the war weight manually.`,
                    embeds: [],
                    components: [row]
                });

                const collector = fallbackMsg.createMessageComponentCollector({
                    componentType: ComponentType.Button,
                    filter: i => i.customId === btnId
                });

                collector.on('collect', async (btnInteraction) => {
                    try {
                        await this.showWeightModal(btnInteraction, normTag, { ...context, emoji: emojiUtils }, interaction);
                    } catch (_) { }
                });

                return;
            }

            // Mode 1 (/weight with no options) & Mode 3 (/weight user:<@user>)
            const targetUser = targetUserOption || interaction.user;
            const userData = dataManager.getUserData();
            const accounts = userData[targetUser.id] || [];

            loader.stop();

            if (accounts.length === 0) {
                const noEmoji = emojiUtils?.getEmoji?.('bluex') || '❌';
                return await interaction.editReply({
                    content: `${noEmoji} **${targetUser.username}** has no linked accounts.`,
                    embeds: []
                });
            }

            const arrowEmoji = emojiUtils?.getEmoji?.('rarrow') || emojiUtils?.getEmoji?.('white_right') || '▸';
            const cocEmoji = emojiUtils?.getEmoji?.('coc') || '⚔️';
            const lines = [];

            for (const acc of accounts) {
                const normTag = normalizeTag(acc.tag);
                const entry = weightsDict[normTag];
                const accTh = acc.townHallLevel || acc.thLevel || entry?.townhall || null;
                const thEmoji = accTh ? formatThEmoji(emojiUtils, accTh) : '';

                if (entry && Number.isFinite(entry.weight) && entry.weight > 0) {
                    const eqvTh = getEquivalentTh(entry.weight, accTh || 10);
                    const eqvEmoji = formatThEmoji(emojiUtils, eqvTh);
                    lines.push(
                        `${thEmoji} **${acc.name || normTag}** (\`${normTag}\`)\n` +
                        `${arrowEmoji} Weight: **${entry.weight.toLocaleString()}** | Real TH: ${eqvEmoji} **TH${eqvTh}**\n` +
                        `${arrowEmoji} ${formatUpdated(entry)}`
                    );
                } else {
                    lines.push(
                        `${thEmoji} **${acc.name || normTag}** (\`${normTag}\`)\n` +
                        `${arrowEmoji} Weight: **-**`
                    );
                }
            }

            const embed = new EmbedBuilder()
                .setTitle(`${cocEmoji} War Weights for ${targetUser.username}`)
                .setDescription(lines.join('\n\n').slice(0, 4096))
                .setColor('Random')
                .setThumbnail(targetUser.displayAvatarURL?.({ size: 128 }) || null)
                .setFooter({ text: `Total Linked Accounts: ${accounts.length}` })
                .setTimestamp();

            return await interaction.editReply({ embeds: [embed], components: [] });
        } catch (err) {
            loader.stop();
            const noEmoji = emojiUtils?.getEmoji?.('bluex') || '❌';
            return await interaction.editReply({
                content: `${noEmoji} Failed to process war weight lookup.`,
                embeds: [],
                components: []
            }).catch(() => {});
        }
    },

    buildSingleReportEmbed(playerName, tag, townHallLevel, weight, equivalent, thumbnailUrl, emojiUtils, updatedText = null) {
        const gtickEmoji = emojiUtils?.getEmoji?.('gtick') || '✅';
        const warnEmoji = emojiUtils?.getEmoji?.('alaram') || '⚠️';
        const noobEmoji = emojiUtils?.getEmoji?.('bluex') || '🤡';

        let messageText = '';
        if (equivalent > townHallLevel) {
            messageText = `${noobEmoji} Noob! Don't you even know how to calculate war weight correctly? Your weight is too high for your Town Hall!`;
        } else if (equivalent === townHallLevel) {
            messageText = `${gtickEmoji} This is a **non rushed** id!`;
        } else {
            messageText = `${warnEmoji} This comes under **TH${equivalent}** account.`;
        }

        const thStr = formatThEmoji(emojiUtils, townHallLevel);
        const eqvStr = formatThEmoji(emojiUtils, equivalent);

        return new EmbedBuilder()
            .setTitle(`War Weight Report for ${playerName}`)
            .setDescription(messageText)
            .addFields({
                name: playerName,
                value: `${thStr} | Weight: **${weight.toLocaleString()}** | Real TH: ${eqvStr} **TH${equivalent}**` + (updatedText ? `\n${updatedText}` : '')
            })
            .setColor('Random')
            .setThumbnail(thumbnailUrl)
            .setFooter({ text: `Tag: ${tag}` })
            .setTimestamp();
    },

    async showWeightModal(interaction, tag, context, originalInteraction = null) {
        const modalId = `modal_ww_${Date.now()}`;
        const modal = new ModalBuilder()
            .setCustomId(modalId)
            .setTitle('Enter War Weight');

        const weightInput = new TextInputBuilder()
            .setCustomId('weight_input')
            .setLabel('Weight (5 or 6 digits)')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMinLength(5)
            .setMaxLength(6);

        modal.addComponents(new ActionRowBuilder().addComponents(weightInput));
        await interaction.showModal(modal);

        try {
            const modalInteraction = await interaction.awaitModalSubmit({
                filter: i => i.customId === modalId && i.user.id === interaction.user.id,
                time: 3600000
            });

            const weightValue = modalInteraction.fields.getTextInputValue('weight_input');
            await this.handleWeightLogic(modalInteraction, tag, weightValue, context);
        } catch (err) {
            if (err.code === 'InteractionCollectorError' || err.code === 10062 || err.message?.includes('reason: time')) {
                return;
            }
        }
    },

    async handleWeightLogic(interaction, tag, weightValue, context) {
        const emojiUtils = context?.emoji || defaultEmojiUtils;
        let weight = parseInt(weightValue, 10);
        if (isNaN(weight)) {
            return interaction.reply({ content: 'Invalid weight entered.', flags: [MessageFlags.Ephemeral] });
        }

        if (weightValue.length === 5) {
            weight = weight * 5;
        } else if (weightValue.length !== 6) {
            return interaction.reply({ content: 'Weight must be 5 or 6 digits.', flags: [MessageFlags.Ephemeral] });
        }

        try { await interaction.deferReply(); } catch (err) { if (err.code !== 10062) return true; return true; }

        try {
            const player = await context.coc.getPlayer(tag);
            const townHallLevel = player.townHallLevel;
            const equivalent = getEquivalentTh(weight, townHallLevel);

            const embed = this.buildSingleReportEmbed(
                player.name,
                player.tag,
                townHallLevel,
                weight,
                equivalent,
                player.league?.iconUrls?.medium || null,
                emojiUtils
            );

            await interaction.editReply({ embeds: [embed] });
        } catch (error) {
            const noEmoji = emojiUtils?.getEmoji?.('bluex') || '❌';
            await interaction.editReply({ content: `${noEmoji} Failed to fetch player data from Clash of Clans API.` });
        }
    }
};
