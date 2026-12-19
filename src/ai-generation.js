'use strict';

const { CREATOR_ID } = require('./sensei');

const SOL_MODEL = 'gpt-6.2-sol';
const ASTRA_MODEL = 'gpt-6.3-astra';

// Only the caller's verified identity and the current Discord guild's saved
// setting may select Astra. Never use prompt text, history or a web form.
function replyModel(ai, userId, astraEnabled = false) {
    if (ai.provider !== 'openai') return ai.model;
    if (userId === CREATOR_ID || astraEnabled === true) return ASTRA_MODEL;
    return ai.chatModel || SOL_MODEL;
}

function conversationReasoning(text, model) {
    if (model === SOL_MODEL) return 'low';
    if (model === ASTRA_MODEL) return 'medium';
    const prompt = String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const comparison = /\b(?:compara(?:me|r)?|diferencias? entre|pros y contras|ventajas y desventajas|compare|contrast|differences? between|trade[ -]?offs?|pros and cons)\b/u;
    const diagnosis = /\b(?:diagnostica(?:r)?|depura(?:r)?|posibles? causas?|encuentra (?:la )?causa|diagnose|debug|troubleshoot|possible causes?|root cause)\b/u;
    const reasoning = /\b(?:razona|resuelve|demuestra|solve|derive)\b.{0,150}\b(?:paso a paso|step by step)\b|\banaliza\b.{0,150}\b(?:por que|las causas|las consecuencias)\b/u;
    return comparison.test(prompt) || diagnosis.test(prompt) || reasoning.test(prompt) ? 'low' : 'none';
}

module.exports = { SOL_MODEL, ASTRA_MODEL, replyModel, conversationReasoning };
