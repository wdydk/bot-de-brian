'use strict';

const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const test = require('node:test');
const { MessageFlags } = require('discord.js');
const { CREATOR_ID } = require('../src/sensei');
const { createActivation } = require('../spike/voice-ai/activation');

const guildId = '100000000000000001';
const channelId = '200000000000000001';
const other = '200000000000000002';
const notice = { id: '300000000000000001', guildId, channelId };

function fixture(options = {}) {
    const client = new EventEmitter();
    const started = [];
    const replies = [];
    const errors = [];
    let allowed = true;
    let creatorChannel = channelId;
    const activation = createActivation({
        client,
        guildId,
        channelId,
        canActivate: () => allowed,
        onActivate: details => started.push(details),
        onError: code => errors.push(code),
        ...options
    });
    const customId = activation.components[0].toJSON().components[0].custom_id;

    function button(changes = {}) {
        return {
            isButton: () => true,
            customId,
            guildId,
            channelId,
            message: notice,
            user: { id: CREATOR_ID },
            guild: { voiceStates: { cache: { get: id => id === CREATOR_ID ? { channelId: creatorChannel } : undefined } } },
            async deferUpdate() {},
            async reply(payload) { replies.push(payload); },
            ...changes
        };
    }

    return { client, activation, started, replies, errors, button,
        setAllowed: value => { allowed = value; }, setCreatorChannel: value => { creatorChannel = value; } };
}

test('a new button and wake path remain disarmed until the correct public notice is bound', async () => {
    const lab = fixture();
    const otherLab = fixture();
    assert.equal(lab.client.listenerCount('interactionCreate'), 0);
    assert.notEqual(lab.button().customId, otherLab.button().customId);
    assert.equal(await lab.activation.triggerWake(), false);
    assert.throws(() => lab.activation.bind({ ...notice, channelId: other }), /ACTIVATION_NOTICE_MISMATCH/);
    lab.activation.bind(notice);
    assert.equal(lab.client.listenerCount('interactionCreate'), 1);
    assert.throws(() => lab.activation.bind(notice), /ACTIVATION_NOTICE_MISMATCH/);
    assert.deepEqual(lab.started, []);
    lab.activation.close();
    assert.equal(lab.client.listenerCount('interactionCreate'), 0);
});

test('owner button claims the window before acknowledging and starts exactly once after acknowledgement', async () => {
    const lab = fixture();
    lab.activation.bind(notice);
    const acknowledgement = Promise.withResolvers();
    const button = lab.button({ deferUpdate: () => acknowledgement.promise });
    const handling = lab.activation.handleInteraction(button);
    assert.deepEqual(lab.started, []);
    assert.equal(await lab.activation.triggerWake(), false);
    assert.equal(await lab.activation.handleInteraction(lab.button()), true);
    assert.equal(lab.replies.length, 1);
    acknowledgement.resolve();
    assert.equal(await handling, true);
    assert.equal(lab.started.length, 1);
    assert.equal(lab.started[0].source, 'button');
    assert.equal(lab.started[0].signal.aborted, false);
    assert.equal(await lab.activation.triggerWake(), false);
    lab.activation.close();
    assert.equal(lab.started[0].signal.aborted, true);
});

test('stale notice, wrong location, admin and absent creator all receive only an ephemeral refusal', async () => {
    const lab = fixture();
    lab.activation.bind(notice);
    const forbidden = [
        lab.button({ guildId: other }),
        lab.button({ channelId: other }),
        lab.button({ message: { id: other } }),
        lab.button({ user: { id: other }, member: { permissions: { has: () => true } } })
    ];
    for (const button of forbidden) assert.equal(await lab.activation.handleInteraction(button), true);
    lab.setCreatorChannel(other);
    assert.equal(await lab.activation.handleInteraction(lab.button()), true);
    assert.equal(lab.replies.length, 5);
    assert.ok(lab.replies.every(reply => reply.flags === MessageFlags.Ephemeral));
    assert.deepEqual(lab.started, []);
    assert.equal(await lab.activation.handleInteraction(lab.button({ customId: 'unrelated' })), false);
    assert.equal(lab.replies.length, 5);
    lab.activation.close();
});

test('a room change during acknowledgement prevents manual activation, even for the creator', async () => {
    const lab = fixture();
    lab.activation.bind(notice);
    const acknowledgement = Promise.withResolvers();
    const handling = lab.activation.handleInteraction(lab.button({ deferUpdate: () => acknowledgement.promise }));
    lab.setAllowed(false);
    acknowledgement.resolve();
    await handling;
    assert.deepEqual(lab.started, []);
    assert.equal(await lab.activation.triggerWake(), false);
    lab.activation.close();
});

test('failed Discord acknowledgement leaves the local wake path armed', async () => {
    const lab = fixture();
    lab.activation.bind(notice);
    await lab.activation.handleInteraction(lab.button({ async deferUpdate() { throw new Error('late'); } }));
    assert.deepEqual(lab.started, []);
    assert.equal(await lab.activation.triggerWake(), true);
    assert.equal(lab.started[0].source, 'wake');
    lab.activation.close();
});

test('expired and closed controls never start a conversation', async () => {
    const expired = fixture({ maxAgeMs: 0 });
    expired.activation.bind(notice);
    assert.equal(await expired.activation.handleInteraction(expired.button()), true);
    assert.equal(await expired.activation.triggerWake(), false);
    assert.deepEqual(expired.started, []);
    expired.activation.close();

    const lab = fixture();
    lab.activation.bind(notice);
    const acknowledgement = Promise.withResolvers();
    const handling = lab.activation.handleInteraction(lab.button({ deferUpdate: () => acknowledgement.promise }));
    lab.activation.close();
    acknowledgement.resolve();
    await handling;
    assert.deepEqual(lab.started, []);
});

test('client delivery invokes the matching action and activation failure closes with a sanitized code', async () => {
    const telemetry = new EventEmitter();
    const seen = once(telemetry, 'code');
    const lab = fixture({
        async onActivate() { throw new Error('untrusted payload'); },
        onError: code => telemetry.emit('code', code)
    });
    lab.activation.bind(notice);
    lab.client.emit('interactionCreate', lab.button());
    assert.deepEqual(await seen, ['ACTIVATION_FAILED']);
    assert.equal(lab.client.listenerCount('interactionCreate'), 0);
    assert.equal(await lab.activation.triggerWake(), false);
});
