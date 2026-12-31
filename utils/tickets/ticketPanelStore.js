const {
    EmbedBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    StringSelectMenuBuilder,
    AttachmentBuilder
} = require('discord.js');
const fs = require('fs');
const path = require('path');
const { getEmoji } = require('../emoji.js');

const CATEGORY_KEYS = ['fwa', 'war', 'rep', 'staff', 'alliance'];
const BUILTIN_PANEL_KEYS = [
    'clan',
    'fwa',
    'war',
    'rep',
    'staff',
    'alliance',
    'help',
    'help_cwl',
    'help_general',
    'help_clan_change'
];
const ALL_PANEL_KEYS = BUILTIN_PANEL_KEYS;

const ACTION_TO_CATEGORY = {
    apply_clan: 'clan',
    apply_fwa: 'fwa',
    apply_war: 'war',
    rep_apply: 'rep',
    staff_apply: 'staff',
    alliance_apply: 'alliance',
    help_assistance: 'help',
    help_cwl: 'help_cwl',
    help_general: 'help_general',
    help_clan_change: 'help_clan_change'
};

const CATEGORY_TO_CUSTOM_ID = {
    clan: 'apply_clan',
    fwa: 'apply_fwa',
    war: 'apply_war',
    rep: 'rep_apply',
    staff: 'staff_apply',
    alliance: 'alliance_apply',
    help: 'help_assistance',
    help_cwl: 'help_cwl',
    help_general: 'help_general',
    help_clan_change: 'help_clan_change'
};

const BUTTON_STYLES = {
    Primary: ButtonStyle.Primary,
    Secondary: ButtonStyle.Secondary,
    Success: ButtonStyle.Success,
    Danger: ButtonStyle.Danger
};

function cleanIdArray(list) {
    if (!Array.isArray(list)) return [];
    return [...new Set(list.map(id => String(id).trim()).filter(Boolean))];
}

function sanitizePing(rawPing = {}, defPing = {}) {
    const hasSplit =
        Array.isArray(rawPing?.normalRoleIds) ||
        Array.isArray(rawPing?.normalUserIds) ||
        Array.isArray(rawPing?.ghostRoleIds) ||
        Array.isArray(rawPing?.ghostUserIds);

    const legacyRoles = cleanIdArray(rawPing?.roleIds ?? defPing?.roleIds);
    const legacyUsers = cleanIdArray(rawPing?.userIds ?? defPing?.userIds);
    const legacyMode = ['normal', 'ghost', 'none'].includes(rawPing?.mode)
        ? rawPing.mode
        : (defPing?.mode || 'normal');

    let normalRoleIds;
    let normalUserIds;
    let ghostRoleIds;
    let ghostUserIds;

    if (hasSplit) {
        normalRoleIds = cleanIdArray(rawPing?.normalRoleIds);
        normalUserIds = cleanIdArray(rawPing?.normalUserIds);
        ghostRoleIds = cleanIdArray(rawPing?.ghostRoleIds);
        ghostUserIds = cleanIdArray(rawPing?.ghostUserIds);
    } else if (legacyMode === 'ghost') {
        normalRoleIds = [];
        normalUserIds = [];
        ghostRoleIds = legacyRoles;
        ghostUserIds = legacyUsers;
    } else if (legacyMode === 'none') {
        normalRoleIds = [];
        normalUserIds = [];
        ghostRoleIds = [];
        ghostUserIds = [];
    } else {
        normalRoleIds = legacyRoles;
        normalUserIds = legacyUsers;
        ghostRoleIds = [];
        ghostUserIds = [];
    }

    const enabled = typeof rawPing?.enabled === 'boolean'
        ? rawPing.enabled
        : legacyMode !== 'none';
    const roleIds = [...new Set([...normalRoleIds, ...ghostRoleIds])];
    const userIds = [...new Set([...normalUserIds, ...ghostUserIds])];
    const hasNormal = normalRoleIds.length > 0 || normalUserIds.length > 0;
    const hasGhost = ghostRoleIds.length > 0 || ghostUserIds.length > 0;
    const mode = !enabled ? 'none' : (!hasNormal && hasGhost ? 'ghost' : 'normal');

    return {
        enabled,
        mode,
        normalRoleIds,
        normalUserIds,
        ghostRoleIds,
        ghostUserIds,
        roleIds,
        userIds
    };
}

function sanitizeAccess(rawAccess = {}, defAccess = {}) {
    return {
        includeTicketOwner: true,
        roleIds: cleanIdArray(rawAccess?.roleIds ?? defAccess?.roleIds),
        userIds: cleanIdArray(rawAccess?.userIds ?? defAccess?.userIds)
    };
}

function createDefaultCategory(key, overrides = {}) {
    return {
        key,
        enabled: true,
        interactionType: 'button', // 'button' | 'select'
        label: overrides.label || key.toUpperCase(),
        emoji: overrides.emoji || '',
        buttonStyle: overrides.buttonStyle || 'Primary',
        selectDescription: overrides.selectDescription || `Open a ${key.toUpperCase()} ticket`,
        actionMode: overrides.actionMode === 'submenu' ? 'submenu' : 'direct',
        subMenu: {
            prompt: overrides.subMenu?.prompt || '',
            childKeys: Array.isArray(overrides.subMenu?.childKeys) ? [...overrides.subMenu.childKeys] : []
        },
        ping: sanitizePing(overrides.ping || { mode: 'normal', roleIds: [], userIds: [] }),
        access: sanitizeAccess(overrides.access || { includeTicketOwner: true, roleIds: [], userIds: [] }),
        embed: {
            customized: false,
            title: overrides.embedTitle || '',
            description: overrides.embedDescription || '',
            color: overrides.embedColor || '#5865F2',
            thumbnailUrl: '',
            imageUrl: '',
            footerText: '',
            footerIcon: '',
            authorName: '',
            authorIcon: '',
            fields: []
        }
    };
}

function getDefaultConfig() {
    return {
        panel: {
            name: 'Main Ticket Panel',
            categoryId: '1154108820570771616',
            channelId: '1154111265258614795',
            messageId: '1551609140919402668',
            title: `${getEmoji('blood')} Apply to be a part of Blood Alliance! ${getEmoji('sheild')}`,
            description:
                `### ${getEmoji('wow')} Thank you for showing interest in The Blood Alliance!\n` +
                `${getEmoji('chain')} Before we proceed, please link your account(s) to initiate a ticket and begin your journey.\n\n` +
                `${getEmoji('cocfight')} Whether you're here to apply for one of our FWA clans, support the Blood Alliance as a dedicated staff member, join our growing family of warriors, or enjoy the ride in Lazy CWL — you're more than welcome. We're glad to have you!\n\n` +
                `• Want to **join a clan?** - Click ${getEmoji('coc')} **Clan Apply**.\n` +
                `• Want to **become a rep and help our clans grow?** - Click ${getEmoji('crown')} **Rep Apply**.\n` +
                `• Want to **support us in any other way?** - Click ${getEmoji('wow')} **Staff Apply**.\n` +
                `• Want **your clan to join the alliance?** - Click ${getEmoji('blood')} **Alliance Apply**.\n` +
                `• Need **general help or assistance?** - Click ${getEmoji('question')} **Help Assistance**.\n\n` +
                `${getEmoji('bluestar')} **Welcome to the Blood Alliance. Let the journey begin!** ${getEmoji('bluestar')}`,
            color: '#FF0000',
            imageUrl: ''
        },
        categories: {
            clan: createDefaultCategory('clan', {
                label: 'Clan Apply',
                emoji: '🏰',
                buttonStyle: 'Primary',
                selectDescription: 'Choose FWA or War clan application',
                actionMode: 'submenu',
                subMenu: {
                    prompt: '### Welcome to Blood Alliance!\nWhich type of clan would you like to apply for?',
                    childKeys: ['fwa', 'war']
                },
                embedTitle: 'Clan Application',
                embedColor: '#FF0000'
            }),
            fwa: createDefaultCategory('fwa', {
                label: 'FWA Apply',
                emoji: getEmoji('bluefwa'),
                buttonStyle: 'Primary',
                selectDescription: 'Apply to join an FWA clan',
                embedTitle: `${getEmoji('whitefwa')} FWA Clan Application`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to the Clan Application! ${getEmoji('heart')} **\n\n` +
                    `${getEmoji('pinkdot')} Thank you for your interest in joining one of our Clash of Clans clans.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below to begin. You'll be asked a few questions about your account, experience, and preferences.\n\n` +
                    `${getEmoji('orangedot')} Please provide accurate information so our leadership team can review your application quickly.\n\n` +
                    `${getEmoji('orangedot')} Once submitted, a clan leader will review your application and get back to you as soon as possible.\n\n` +
                    `Good luck, Chief! ${getEmoji('cocfight')}`,
                embedColor: '#FF4D4D'
            }),
            war: createDefaultCategory('war', {
                label: 'War Apply',
                emoji: getEmoji('cocfight'),
                buttonStyle: 'Danger',
                selectDescription: 'Apply to join a War clan',
                embedTitle: `${getEmoji('reddot')} War Clan Application`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to the Clan Application!**\n\n` +
                    `${getEmoji('pinkdot')} Thank you for your interest in joining one of our Clash of Clans clans.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below to begin. You'll be asked a few questions about your account, experience, and preferences.\n\n` +
                    `${getEmoji('orangedot')} Please provide accurate information so our leadership team can review your application quickly.\n\n` +
                    `${getEmoji('orangedot')} Once submitted, a clan leader will review your application and get back to you as soon as possible.\n\n` +
                    `Good luck, Chief! ⚔️`,
                embedColor: '#CC0000'
            }),
            rep: createDefaultCategory('rep', {
                label: 'Rep Apply',
                emoji: getEmoji('crown'),
                buttonStyle: 'Primary',
                selectDescription: 'Apply to become a Clan Rep',
                embedTitle: `${getEmoji('reddot')} Rep Application`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to the Rep-Application Ticket!**\n\n` +
                    `${getEmoji('pinkdot')} We're glad you're interested in joining the Blood Alliance Leaders family.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below and answer all the questions honestly. This helps our leadership team review your request efficiently.\n\n` +
                    `${getEmoji('orangedot')} After you submit, a member of our management team will review your application and get back to you shortly.\n\n` +
                    `Good luck! 🛡️`,
                embedColor: '#00FF00'
            }),
            staff: createDefaultCategory('staff', {
                label: 'Staff Apply',
                emoji: getEmoji('wow'),
                buttonStyle: 'Danger',
                selectDescription: 'Apply to join the Staff team',
                embedTitle: `${getEmoji('reddot')} Staff Application`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to the Staff Application!**\n\n` +
                    `${getEmoji('pinkdot')} Thank you for stepping up to help manage the Blood Alliance.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below to answer a few quick questions about your experience and the role you're applying for.\n\n` +
                    `${getEmoji('orangedot')} Take your time to provide detailed answers, as this will help the admin team review your application.\n\n` +
                    `Good luck! 🛠️`,
                embedColor: '#00FF00'
            }),
            alliance: createDefaultCategory('alliance', {
                label: 'Alliance Apply',
                emoji: getEmoji('blood'),
                buttonStyle: 'Success',
                selectDescription: 'Apply for your clan to join Blood Alliance',
                embedTitle: `${getEmoji('reddot')} Alliance Partnership`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to the Alliance Partnership Ticket!**\n\n` +
                    `${getEmoji('pinkdot')} We're excited about the possibility of partnering with your clan.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below to share details about your clan and why you'd like to join our alliance.\n\n` +
                    `${getEmoji('orangedot')} A member of our executive team will review your application and respond as soon as possible.\n\n` +
                    `Thank you for reaching out! 🤝`,
                embedColor: '#00FF00'
            }),
            help: createDefaultCategory('help', {
                label: 'Help Assistance',
                emoji: getEmoji('question'),
                buttonStyle: 'Secondary',
                selectDescription: 'General support, CWL, or clan transfer help',
                actionMode: 'submenu',
                subMenu: {
                    prompt:
                        `### ${getEmoji('question')} Help & Assistance\n` +
                        `> Please select the type of support you need below.\n\n` +
                        `${getEmoji('cocfight')} **CWL** — For CWL-related queries and issues\n` +
                        `${getEmoji('question')} **General Support** — For general questions or server help\n` +
                        `${getEmoji('coc')} **Clan Change** — To request a clan transfer or change`,
                    childKeys: ['help_cwl', 'help_general', 'help_clan_change']
                },
                embedTitle: `${getEmoji('reddot')} Support Assistance`,
                embedColor: '#5865F2'
            }),
            help_cwl: createDefaultCategory('help_cwl', {
                label: 'CWL',
                emoji: getEmoji('cocfight'),
                buttonStyle: 'Danger',
                selectDescription: 'For CWL-related queries and issues',
                embedTitle: `${getEmoji('reddot')} Support Assistance`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to Support!**\n\n` +
                    `${getEmoji('pinkdot')} Need help? You're in the right place.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below and describe the issue you're facing or the question you have.\n\n` +
                    `${getEmoji('orangedot')} Please provide as much detail as possible so our support team can assist you efficiently.\n\n` +
                    `We'll be with you shortly! 💬`,
                embedColor: '#00FF00'
            }),
            help_general: createDefaultCategory('help_general', {
                label: 'General Support',
                emoji: getEmoji('question'),
                buttonStyle: 'Primary',
                selectDescription: 'For general questions or server help',
                embedTitle: `${getEmoji('reddot')} Support Assistance`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to Support!**\n\n` +
                    `${getEmoji('pinkdot')} Need help? You're in the right place.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below and describe the issue you're facing or the question you have.\n\n` +
                    `${getEmoji('orangedot')} Please provide as much detail as possible so our support team can assist you efficiently.\n\n` +
                    `We'll be with you shortly! 💬`,
                embedColor: '#00FF00'
            }),
            help_clan_change: createDefaultCategory('help_clan_change', {
                label: 'Clan Change',
                emoji: getEmoji('coc'),
                buttonStyle: 'Secondary',
                selectDescription: 'To request a clan transfer or change',
                embedTitle: `${getEmoji('reddot')} Support Assistance`,
                embedDescription:
                    `${getEmoji('parrow')} **Welcome to Support!**\n\n` +
                    `${getEmoji('pinkdot')} Need help? You're in the right place.\n\n` +
                    `${getEmoji('orangedot')} Click **Start Application** below and describe the issue you're facing or the question you have.\n\n` +
                    `${getEmoji('orangedot')} Please provide as much detail as possible so our support team can assist you efficiently.\n\n` +
                    `We'll be with you shortly! 💬`,
                embedColor: '#00FF00'
            })
        }
    };
}

let panelConfigCache = null;
let panelConfigChangeStream = null;
let pendingSave = Promise.resolve();
let lastLocalSaveAt = 0;

function mergeCategory(key, incCat = {}, defCat) {
    const base = defCat || createDefaultCategory(key);
    const rawSub = incCat?.subMenu || {};
    return {
        ...base,
        ...incCat,
        key,
        enabled: typeof incCat?.enabled === 'boolean' ? incCat.enabled : base.enabled,
        interactionType: ['button', 'select'].includes(incCat?.interactionType) ? incCat.interactionType : base.interactionType,
        buttonStyle: BUTTON_STYLES[incCat?.buttonStyle] ? incCat.buttonStyle : base.buttonStyle,
        actionMode: ['direct', 'submenu'].includes(incCat?.actionMode) ? incCat.actionMode : (base.actionMode || 'direct'),
        subMenu: {
            prompt: String(rawSub.prompt ?? base.subMenu?.prompt ?? '').slice(0, 2000),
            childKeys: Array.isArray(rawSub.childKeys)
                ? [...new Set(rawSub.childKeys.map(k => String(k).trim().toLowerCase()).filter(k => k && k !== key))]
                : [...(base.subMenu?.childKeys || [])]
        },
        ping: sanitizePing(incCat?.ping, base.ping),
        access: sanitizeAccess(incCat?.access, base.access),
        embed: {
            ...base.embed,
            ...(incCat?.embed || {}),
            fields: Array.isArray(incCat?.embed?.fields)
                ? incCat.embed.fields.slice(0, 25).map(f => ({
                    name: String(f?.name || '').slice(0, 256),
                    value: String(f?.value || '').slice(0, 1024),
                    inline: Boolean(f?.inline)
                })).filter(f => f.name || f.value)
                : []
        }
    };
}

function mergeWithDefaults(rawData) {
    const def = getDefaultConfig();
    if (!rawData || typeof rawData !== 'object') return def;

    const merged = {
        panel: { ...def.panel, ...(rawData.panel || {}) },
        categories: {}
    };

    const incomingCats = rawData.categories && typeof rawData.categories === 'object' ? rawData.categories : {};
    const orderedKeys = [];
    const pushKey = (k) => {
        const clean = String(k || '').trim().toLowerCase();
        if (/^[a-z0-9_-]{2,40}$/.test(clean) && !orderedKeys.includes(clean)) {
            orderedKeys.push(clean);
        }
    };

    for (const k of Object.keys(incomingCats)) pushKey(k);
    for (const k of BUILTIN_PANEL_KEYS) pushKey(k);

    for (const key of orderedKeys.slice(0, 25)) {
        merged.categories[key] = mergeCategory(key, incomingCats[key], def.categories[key]);
    }

    return merged;
}

function startChangeStream() {
    if (panelConfigChangeStream) return;
    try {
        const { TicketPanelConfig } = require('../mongodb.js');
        const stream = TicketPanelConfig.watch([{ $match: { 'fullDocument.key': 'default' } }], { fullDocument: 'updateLookup' });
        panelConfigChangeStream = stream;

        stream.on('change', (change) => {
            if (Date.now() - lastLocalSaveAt < 2000) return;
            if (change.operationType === 'delete') {
                panelConfigCache = getDefaultConfig();
                return;
            }
            if (change.fullDocument?.data) {
                panelConfigCache = mergeWithDefaults(change.fullDocument.data);
            }
        });

        stream.on('error', () => {
            if (panelConfigChangeStream === stream) panelConfigChangeStream = null;
            stream.close().catch(() => {});
            const t = setTimeout(() => {
                if (require('mongoose').connection.readyState === 1) {
                    initFromMongo().catch(() => {});
                }
            }, 5000);
            if (t.unref) t.unref();
        });

        stream.on('close', () => {
            if (panelConfigChangeStream === stream) panelConfigChangeStream = null;
        });
    } catch (_) {
        // Non-fatal if watch unsupported
    }
}

async function initFromMongo() {
    try {
        const { TicketPanelConfig } = require('../mongodb.js');
        const doc = await TicketPanelConfig.findOne({ key: 'default' }, { _id: 0, data: 1 }).lean();
        panelConfigCache = mergeWithDefaults(doc?.data || null);
        startChangeStream();
        console.log('✅ Loaded TicketPanelConfig from MongoDB (discord.ticketpanelconfigs)');
    } catch (err) {
        if (!panelConfigCache) panelConfigCache = getDefaultConfig();
        console.error('Error loading TicketPanelConfig from MongoDB:', err.message);
    }
}

function getConfig() {
    if (!panelConfigCache) {
        panelConfigCache = getDefaultConfig();
    }
    return JSON.parse(JSON.stringify(panelConfigCache));
}

function getCategory(categoryKey) {
    if (!categoryKey) return null;
    if (!panelConfigCache) {
        panelConfigCache = getDefaultConfig();
    }
    const cat = panelConfigCache.categories?.[categoryKey];
    return cat ? JSON.parse(JSON.stringify(cat)) : null;
}

function getCustomIdForCategory(key) {
    if (CATEGORY_TO_CUSTOM_ID[key]) return CATEGORY_TO_CUSTOM_ID[key];
    return `ticket_custom:${key}`;
}

function resolveCategoryKey(customId) {
    if (!customId) return null;
    const str = String(customId);
    if (ACTION_TO_CATEGORY[str]) return ACTION_TO_CATEGORY[str];
    if (str.startsWith('ticket_custom:')) {
        return str.slice('ticket_custom:'.length);
    }
    if (!panelConfigCache) panelConfigCache = getDefaultConfig();
    if (panelConfigCache.categories?.[str]) return str;
    return null;
}

/**
 * Update RAM cache directly from website webhook without extra MongoDB reads/writes.
 */
function setCacheFromWebhook(nextConfig) {
    const incoming = nextConfig && typeof nextConfig === 'object' ? nextConfig : {};
    const merged = mergeWithDefaults(incoming);
    if (!merged.panel.categoryId && panelConfigCache?.panel?.categoryId) {
        merged.panel.categoryId = panelConfigCache.panel.categoryId;
    }
    if (!merged.panel.channelId && panelConfigCache?.panel?.channelId) {
        merged.panel.channelId = panelConfigCache.panel.channelId;
    }
    if (!merged.panel.messageId && panelConfigCache?.panel?.messageId) {
        merged.panel.messageId = panelConfigCache.panel.messageId;
    }
    panelConfigCache = merged;
    lastLocalSaveAt = Date.now();
    return getConfig();
}

async function saveConfig(nextConfig) {
    const merged = mergeWithDefaults(nextConfig);
    panelConfigCache = merged;
    lastLocalSaveAt = Date.now();

    pendingSave = pendingSave.then(async () => {
        lastLocalSaveAt = Date.now();
        const mongoose = require('mongoose');
        const { TicketPanelConfig, connectToDatabase } = require('../mongodb.js');
        if (mongoose.connection.readyState !== 1) {
            await connectToDatabase();
        }
        if (mongoose.connection.readyState === 1) {
            await TicketPanelConfig.updateOne(
                { key: 'default' },
                { $set: { key: 'default', data: merged } },
                { upsert: true }
            );
        }
    });

    await pendingSave;
    return getConfig();
}

function validateCategoryPayload(key, payload) {
    if (!key || !/^[a-z0-9_-]{2,40}$/i.test(String(key))) {
        return { valid: false, error: `Invalid category key "${key}".` };
    }
    if (!payload || typeof payload !== 'object') {
        return { valid: false, error: 'Category payload must be an object.' };
    }
    if (payload.interactionType && !['button', 'select'].includes(payload.interactionType)) {
        return { valid: false, error: 'interactionType must be "button" or "select".' };
    }
    if (payload.buttonStyle && !BUTTON_STYLES[payload.buttonStyle]) {
        return { valid: false, error: 'Invalid buttonStyle.' };
    }
    if (payload.ping?.mode && !['normal', 'ghost', 'none'].includes(payload.ping.mode)) {
        return { valid: false, error: 'ping.mode must be "normal", "ghost", or "none".' };
    }
    if (payload.embed?.color && !/^#?[0-9a-fA-F]{6}$/.test(String(payload.embed.color).trim())) {
        return { valid: false, error: 'embed.color must be a 6-digit hex color (e.g. #5865F2).' };
    }
    if (payload.embed?.title && String(payload.embed.title).length > 256) {
        return { valid: false, error: 'embed.title must be <= 256 characters.' };
    }
    if (payload.embed?.description && String(payload.embed.description).length > 4096) {
        return { valid: false, error: 'embed.description must be <= 4096 characters.' };
    }
    return { valid: true };
}

async function saveCategory(key, categoryPayload) {
    const check = validateCategoryPayload(key, categoryPayload);
    if (!check.valid) throw new Error(check.error);

    const current = getConfig();
    const existing = current.categories[key] || createDefaultCategory(key);
    current.categories[key] = mergeCategory(key, {
        ...existing,
        ...categoryPayload,
        ping: { ...existing.ping, ...(categoryPayload.ping || {}) },
        access: { ...existing.access, ...(categoryPayload.access || {}) },
        embed: { ...existing.embed, ...(categoryPayload.embed || {}) }
    }, existing);
    return await saveConfig(current);
}

async function resetCategory(key) {
    if (!BUILTIN_PANEL_KEYS.includes(key)) {
        throw new Error(`Unknown built-in category "${key}".`);
    }
    const current = getConfig();
    const def = getDefaultConfig();
    current.categories[key] = def.categories[key];
    return await saveConfig(current);
}

function parseColor(hex, fallback = 0x5865F2) {
    if (!hex) return fallback;
    const clean = String(hex).trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return parseInt(clean, 16);
    return fallback;
}

function parseDiscordEmojiInput(rawEmoji) {
    const str = String(rawEmoji || '').trim();
    if (!str) return null;
    const customMatch = str.match(/^<(a?):([a-zA-Z0-9_]{1,64}):(\d{16,22})>$/);
    if (customMatch) {
        return {
            animated: customMatch[1] === 'a',
            name: customMatch[2],
            id: customMatch[3]
        };
    }
    if (/^\d{16,22}$/.test(str)) {
        return { id: str };
    }
    return str;
}

function renderPlaceholders(template, vars = {}) {
    if (!template || typeof template !== 'string') return '';
    return template
        .replace(/\{user\}/gi, vars.user || '')
        .replace(/\{username\}/gi, vars.username || '')
        .replace(/\{userId\}/gi, vars.userId || '')
        .replace(/\{ticketId\}/gi, vars.ticketId || '')
        .replace(/\{channel\}/gi, vars.channel || '')
        .replace(/\{category\}/gi, vars.category || '')
        .replace(/\{clanName\}/gi, vars.clanName || '');
}

function buildCustomWelcomeEmbed(categoryKey, defaultEmbed, vars = {}) {
    const cat = getCategory(categoryKey);
    if (!cat || !cat.embed || !cat.embed.customized) {
        return defaultEmbed;
    }

    const e = cat.embed;
    const embed = new EmbedBuilder().setColor(parseColor(e.color, 0x5865F2));

    if (e.title) embed.setTitle(renderPlaceholders(e.title, vars).slice(0, 256));
    if (e.description) embed.setDescription(renderPlaceholders(e.description, vars).slice(0, 4096));
    if (e.thumbnailUrl) embed.setThumbnail(e.thumbnailUrl);
    if (e.imageUrl) embed.setImage(e.imageUrl);
    if (e.authorName) {
        embed.setAuthor({
            name: renderPlaceholders(e.authorName, vars).slice(0, 256),
            iconURL: e.authorIcon || undefined
        });
    }
    if (e.footerText) {
        embed.setFooter({
            text: renderPlaceholders(e.footerText, vars).slice(0, 2048),
            iconURL: e.footerIcon || undefined
        });
    }
    if (Array.isArray(e.fields) && e.fields.length > 0) {
        embed.addFields(
            e.fields.slice(0, 25).map(f => ({
                name: renderPlaceholders(f.name, vars).slice(0, 256) || '\u200b',
                value: renderPlaceholders(f.value, vars).slice(0, 1024) || '\u200b',
                inline: Boolean(f.inline)
            }))
        );
    }

    return embed;
}

/**
 * Send ticket opening embed and apply configured normal + ghost pings strictly from RAM (0 DB calls).
 */
async function dispatchTicketPingAndWelcome(channel, categoryKey, defaultContent, welcomeEmbed, components, ticketUserId = null) {
    const cat = getCategory(categoryKey);
    const pingCfg = sanitizePing(cat?.ping || {});

    if (!pingCfg.enabled || pingCfg.mode === 'none') {
        await channel.send({ embeds: [welcomeEmbed], components });
        return;
    }

    const normalMentions = [
        ...(ticketUserId ? [`<@${ticketUserId}>`] : []),
        ...pingCfg.normalRoleIds.map(id => `<@&${id}>`),
        ...pingCfg.normalUserIds.map(id => `<@${id}>`)
    ];
    const ghostMentions = [
        ...pingCfg.ghostRoleIds.map(id => `<@&${id}>`),
        ...pingCfg.ghostUserIds.map(id => `<@${id}>`)
    ];

    const hasAnyConfiguredMentions =
        pingCfg.normalRoleIds.length > 0 ||
        pingCfg.normalUserIds.length > 0 ||
        pingCfg.ghostRoleIds.length > 0 ||
        pingCfg.ghostUserIds.length > 0;

    const visibleContent = hasAnyConfiguredMentions
        ? Array.from(new Set(normalMentions)).join(' ')
        : (defaultContent || (ticketUserId ? `<@${ticketUserId}>` : ''));

    await channel.send({
        content: visibleContent || undefined,
        embeds: [welcomeEmbed],
        components
    });

    if (ghostMentions.length > 0) {
        const ghostContent = `||${Array.from(new Set(ghostMentions)).join(' ')}||`;
        const ghostMsg = await channel.send({ content: ghostContent }).catch(() => null);
        if (ghostMsg) await ghostMsg.delete().catch(() => {});
    }
}

function buildPanelMessagePayload(emojiUtils, includeAttachment = true) {
    const cfg = getConfig();
    const p = cfg.panel || {};
    const resolveEmoji = emojiUtils?.getEmoji || (() => '');

    const defaultDesc =
        `### ${resolveEmoji('wow')} Thank you for showing interest in The Blood Alliance!\n` +
        `${resolveEmoji('chain')} Before we proceed, please link your account(s) to initiate a ticket and begin your journey.\n\n` +
        `${resolveEmoji('cocfight')} Whether you're here to apply for one of our FWA clans, support the Blood Alliance as a dedicated staff member, join our growing family of warriors, or enjoy the ride in Lazy CWL — you're more than welcome. We're glad to have you!\n\n` +
        `• Want to **join a clan?** - Click ${resolveEmoji('coc')} **Clan Apply**.\n` +
        `• Want to **become a rep and help our clans grow?** - Click ${resolveEmoji('crown')} **Rep Apply**.\n` +
        `• Want to **support us in any other way?** - Click ${resolveEmoji('wow')} **Staff Apply**.\n` +
        `• Want **your clan to join the alliance?** - Click ${resolveEmoji('blood')} **Alliance Apply**.\n` +
        `• Need **general help or assistance?** - Click ${resolveEmoji('question')} **Help Assistance**.\n\n` +
        `${resolveEmoji('bluestar')} **Welcome to the Blood Alliance. Let the journey begin!** ${resolveEmoji('bluestar')}`;

    const embed = new EmbedBuilder()
        .setTitle(p.title || `${resolveEmoji('blood')} Apply to be a part of Blood Alliance! ${resolveEmoji('sheild')}`)
        .setDescription(p.description || defaultDesc)
        .setColor(parseColor(p.color, 0xff0000));

    const files = [];
    if (p.imageUrl) {
        embed.setImage(p.imageUrl);
    } else if (includeAttachment) {
        const imgPath = path.join(__dirname, '../../assets/images/tickets.png');
        if (fs.existsSync(imgPath)) {
            files.push(new AttachmentBuilder(imgPath, { name: 'tickets.png' }));
            embed.setImage('attachment://tickets.png');
        }
    }

    const allEnabled = Object.values(cfg.categories || {}).filter(c => c && c.enabled !== false);

    // Hide child actions that belong inside an enabled sub-menu
    const claimedChildKeys = new Set();
    for (const cat of allEnabled) {
        if (cat.actionMode === 'submenu' && Array.isArray(cat.subMenu?.childKeys)) {
            for (const childKey of cat.subMenu.childKeys) {
                if (childKey !== cat.key) claimedChildKeys.add(childKey);
            }
        }
    }

    const topCats = allEnabled.filter(c => !claimedChildKeys.has(c.key));
    const buttonCategories = topCats.filter(c => c.interactionType !== 'select');
    const selectCategories = topCats.filter(c => c.interactionType === 'select');

    const components = [];
    for (let i = 0; i < buttonCategories.length && components.length < 4; i += 5) {
        const slice = buttonCategories.slice(i, i + 5);
        const row = new ActionRowBuilder();
        for (const cat of slice) {
            const btn = new ButtonBuilder()
                .setCustomId(getCustomIdForCategory(cat.key))
                .setLabel(String(cat.label || cat.key).slice(0, 80))
                .setStyle(BUTTON_STYLES[cat.buttonStyle] || ButtonStyle.Primary);
            const parsedEmoji = parseDiscordEmojiInput(cat.emoji);
            if (parsedEmoji) btn.setEmoji(parsedEmoji);
            row.addComponents(btn);
        }
        components.push(row);
    }

    if (selectCategories.length > 0 && components.length < 5) {
        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId('ticket_panel_select')
            .setPlaceholder('Select a ticket category...')
            .addOptions(
                selectCategories.slice(0, 25).map(cat => {
                    const opt = {
                        label: String(cat.label || cat.key).slice(0, 100),
                        description: String(cat.selectDescription || `Open ${cat.label} ticket`).slice(0, 100),
                        value: getCustomIdForCategory(cat.key)
                    };
                    const parsedEmoji = parseDiscordEmojiInput(cat.emoji);
                    if (parsedEmoji) opt.emoji = parsedEmoji;
                    return opt;
                })
            );
        components.push(new ActionRowBuilder().addComponents(selectMenu));
    }

    return { embeds: [embed], components, files };
}

function buildSubMenuPayload(parentKey, guild = null) {
    const cfg = getConfig();
    const parent = cfg.categories?.[parentKey];
    if (!parent || parent.actionMode !== 'submenu') return null;

    const children = (parent.subMenu?.childKeys || [])
        .map(k => cfg.categories?.[k])
        .filter(c => c && c.enabled !== false);

    if (children.length === 0) return null;

    const components = [];
    for (let i = 0; i < children.length && components.length < 5; i += 5) {
        const row = new ActionRowBuilder();
        for (const child of children.slice(i, i + 5)) {
            const btn = new ButtonBuilder()
                .setCustomId(getCustomIdForCategory(child.key))
                .setLabel(String(child.label || child.key).slice(0, 80))
                .setStyle(BUTTON_STYLES[child.buttonStyle] || ButtonStyle.Primary);
            const parsedEmoji = parseDiscordEmojiInput(child.emoji);
            if (parsedEmoji) btn.setEmoji(parsedEmoji);
            row.addComponents(btn);
        }
        components.push(row);
    }

    const prompt = String(parent.subMenu?.prompt || '').trim();
    if (parentKey === 'help') {
        const embed = new EmbedBuilder()
            .setTitle(`${parent.emoji ? `${parent.emoji} ` : ''}${parent.label || 'Help & Assistance'}`.slice(0, 256))
            .setDescription(prompt || 'Please select an option below.')
            .setColor(parseColor(parent.embed?.color, 0x5865F2))
            .setTimestamp();
        if (guild?.iconURL) {
            embed.setFooter({ text: 'Blood Alliance Support', iconURL: guild.iconURL() });
        }
        return { embeds: [embed], components };
    }

    return {
        content: prompt || `### ${parent.label || 'Select an Option'}`,
        components
    };
}

async function refreshDiscordPanel(client, emojiUtils) {
    if (!client) return { updated: false, reason: 'Discord client not ready' };
    const cfg = getConfig();
    const { channelId, messageId, imageUrl } = cfg.panel || {};
    if (!channelId || !messageId) {
        return { updated: false, reason: 'No ticket panel message recorded yet (run /setup-tickets first)' };
    }

    const channel = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
        return { updated: false, reason: 'Ticket panel channel not found' };
    }

    const msg = await channel.messages.fetch(messageId).catch(() => null);
    if (!msg) {
        return { updated: false, reason: 'Ticket panel message not found' };
    }

    const hasCustomImage = Boolean(String(imageUrl || '').trim());
    const singleTicketsAttachment =
        msg.attachments?.size === 1 &&
        msg.attachments?.some(a => a.name === 'tickets.png');

    if (hasCustomImage) {
        // Render only inside embed.image and strip any standalone attachments/content outside the embed
        const payload = buildPanelMessagePayload(emojiUtils, false);
        await msg.edit({
            content: '',
            embeds: payload.embeds,
            components: payload.components,
            attachments: [],
            files: []
        });
    } else if (singleTicketsAttachment) {
        const payload = buildPanelMessagePayload(emojiUtils, false);
        payload.embeds[0]?.setImage('attachment://tickets.png');
        await msg.edit({
            content: '',
            embeds: payload.embeds,
            components: payload.components
        });
    } else {
        const payload = buildPanelMessagePayload(emojiUtils, true);
        await msg.edit({
            content: '',
            embeds: payload.embeds,
            components: payload.components,
            attachments: [],
            files: payload.files
        });
    }

    return { updated: true, channelId, messageId };
}

module.exports = {
    CATEGORY_KEYS,
    ALL_PANEL_KEYS,
    BUILTIN_PANEL_KEYS,
    ACTION_TO_CATEGORY,
    CATEGORY_TO_CUSTOM_ID,
    getDefaultConfig,
    initFromMongo,
    getConfig,
    getCategory,
    getCustomIdForCategory,
    resolveCategoryKey,
    setCacheFromWebhook,
    saveConfig,
    saveCategory,
    resetCategory,
    validateCategoryPayload,
    renderPlaceholders,
    buildCustomWelcomeEmbed,
    dispatchTicketPingAndWelcome,
    buildPanelMessagePayload,
    buildSubMenuPayload,
    refreshDiscordPanel
};
