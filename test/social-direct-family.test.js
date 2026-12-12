'use strict';

const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { InteractionContextType, MessageFlags } = require('discord.js');
const { Store } = require('../src/core');
const { SocialCenter } = require('../src/social-center');

const guild = { id: '110000000000000001', name: 'Comunidad' };
const [sender, target, child, bot] = ['210000000000000001', '210000000000000002', '210000000000000003', '210000000000000004'];
const channelId = '310000000000000001';
const client = { user: { id: bot } };

function fixture(t) {
    const directory = mkdtempSync(join(tmpdir(), 'timmy-social-direct-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    const store = new Store(directory);
    const social = new SocialCenter(store);
    return { store, social, directory };
}

function button(customId, userId, options = {}) {
    const responses = [];
    const interaction = {
        customId, user: { id: userId }, channelId, guildId: null,
        context: InteractionContextType.PrivateChannel, message: { author: client.user },
        isButton: () => true,
        async deferUpdate() { responses.push('deferred'); },
        async editReply(payload) { responses.push(payload); },
        async followUp(payload) { responses.push(payload); },
        ...options
    };
    return { interaction, responses };
}

test('el botón en DM autoriza solo a la persona invitada en el chat original y persiste sus vínculos', async t => {
    const { store, social, directory } = fixture(t);
    store.patchGuild(guild.id, { socialMarriages: { [sender]: child, [child]: sender } });
    const id = social.request(null, sender, target, 'marry', channelId);
    const invitation = social.directInvitation(id, 'marry', sender, target);
    const yes = invitation.components[0].toJSON().components[0].custom_id;
    assert.equal(yes, `tm:social:dm:${id}:yes`);
    assert.deepEqual(invitation.allowedMentions, { parse: [] });
    assert.equal(social.pair(null, sender), null);
    for (const invalid of [button(yes, child), button(yes, target, { channelId: '310000000000000002' }),
        button(yes, target, { context: InteractionContextType.BotDM }), button(yes, target, { message: { author: { id: child } } })]) {
        await assert.rejects(social.handle(invalid.interaction, client));
        assert.deepEqual(invalid.responses, []);
    }
    const { interaction, responses } = button(yes, target);
    assert.equal(await social.handle(interaction, client), true);
    assert.equal(responses[0], 'deferred');
    assert.match(responses[1].embeds[0].toJSON().description, /celebraron un matrimonio virtual/);
    assert.deepEqual(responses[1].components, []);
    await assert.rejects(social.handle(interaction, client), /No hay solicitud/);
    const restored = new SocialCenter(new Store(directory));
    assert.equal(restored.pair(null, target), sender);
    assert.equal(restored.pair(guild.id, sender), child);
    assert.equal(restored.family.profile(null, { id: sender, username: 'Tim' }).embeds[0].toJSON().fields[0].value, `<@${target}>`);
    restored.divorce(null, sender);
    assert.equal(restored.pair(null, target), null);
    assert.equal(restored.pair(guild.id, sender), child);
});

test('un fallo de guardado en DM conserva la solicitud para reintentar sin publicar un resultado incorrecto', async t => {
    const { store, social, directory } = fixture(t);
    const id = social.request(null, sender, child, 'adopt', channelId);
    const yes = `tm:social:dm:${id}:yes`;
    const failed = button(yes, child);
    const save = t.mock.method(store, 'save', () => { throw Error('disco'); });
    assert.equal(await social.handle(failed.interaction, client), true);
    assert.equal(failed.responses[1].flags, MessageFlags.Ephemeral);
    assert.equal(Object.hasOwn(store.data, 'socialDirect'), false);
    save.mock.restore();
    const retry = button(yes, child);
    assert.equal(await social.handle(retry.interaction, client), true);
    assert.match(retry.responses[1].embeds[0].toJSON().description, /se unió a la familia virtual/);
    assert.deepEqual(new Store(directory).data.socialDirect.socialParents, { [child]: [sender] });
});
