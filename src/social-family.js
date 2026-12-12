'use strict';

const { EmbedBuilder } = require('discord.js');
const { UserError } = require('./core');

const MAX_PARENTS = 2;
const MAX_CHILDREN = 10;
const isUserId = value => typeof value === 'string' && /^\d{17,20}$/u.test(value);
const record = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

function familySettings(store, guildId) {
    return guildId === null ? record(store.data.socialDirect) : store.guild(guildId);
}

function patchFamilySettings(store, guildId, changes) {
    if (guildId !== null) return store.patchGuild(guildId, changes);
    const previous = store.data.socialDirect;
    store.data.socialDirect = { ...record(previous), ...changes };
    try { store.save(); }
    catch (error) {
        if (previous === undefined) delete store.data.socialDirect;
        else store.data.socialDirect = previous;
        throw error;
    }
}

function parentsOf(graph, childId) {
    const parents = Object.hasOwn(graph, childId) ? graph[childId] : null;
    return Array.isArray(parents) ? [...new Set(parents.filter(id => isUserId(id) && id !== childId))] : [];
}

function childrenOf(graph, parentId) {
    return Object.keys(graph).filter(childId => isUserId(childId) && parentsOf(graph, childId).includes(parentId));
}

function hasAncestor(graph, userId, ancestorId) {
    const pending = [userId], visited = new Set();
    while (pending.length) {
        const id = pending.pop();
        if (id === ancestorId) return true;
        if (visited.has(id)) continue;
        visited.add(id);
        for (const parentId of parentsOf(graph, id)) pending.push(parentId);
    }
    return false;
}

function spouseOf(pairs, userId) {
    if (!Object.hasOwn(pairs, userId)) return null;
    const spouseId = pairs[userId];
    return isUserId(spouseId) && spouseId !== userId && Object.hasOwn(pairs, spouseId) && pairs[spouseId] === userId ? spouseId : null;
}

function requireMembers(userId, otherId) {
    if (!isUserId(userId) || !isUserId(otherId)) throw new UserError('Selecciona dos miembros con cuentas de Discord válidas.');
    if (userId === otherId) throw new UserError('Elige a otra persona para formar un vínculo familiar.');
}

function mentions(ids, max) {
    if (!ids.length) return '—';
    const lines = ids.slice(0, max).map(id => `<@${id}>`);
    if (ids.length > max) lines.push(`Y ${ids.length - max} más`);
    return lines.join('\n');
}

function createSocialFamily(store) {
    function validateAdoption(guildId, parentId, childId) {
        requireMembers(parentId, childId);
        const graph = record(familySettings(store, guildId).socialParents);
        const current = parentsOf(graph, childId);
        if (current.includes(parentId)) throw new UserError('Ese vínculo de adopción virtual ya existe.');
        if (current.length >= MAX_PARENTS) throw new UserError(`Esa persona ya tiene ${MAX_PARENTS} vínculos parentales virtuales.`);
        if (childrenOf(graph, parentId).length >= MAX_CHILDREN) throw new UserError(`Puedes tener hasta ${MAX_CHILDREN} hijos virtuales.`);
        if (hasAncestor(graph, parentId, childId)) throw new UserError('Esta adopción formaría un ciclo en la familia virtual.');
        return { graph, current };
    }

    function adopt(guildId, parentId, childId) {
        const { graph, current } = validateAdoption(guildId, parentId, childId);
        patchFamilySettings(store, guildId, { socialParents: { ...graph, [childId]: [...current, parentId] } });
        return { parentId, childId };
    }

    function remove(guildId, userId, otherId) {
        requireMembers(userId, otherId);
        const graph = record(familySettings(store, guildId).socialParents);
        const actorIsParent = parentsOf(graph, otherId).includes(userId);
        const parentId = actorIsParent ? userId : otherId;
        const childId = actorIsParent ? otherId : userId;
        const parents = parentsOf(graph, childId);
        if (!parents.includes(parentId)) throw new UserError('No tienes un vínculo de adopción virtual con esa persona.');
        const remaining = parents.filter(id => id !== parentId);
        const next = { ...graph };
        if (remaining.length) next[childId] = remaining;
        else delete next[childId];
        patchFamilySettings(store, guildId, { socialParents: next });
        return { parentId, childId };
    }

    function profile(guild, member) {
        const userId = member.id;
        if (!isUserId(userId)) throw new UserError('Selecciona un usuario de Discord.');
        const { socialParents, socialMarriages } = familySettings(store, guild?.id ?? null);
        const graph = record(socialParents);
        const spouseId = spouseOf(record(socialMarriages), userId);
        const user = member.user || member;
        const name = member.displayName || user.globalName || user.username || 'miembro';
        const card = new EmbedBuilder().setColor(0xa991f1).setAuthor({ name: 'Timmy Max · Social' })
            .setTitle('Familia de ' + name.slice(0, 100)).addFields(
                { name: 'Pareja virtual', value: spouseId ? `<@${spouseId}>` : '—', inline: true },
                { name: 'Padres virtuales', value: mentions(parentsOf(graph, userId), MAX_PARENTS), inline: true },
                { name: 'Hijos virtuales', value: mentions(childrenOf(graph, userId), MAX_CHILDREN), inline: true }
            ).setFooter({ text: guild ? 'Familia virtual · ' + guild.name : 'Familia virtual · Mensajes directos' });
        const avatar = member.displayAvatarURL?.({size: 256}) || user.displayAvatarURL?.({size: 256});
        if (avatar) card.setThumbnail(avatar);
        return { embeds: [card], allowedMentions: { parse: [], repliedUser: false } };
    }

    return { validateAdoption, adopt, remove, profile };
}

module.exports = { createSocialFamily, familySettings, patchFamilySettings };
