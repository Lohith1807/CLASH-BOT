const { checkPermission } = require('../../../utils/checkPermission.js');
const { SlashCommandBuilder, EmbedBuilder, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const fs = require("fs");
const path = require("path");
const axios = require("axios");


async function fwaFetch(originalUrl, logger = null) {
    const workerBase = process.env.FWA_WORKER_URL;
    if (!workerBase) throw new Error("FWA_WORKER_URL is not set in .env");

    const tagMatch = originalUrl.match(/[?&]tag=([^&]+)/);
    const workerUrl = tagMatch
        ? `${workerBase}?tag=${tagMatch[1]}`
        : `${workerBase}?url=${encodeURIComponent(originalUrl)}`;

    const res = await axios.get(workerUrl, { timeout: 15000 });
    const data = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
    const isCfBlocked = data.includes("Just a moment") || data.includes("_cf_chl_opt");
    if (isCfBlocked || data.length < 100) throw new Error("Worker returned a blocked/invalid response");
    if (logger) await logger(`✅ Worker fetch succeeded`);
    return data;
}

const FWA_TAG_ORDER = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Compare two CoC clan tags character-by-character using FWA's 0-9A-Z order.
 * Returns > 0 if tagA is higher, < 0 if tagA is lower, 0 if equal.
 */
function compareClanTags(tagA, tagB) {
    const a = String(tagA || "").replace("#", "").trim().toUpperCase();
    const b = String(tagB || "").replace("#", "").trim().toUpperCase();
    const len = Math.min(a.length, b.length);
    for (let i = 0; i < len; i++) {
        if (a[i] !== b[i]) {
            const idxA = FWA_TAG_ORDER.indexOf(a[i]);
            const idxB = FWA_TAG_ORDER.indexOf(b[i]);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            return a[i] < b[i] ? -1 : 1;
        }
    }
    return a.length - b.length;
}

/**
 * Determine FWA war outcome (win/lose) from point balances and High/Low Sync tie-breaker.
 * Rule 1: Highest point balance wins (supports negative points, e.g. -3 > -7, zero-win = -100).
 * Rule 2: If points are equal, compare tags char-by-char:
 *   - LOW WAR (even sync): lower tag wins
 *   - HIGH WAR (odd sync): higher tag wins
 */
function determineFwaWarOutcome({ ourClanTag, oppClanTag, ourPoints, oppPoints, prediction = "", syncNumber = "" }) {
    if (!Number.isFinite(ourPoints) || !Number.isFinite(oppPoints)) {
        return { isWin: false, decidedBy: "unknown", isHighWar: null, tieBreakerNote: "" };
    }

    if (ourPoints > oppPoints) {
        return { isWin: true, decidedBy: "points", isHighWar: null, tieBreakerNote: "" };
    }
    if (ourPoints < oppPoints) {
        return { isWin: false, decidedBy: "points", isHighWar: null, tieBreakerNote: "" };
    }

    // Equal points -> High/Low Sync tie-breaker
    let isHighWar = false;
    const predLower = String(prediction || "").toLowerCase();
    if (predLower.includes("high sync") || predLower.includes("high lotto") || predLower.includes("high tag") || predLower.includes("high war")) {
        isHighWar = true;
    } else if (predLower.includes("low sync") || predLower.includes("low lotto") || predLower.includes("low tag") || predLower.includes("low war")) {
        isHighWar = false;
    } else {
        const syncMatch = String(syncNumber || "").match(/\d+/);
        if (syncMatch) {
            const syncInt = parseInt(syncMatch[0], 10);
            isHighWar = (syncInt % 2 !== 0);
        }
    }

    const cleanOurTag = String(ourClanTag || "").replace("#", "").trim().toUpperCase();
    const cleanOppTag = String(oppClanTag || "").replace("#", "").trim().toUpperCase();
    const cmp = compareClanTags(cleanOurTag, cleanOppTag);
    const isWin = cmp === 0 ? false : (isHighWar ? cmp > 0 : cmp < 0);

    const tieBreakerNote = `\n⚖️ **Same Points Tie-Breaker (High/Low Lotto):**\n` +
        `• War Sync Type: **${isHighWar ? "HIGH WAR" : "LOW WAR"}**\n` +
        `• Tags Compared: \`#${cleanOurTag}\` vs \`#${cleanOppTag}\`\n` +
        `• Result: **${isWin ? "We Win" : "Opponent Wins"}** based on Tag Comparison!`;

    return { isWin, decidedBy: "tiebreaker", isHighWar, tieBreakerNote };
}

function parseCocTimeMs(apiTime) {
    if (!apiTime || typeof apiTime !== "string") return null;
    const iso = apiTime.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, "$1-$2-$3T$4:$5:$6");
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : null;
}

const swapReminderTimers = new Map();

async function sendFwaSwapReminder(client, clanTag, expectedWarId = null) {
    try {
        const dataManager = require("../../../utils/dataManager.js");
        const warTypeData = dataManager.getWarType();
        const entry = warTypeData[clanTag];
        if (!entry) return false;
        if (entry.wartype !== "Blacklisted Match" && entry.wartype !== "Mismatch") return false;
        if (entry.swapNotified) return false;
        if (expectedWarId && entry.warId && entry.warId !== expectedWarId) return false;

        const clanRoles = dataManager.getClanRoles();
        const roleData = clanRoles[clanTag];
        if (!roleData) return false;

        const targetChannelId = roleData.mailChannelId && roleData.mailChannelId.trim() !== ""
            ? roleData.mailChannelId.trim()
            : roleData.channelId;
        if (!targetChannelId) return false;

        // Mark notified before sending to prevent duplicates
        entry.swapNotified = true;
        dataManager.saveWarType(warTypeData);

        const channel = await client.channels.fetch(targetChannelId).catch(() => null);
        if (!channel || !channel.isTextBased()) return false;

        const ping = roleData.roleId ? `<@&${roleData.roleId}>` : "";
        const swapEmbed = new EmbedBuilder()
            .setTitle("🔄 Swap Back to Your FWA Base")
            .setColor(0x2ECC71)
            .setDescription("War has started! Please switch your active base back to your **FWA base** now so you're ready for the next war.")
            .setTimestamp();

        await channel.send({
            content: ping || undefined,
            embeds: [swapEmbed]
        }).catch(() => null);
        return true;
    } catch (_) {
        return false;
    }
}

function scheduleFwaSwapReminder(client, clanTag, startTime, warId) {
    if (swapReminderTimers.has(clanTag)) {
        clearTimeout(swapReminderTimers.get(clanTag));
        swapReminderTimers.delete(clanTag);
    }

    const startMs = parseCocTimeMs(startTime);
    if (!startMs) return;

    const delayMs = Math.max(0, startMs - Date.now());
    // Cap setTimeout to max 32-bit signed int (~24.8 days)
    if (delayMs > 2147483647) return;

    const timer = setTimeout(() => {
        swapReminderTimers.delete(clanTag);
        sendFwaSwapReminder(client, clanTag, warId).catch(() => {});
    }, delayMs);
    if (timer.unref) timer.unref();
    swapReminderTimers.set(clanTag, timer);
}

function stripHtml(html) {
    return html
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ').trim();
}


async function fetchDetailedWarData(tag, opponentTagFromApi = "N/A", logger = null) {
    const url = `https://points.fwafarm.com/clan?tag=${tag.replace("#", "")}`;
    try {
        const rawHtml = await fwaFetch(url, logger);
        const bodyText = stripHtml(rawHtml);

        const activeFwaMatch = bodyText.match(/Active FWA\s*:\s*(Yes|No)/i);
        const isActiveFWA = activeFwaMatch ? (activeFwaMatch[1].toLowerCase() === 'yes') : false;

        const pointsMatch = bodyText.match(/Point Balance\s*:\s*(-?\d+)/i);
        const pointsSummary = pointsMatch ? pointsMatch[1] : "N/A";

        let opponentName = "Unknown";
        let opponentTag = opponentTagFromApi !== "N/A" ? opponentTagFromApi : "N/A";

        let prediction = "";
        const winCalcRegex = /Win Calculator for War.*?\):\s*(.*?)\s*Clan Point History/i;
        const winCalcMatch = bodyText.match(winCalcRegex);
        if (winCalcMatch) {
            prediction = winCalcMatch[1].trim();
        } else {
            const predictionMatch = bodyText.match(/([^.:]+should win by points[^)]+\))/i);
            if (predictionMatch) prediction = predictionMatch[1].trim();
        }

        if (opponentTag === "N/A") {
            const cleanTag = tag.replace("#", "").toUpperCase();
            const warRegex = /([^(]+)\s*\(\s*([A-Z0-9]+)\s*\)\s*vs\.\s*([^(]+)\s*\(\s*([A-Z0-9]+)\s*\)/i;
            const warMatch = bodyText.match(warRegex);

            if (warMatch) {
                const team1Name = warMatch[1].trim();
                const team1Tag = warMatch[2].trim().toUpperCase();
                const team2Name = warMatch[3].trim();
                const team2Tag = warMatch[4].trim().toUpperCase();

                if (team1Tag === cleanTag) {
                    opponentName = team2Name;
                    opponentTag = `#${team2Tag}`;
                } else if (team2Tag === cleanTag) {
                    opponentName = team1Name;
                    opponentTag = `#${team1Tag}`;
                } else {
                    opponentName = team2Name;
                    opponentTag = `#${team2Tag}`;
                }
            }
        }

        const stateMatch = bodyText.match(/Last Known War State\s*:\s*(\w+)/i);
        const statusRaw = stateMatch ? stateMatch[1].toUpperCase() : "N/A";

        const syncMatch = bodyText.match(/Sync\s*(#\d+)/i);
        const syncNumber = syncMatch ? syncMatch[1] : "N/A";

        const warIdMatch = bodyText.match(/War\s*(#\d+)/i);
        const warId = warIdMatch ? warIdMatch[1] : "N/A";

        return {
            warInfo: { warId, opponentName, opponentTag, syncNumber, statusRaw },
            pointsSummary,
            prediction,
            isActiveFWA,
            url
        };
    } catch (error) { throw error; }
}

async function dispatchWarEmbed(client, coc, emojiUtils, clanTag, roleData, clanData, currentWar, matchType, isWin, fwaData, apiLogger) {
    const opponentTag = currentWar?.opponent?.tag || fwaData?.warInfo?.opponentTag || "N/A";
    let opponentData = null;
    if (opponentTag !== "N/A") {
        try { opponentData = await coc.getClan(opponentTag); } catch (e) { }
    }

    const opponentName = opponentData?.name || currentWar?.opponent?.name || fwaData?.warInfo?.opponentName || "Unknown Opponent";

    const getComposition = (members) => {
        if (!members || members.length === 0) return "N/A";
        const counts = {};
        members.forEach(m => {
            const th = m.townhallLevel || m.thLevel;
            if (th) counts[th] = (counts[th] || 0) + 1;
        });
        const sortedTHs = Object.keys(counts).sort((a, b) => b - a);
        if (sortedTHs.length === 0) return "N/A";
        return sortedTHs.map(th => `${emojiUtils.getEmoji('th' + th) || 'TH' + th} \`${counts[th]}\``).join(" ");
    };

    const clanComp = (currentWar && currentWar.clan?.members) ? getComposition(currentWar.clan.members) : getComposition(clanData.memberList);
    const oppComp = (currentWar && currentWar.opponent?.members) ? getComposition(currentWar.opponent.members) : (opponentData ? getComposition(opponentData.memberList) : "N/A");

    const getDiscordTimestamp = (apiTime) => {
        if (!apiTime) return "N/A";
        const formattedDate = apiTime.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, "$1-$2-$3T$4:$5:$6");
        const unixTime = Math.floor(new Date(formattedDate).getTime() / 1000);
        return `<t:${unixTime}:R>`;
    };

    const dataManager = require("../../../utils/dataManager.js");
    const warRules = dataManager.formatMailRules(matchType, isWin, emojiUtils, clanTag);

    const embed = new EmbedBuilder()
        .setTitle(`${clanData.name} vs ${opponentName}`)
        .setColor(matchType === "Blacklisted Match" ? 0xFF0000 : (matchType === "FWA Match" ? (isWin ? 0x00FF00 : 0xFF0000) : 0xFFA500))
        .setThumbnail(clanData.badgeUrls.medium)
        .setDescription(
            `**[${clanData.name}](https://link.clashofclans.com/en?action=OpenClanProfile&tag=${clanData.tag.replace("#", "")})** (\`${clanData.tag}\`) **VS** **[${opponentName}](https://link.clashofclans.com/en?action=OpenClanProfile&tag=${opponentTag.replace("#", "")})** (\`${opponentTag}\`)\n\n` +
            `**Match Type:** ${matchType}\n` +
            `**Sync Number:** ${fwaData?.warInfo?.syncNumber || "N/A"}\n` +
            `**War ID:** ${fwaData?.warInfo?.warId || "N/A"}\n` +
            `**Team Size:** ${currentWar?.teamSize ? `${currentWar.teamSize} vs ${currentWar.teamSize}` : "50 vs 50"}\n` +
            (currentWar?.state === "preparation" 
                ? `**Starts:** ${getDiscordTimestamp(currentWar?.startTime)}\n\n`
                : `**Ends:** ${getDiscordTimestamp(currentWar?.endTime)}\n\n`) +
            `**Points Balance:** ${fwaData?.pointsSummary || "N/A"}${fwaData?.tieBreakerNote ? `\n${fwaData.tieBreakerNote}` : ""}\n\n` +
            `**${clanData.name} Composition**\n${clanComp}\n\n` +
            `**${opponentName} Composition**\n${oppComp}\n` +
            warRules
        )
        .setFooter({ text: `✧ ${clanData.name} ✧`, iconURL: clanData.badgeUrls.small })
        .setTimestamp();

    const warTypeData = dataManager.getWarType();
    const warId = currentWar ? `${currentWar.opponent?.tag || opponentTag}_${currentWar.preparationStartTime || "N/A"}` : null;
    const isBlOrMis = matchType === "Blacklisted Match" || matchType === "Mismatch";
    warTypeData[clanTag] = {
        wartype: matchType,
        result: matchType === "FWA Match" ? (isWin ? "win" : "lose") : "N/A",
        warId,
        startTime: currentWar?.startTime || null,
        swapNotified: false
    };
    dataManager.saveWarType(warTypeData);

    if (isBlOrMis && currentWar?.startTime && (roleData.clanType || "fwa").toLowerCase() === "fwa") {
        scheduleFwaSwapReminder(client, clanTag, currentWar.startTime, warId);
    } else if (swapReminderTimers.has(clanTag)) {
        clearTimeout(swapReminderTimers.get(clanTag));
        swapReminderTimers.delete(clanTag);
    }

    const targetChannelId = roleData.mailChannelId && roleData.mailChannelId.trim() !== "" ? roleData.mailChannelId : roleData.channelId;
    const channel = await client.channels.fetch(targetChannelId).catch(() => null);
    if (channel) {
        const ping = roleData.roleId ? `<@&${roleData.roleId}>` : "";
        await channel.send({ content: ping, embeds: [embed] }).catch(() => null);

        // Send warcopy & pinmessage announcement embed + Copy buttons to clan lead chat ONLY for FWA clans
        const isFwaClan = (roleData.clanType || "fwa").toLowerCase() === "fwa";
        const leadChannelId = roleData.leadChannelId && roleData.leadChannelId.trim() !== "" ? roleData.leadChannelId.trim() : null;
        if (isFwaClan && leadChannelId && typeof dataManager.getClanWarCopyAndPin === "function") {
            const decisionKey = matchType === "Blacklisted Match"
                ? "bl"
                : (matchType === "Mismatch" ? "mis" : (isWin ? "win" : "lose"));

            const metaMap = {
                win: { dot: "🟢", title: "Win War — Announcement", color: 0x2ECC71 },
                lose: { dot: "🔴", title: "Lose War — Announcement", color: 0xE74C3C },
                mis: { dot: "🟠", title: "Mismatch War — Announcement", color: 0xE67E22 },
                bl: { dot: "🟣", title: "Blacklisted War — Announcement", color: 0x9B59B6 }
            };
            const meta = metaMap[decisionKey] || metaMap.lose;
            const { warCopy, warCopies, pinMessage, pinMessages } = await dataManager.getClanWarCopyAndPin(clanTag, decisionKey, opponentName);

            const mailsToSend = Array.isArray(warCopies) && warCopies.length > 0 ? warCopies : (warCopy ? [warCopy] : []);
            const pinsToSend = Array.isArray(pinMessages) && pinMessages.length > 0 ? pinMessages : (pinMessage ? [pinMessage] : []);

            if (mailsToSend.length > 0 || pinsToSend.length > 0) {
                const leadChannel = await client.channels.fetch(leadChannelId).catch(() => null);
                if (leadChannel && leadChannel.isTextBased()) {
                    const cleanTag = clanTag.replace("#", "").toUpperCase();
                    const blocks = [];
                    for (const m of mailsToSend) {
                        blocks.push(`\`\`\`\n${m}\n\`\`\``);
                    }
                    for (const p of pinsToSend) {
                        blocks.push(`\`\`\`\n${p}\n\`\`\``);
                    }

                    const copyEmbed = new EmbedBuilder()
                        .setColor(meta.color)
                        .setDescription(blocks.join("\n"))
                        .setFooter({ text: `Opponent: ${opponentName}` });

                    const buttons = [];
                    for (let i = 0; i < mailsToSend.length; i++) {
                        buttons.push(
                            new ButtonBuilder()
                                .setCustomId(`warcopy_mail_${i}_${cleanTag}_${decisionKey}`)
                                .setLabel(mailsToSend.length > 1 ? `Copy Mail ${i + 1}` : "Copy Mail")
                                .setStyle(ButtonStyle.Success)
                        );
                    }
                    for (let i = 0; i < pinsToSend.length; i++) {
                        buttons.push(
                            new ButtonBuilder()
                                .setCustomId(`warcopy_pin_${i}_${cleanTag}_${decisionKey}`)
                                .setLabel(pinsToSend.length > 1 ? `Copy Pin ${i + 1}` : "Copy Pin")
                                .setStyle(ButtonStyle.Success)
                        );
                    }

                    const components = [];
                    for (let i = 0; i < buttons.length; i += 5) {
                        components.push(new ActionRowBuilder().addComponents(buttons.slice(i, i + 5)));
                    }

                    await leadChannel.send({
                        content: `${meta.dot} ***${meta.title}*** (${clanData.name} vs ${opponentName})`,
                        embeds: [copyEmbed],
                        components
                    }).catch(() => null);

                    // Separately send !match Reps embed & copy buttons
                    const ourTagFormatted = `#${cleanTag}`;
                    const cleanOppTag = opponentTag && opponentTag !== "N/A"
                        ? opponentTag.replace("#", "").toUpperCase()
                        : "";
                    const oppTagFormatted = cleanOppTag ? `#${cleanOppTag}` : "#Opponentclantag";
                    const singleRepCmd = `!match ${oppTagFormatted}`;
                    const dualRepCmd = `!match_spec ${ourTagFormatted} ${oppTagFormatted}`;

                    const repEmbed = new EmbedBuilder()
                        .setColor(meta.color)
                        .setDescription(
                            `For Single REPS :\n` +
                            `\`\`${singleRepCmd}\`\`\n` +
                            `For Dual Reps :\n` +
                            `\`\`${dualRepCmd}\`\``
                        );

                    const repRow = new ActionRowBuilder().addComponents(
                        new ButtonBuilder()
                            .setCustomId(`matchcmd_single_${cleanTag}_${cleanOppTag || "NONE"}`)
                            .setLabel("Copy Single Rep")
                            .setStyle(ButtonStyle.Success),
                        new ButtonBuilder()
                            .setCustomId(`matchcmd_dual_${cleanTag}_${cleanOppTag || "NONE"}`)
                            .setLabel("Copy Dual Rep")
                            .setStyle(ButtonStyle.Success)
                    );

                    await leadChannel.send({
                        content: `**For Creating War Chatroom in Band:**`,
                        embeds: [repEmbed],
                        components: [repRow]
                    }).catch(() => null);
                }
            }
        }

        return true;
    }
    return false;
}

async function sendWarNotification(client, coc, emojiUtils, clanTag, roleData, apiLogger = null, forceManual = false) {
    let clanData, currentWar;
    try {
        clanData = await coc.getClan(clanTag);
        if (!clanData) return false;

        try { currentWar = await coc.getCurrentWar(clanTag); } catch (e) { }

        if (!currentWar || currentWar.state === "notInWar") {
            const targetChannelId = roleData.mailChannelId && roleData.mailChannelId.trim() !== "" ? roleData.mailChannelId : roleData.channelId;
            const channel = await client.channels.fetch(targetChannelId).catch(() => null);
            if (channel) {
                const embed = new EmbedBuilder()
                    .setTitle(`${clanData.name} War Status`)
                    .setDescription("**NO WAR IS ONGOING**")
                    .setColor(0x808080)
                    .setThumbnail(clanData.badgeUrls.medium)
                    .setFooter({ text: `✧ ${clanData.name} ✧`, iconURL: clanData.badgeUrls.small })
                    .setTimestamp();
                await channel.send({ embeds: [embed] }).catch(() => null);
            }
            return true;
        }

        const opponentTagFromApi = currentWar?.opponent?.tag || "N/A";

        let fwaData = null;
        let scrapeError = null;

        if (!forceManual) {
            try {
                fwaData = await fetchDetailedWarData(clanTag, opponentTagFromApi, apiLogger);

                let matchType = "Mismatch";
                let isOpponentFWA = false;
                let oppPoints = null;
                let isWin = false;

                const opponentTagToCheck = opponentTagFromApi !== "N/A" ? opponentTagFromApi : fwaData.warInfo?.opponentTag;
                if (opponentTagToCheck && opponentTagToCheck !== "N/A") {
                    try {
                        const oppPointsUrl = `https://points.fwafarm.com/clan?tag=${opponentTagToCheck.replace("#", "")}`;
                        const oppBodyText = stripHtml(await fwaFetch(oppPointsUrl, apiLogger));
                        if (oppBodyText.match(/Active FWA\s*:\s*Yes/i) || oppBodyText.includes("FWA Points: Clan")) {
                            isOpponentFWA = true;
                        }
                        const oppPointsMatch = oppBodyText.match(/Point Balance\s*:\s*(-?\d+)/i);
                        if (oppPointsMatch) {
                            oppPoints = parseInt(oppPointsMatch[1], 10);
                        }
                    } catch (e) { }
                }

                if (fwaData.isActiveFWA && isOpponentFWA) {
                    matchType = "FWA Match";
                } else {
                    throw new Error("Opponent is not FWA or not an FWA match, falling back to manual prompt");
                }

                const ourPoints = parseInt(fwaData.pointsSummary, 10);
                if (!Number.isFinite(ourPoints) || !Number.isFinite(oppPoints)) {
                    throw new Error("Could not parse point balance for both clans, falling back to manual prompt");
                }

                const outcome = determineFwaWarOutcome({
                    ourClanTag: clanTag,
                    oppClanTag: opponentTagToCheck,
                    ourPoints,
                    oppPoints,
                    prediction: fwaData.prediction,
                    syncNumber: fwaData.warInfo?.syncNumber
                });
                isWin = outcome.isWin;
                if (outcome.tieBreakerNote) {
                    fwaData.tieBreakerNote = outcome.tieBreakerNote;
                }

                const success = await dispatchWarEmbed(client, coc, emojiUtils, clanTag, roleData, clanData, currentWar, matchType, isWin, fwaData, apiLogger);
                if (success) {
                    const STATE_PATH = path.join(__dirname, "../../../data/warState.json");
                    const warState = fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, "utf-8")) : {};
                    const warUniqueId = `${currentWar.opponent?.tag || opponentTagFromApi || "N/A"}_${currentWar?.preparationStartTime || "N/A"}`;
                    warState[clanTag] = warUniqueId;
                    fs.writeFileSync(STATE_PATH, JSON.stringify(warState, null, 2));
                }
                return success;
            } catch (fetchErr) {
                scrapeError = fetchErr;
            }
        }

        try {
            const targetChannelId = roleData.leadChannelId && roleData.leadChannelId.trim() !== "" ? roleData.leadChannelId : roleData.channelId;
            const channel = await client.channels.fetch(targetChannelId).catch(() => null);
            if (!channel) return false;

            const opponentTag = currentWar?.opponent?.tag || "N/A";
            let opponentData = null;
            if (opponentTag !== "N/A") {
                try { opponentData = await coc.getClan(opponentTag); } catch (e) { }
            }
            const opponentName = opponentData?.name || currentWar?.opponent?.name || "Unknown Opponent";

            const getComposition = (members) => {
                if (!members || members.length === 0) return "N/A";
                const counts = {};
                members.forEach(m => {
                    const th = m.townhallLevel || m.thLevel;
                    if (th) counts[th] = (counts[th] || 0) + 1;
                });
                const sortedTHs = Object.keys(counts).sort((a, b) => b - a);
                if (sortedTHs.length === 0) return "N/A";
                return sortedTHs.map(th => `${emojiUtils.getEmoji('th' + th) || 'TH' + th} \`${counts[th]}\``).join(" ");
            };

            const clanComp = (currentWar && currentWar.clan?.members) ? getComposition(currentWar.clan.members) : getComposition(clanData.memberList);
            const oppComp = (currentWar && currentWar.opponent?.members) ? getComposition(currentWar.opponent.members) : (opponentData ? getComposition(opponentData.memberList) : "N/A");

            const getDuration = (endTime) => {
                if (!endTime) return "N/A";
                const formattedDate = endTime.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, "$1-$2-$3T$4:$5:$6");
                const diff = new Date(formattedDate) - Date.now();
                if (diff <= 0) return "Finished";
                const days = Math.floor(diff / (1000 * 60 * 60 * 24));
                const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
                return days > 0 ? `${days}d ${hours}h` : `${hours}h ${mins}m`;
            };

            const embed = new EmbedBuilder()
                .setTitle(`${clanData.name} vs ${opponentName}`)
                .setThumbnail(clanData.badgeUrls?.medium || null)
                .setColor(0xFFA500)
                .setDescription(
                    `[${clanData.name}](https://link.clashofclans.com/en?action=OpenClanProfile&tag=${clanData.tag.replace("#", "")}) (\`${clanData.tag}\`) **VS** **[${opponentName}](https://link.clashofclans.com/en?action=OpenClanProfile&tag=${opponentTag.replace("#", "")})** (\`${opponentTag}\`)\n\n` +
                    `**Team Size:** ${currentWar?.teamSize ? `${currentWar.teamSize} vs ${currentWar.teamSize}` : "50 vs 50"}\n` +
                    `**Ends in:** ${getDuration(currentWar?.endTime)}\n\n` +
                    `**${clanData.name} Composition**\n${clanComp}\n\n` +
                    `**${opponentName} Composition**\n${oppComp}\n\n` +
                    `Select the match result below to send the war mail:`
                )
                .setTimestamp();

            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`manwar_win`).setLabel("Win").setStyle(ButtonStyle.Success),
                new ButtonBuilder().setCustomId(`manwar_lose`).setLabel("Lose").setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId(`manwar_mis`).setLabel("Mismatch").setStyle(ButtonStyle.Primary),
                new ButtonBuilder().setCustomId(`manwar_bl`).setLabel("Miss/BL").setStyle(ButtonStyle.Secondary)
            );

            const ping = roleData.leaderRoleId ? `<@&${roleData.leaderRoleId}>` : "";
            const promptMsg = await channel.send({ content: ping, embeds: [embed], components: [row] });

            // Update warState.json immediately so background monitoring doesn't prompt again
            const STATE_PATH = path.join(__dirname, "../../../data/warState.json");
            const warState = fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, "utf-8")) : {};
            const warUniqueId = `${currentWar.opponent?.tag || opponentTagFromApi || "N/A"}_${currentWar?.preparationStartTime || "N/A"}`;
            warState[clanTag] = warUniqueId;
            fs.writeFileSync(STATE_PATH, JSON.stringify(warState, null, 2));

            return true;

        } catch (promptErr) {
            if (apiLogger) await apiLogger(`Manual prompt error for ${clanTag}: ${promptErr.message}`);
            return false;
        }
    } catch (error) {
        if (apiLogger) await apiLogger(`Fatal error in sendWarNotification for ${clanTag}: ${error.message}`);
        return false;
    }
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName("send-fwamails")
        .setDescription("Check the latest war results and send to clan channels"),

    async execute(interaction, context) {
        if (!checkPermission('send-fwamails', interaction)) {
            return interaction.reply({ content: '❌ You do not have permission to use this command.', flags: [MessageFlags.Ephemeral] });
        }
        const { coc, emoji: emojiUtils, client } = context;
        try { await interaction.deferReply({ flags: MessageFlags.Ephemeral }); } catch (err) { if (err.code !== 10062) console.error(err); return true; }

        try {
            const dataManager = require("../../../utils/dataManager.js");
            const clanRoles = dataManager.getClanRoles();
            let successCount = 0;
            let failCount = 0;
            const results = [];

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
                const API_LOGS_ID = process.env.API_LOGS || "1482784031954305024";
                const logChannel = await client.channels.fetch(API_LOGS_ID).catch(() => null);
                if (logChannel) await logChannel.send(`\`[API LOG]\` ${msg}`).catch(() => null);
            };

            for (const [tag, roleData] of Object.entries(clanRoles)) {
                if (roleData.clanType && roleData.clanType.toLowerCase() !== "fwa") continue;
                const success = await sendWarNotification(client, coc, emojiUtils, tag, roleData, apiLogger, false);
                if (success) {
                    successCount++;
                    results.push(`✅ **${tag}**: Success`);
                } else {
                    failCount++;
                    results.push(`❌ **${tag}**: Failed`);
                }
            }

            const summaryEmbed = new EmbedBuilder()
                .setTitle("📤 War Mail Distribution")
                .setDescription(results.join("\n"))
                .setColor(failCount === 0 ? 0x00FF00 : 0xFFA500)
                .setTimestamp();

            await interaction.editReply({ embeds: [summaryEmbed] });
        } catch (error) {
            if (interaction.deferred) await interaction.editReply("❌ Error distributing reports.");
        }
    },


    async startAutoMonitoring(client, config, emojiUtils) {
        const coc = require("../../../utils/cocManager.js");
        const dataManager = require("../../../utils/dataManager.js");
        const STATE_PATH = path.join(__dirname, "../../../data/warState.json");
        const API_LOGS_ID = process.env.API_LOGS || "1482784031954305024";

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
            const logChannel = await client.channels.fetch(API_LOGS_ID).catch(() => null);
            if (logChannel) await logChannel.send(`\`[AUTO MONITOR]\` ${msg}`).catch(() => null);
        };

        console.log("📡 War monitoring service started via mail.js");

        // Restore pending BL/Mismatch battle-day swap reminders after restart
        try {
            const warTypeData = dataManager.getWarType();
            const clanRoles = dataManager.getClanRoles();
            for (const [tag, entry] of Object.entries(warTypeData)) {
                if (!entry || entry.swapNotified) continue;
                if (entry.wartype !== "Blacklisted Match" && entry.wartype !== "Mismatch") continue;
                const roleInfo = clanRoles[tag];
                if (!roleInfo || (roleInfo.clanType || "fwa").toLowerCase() !== "fwa") continue;
                if (entry.startTime) {
                    const startMs = parseCocTimeMs(entry.startTime);
                    // Only restore if battle day hasn't long passed (> 24h ago)
                    if (startMs && Date.now() - startMs < 24 * 60 * 60 * 1000) {
                        scheduleFwaSwapReminder(client, tag, entry.startTime, entry.warId || null);
                    }
                }
            }
        } catch (_) {}

        const nextCheckAt = new Map(); // clanTag -> timestamp (ms) for adaptive polling
        let isMonitorRunning = false;
        const runFwaWarMonitor = async () => {
            if (isMonitorRunning) return;
            isMonitorRunning = true;
            try {
                const now = Date.now();
                const clanRoles = dataManager.getClanRoles();
                let warState = fs.existsSync(STATE_PATH) ? JSON.parse(fs.readFileSync(STATE_PATH, "utf-8")) : {};

                const fwaEntries = Object.entries(clanRoles).filter(([tag, roleData]) =>
                    (!roleData.clanType || roleData.clanType.toLowerCase() === "fwa") &&
                    (nextCheckAt.get(tag) || 0) <= now
                );

                await Promise.all(fwaEntries.map(async ([tag, roleData]) => {
                    try {
                        const currentWar = await coc.getCurrentWar(tag);
                        if (!currentWar || currentWar.state === "notInWar" || currentWar.state === "warEnded") {
                            nextCheckAt.set(tag, Date.now() + 30 * 1000);
                            return;
                        }

                        const warUniqueId = `${currentWar.opponent.tag}_${currentWar.preparationStartTime}`;
                        if (warState[tag] !== warUniqueId) {
                            await apiLogger(`🆕 New match for ${tag}!`);
                            const success = await sendWarNotification(client, coc, emojiUtils, tag, roleData, apiLogger);
                            if (success) {
                                warState[tag] = warUniqueId;
                                fs.writeFileSync(STATE_PATH, JSON.stringify(warState, null, 2));
                            }
                        }

                        // Skip polling while clan is in preparation/inWar until endTime
                        const endMs = parseCocTimeMs(currentWar.endTime);
                        if (endMs && endMs > Date.now()) {
                            nextCheckAt.set(tag, endMs);
                        } else {
                            nextCheckAt.set(tag, Date.now() + 30 * 1000);
                        }
                    } catch (err) {
                        nextCheckAt.set(tag, Date.now() + 60 * 1000);
                    }
                }));
            } catch (error) {
            } finally {
                isMonitorRunning = false;
            }
        };

        // Run immediately on startup and tick every 30s (clans in war are skipped until endTime)
        runFwaWarMonitor();
        setInterval(runFwaWarMonitor, 30 * 1000);

        client.on('interactionCreate', async interaction => {
            if (!interaction.isButton() || !interaction.customId.startsWith('manwar_')) return;
            
            try {
                const description = interaction.message.embeds[0]?.description || "";
                const tagMatch = description.match(/\`(#.*?)\`/);
                if (!tagMatch) {
                    return interaction.reply({ content: "❌ Could not determine the clan for this interaction.", flags: MessageFlags.Ephemeral });
                }
                const clanTag = tagMatch[1];

                const dataManager = require("../../../utils/dataManager.js");
                const clanRoles = dataManager.getClanRoles();
                const roleData = clanRoles[clanTag];
                if (!roleData) return interaction.reply({ content: "❌ Clan roles not configured for this clan.", flags: MessageFlags.Ephemeral });

                if (roleData.leaderRoleId && !interaction.member.roles.cache.has(roleData.leaderRoleId)) {
                    return interaction.reply({ content: "❌ Only clan leaders can confirm this.", flags: MessageFlags.Ephemeral });
                }

                try { await interaction.deferUpdate(); } catch (err) { if (err.code !== 10062) console.error(err); return true; }

                let manualMatchType = "FWA Match";
                let manualIsWin = false;

                if (interaction.customId === 'manwar_win') {
                    manualIsWin = true;
                } else if (interaction.customId === 'manwar_lose') {
                    manualIsWin = false;
                } else if (interaction.customId === 'manwar_bl') {
                    manualMatchType = "Blacklisted Match";
                    manualIsWin = false;
                } else if (interaction.customId === 'manwar_mis') {
                    manualMatchType = "Mismatch";
                    manualIsWin = false;
                }

                const clanData = await coc.getClan(clanTag).catch(() => null);
                const currentWar = await coc.getCurrentWar(clanTag).catch(() => null);
                
                if (!clanData || !currentWar) {
                     return interaction.editReply({ content: "❌ Could not fetch clan data or current war data.", components: [] }).catch(()=>{});
                }

                const opponentTagFromApi = currentWar?.opponent?.tag || "N/A";
                const opponentName = currentWar?.opponent?.name || "Unknown";

                const finalFwaData = {
                    warInfo: { syncNumber: "N/A", warId: "N/A", opponentTag: opponentTagFromApi, opponentName: opponentName },
                    pointsSummary: "N/A",
                    tieBreakerNote: ""
                };

                await dispatchWarEmbed(client, coc, emojiUtils, clanTag, roleData, clanData, currentWar, manualMatchType, manualIsWin, finalFwaData, apiLogger);

                const confirmedText = manualIsWin ? "Win" : (manualMatchType === "Blacklisted Match" ? "Blacklisted/Miss" : (manualMatchType === "Mismatch" ? "Mismatch" : "Lose"));
                await interaction.editReply({
                    content: `✅ War result manually confirmed as **${confirmedText}** by ${interaction.user}`,
                    embeds: [],
                    components: []
                }).catch(()=>{});
            } catch (err) {
                console.error("Global manwar error:", err);
                const errPayload = { content: `❌ An error occurred processing the result: ${err.message}`, components: [] };
                if (interaction.deferred || interaction.replied) {
                    interaction.editReply(errPayload).catch(() => {});
                } else {
                    interaction.reply({ content: errPayload.content, flags: [MessageFlags.Ephemeral] }).catch(() => {});
                }
            }
        });
    },

    dispatchWarEmbed,
    fetchDetailedWarData,
    sendWarNotification,
    fwaFetch,
    stripHtml,
    compareClanTags,
    determineFwaWarOutcome,
    sendFwaSwapReminder,
    scheduleFwaSwapReminder
};