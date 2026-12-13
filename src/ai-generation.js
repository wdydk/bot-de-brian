'use strict';

function conversationReasoning(text) {
    const prompt = String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const comparison = /\b(?:compara(?:me|r)?|diferencias? entre|pros y contras|ventajas y desventajas|compare|contrast|differences? between|trade[ -]?offs?|pros and cons)\b/u;
    const diagnosis = /\b(?:diagnostica(?:r)?|depura(?:r)?|posibles? causas?|encuentra (?:la )?causa|diagnose|debug|troubleshoot|possible causes?|root cause)\b/u;
    const reasoning = /\b(?:razona|resuelve|demuestra|solve|derive)\b.{0,150}\b(?:paso a paso|step by step)\b|\banaliza\b.{0,150}\b(?:por que|las causas|las consecuencias)\b/u;
    return comparison.test(prompt) || diagnosis.test(prompt) || reasoning.test(prompt) ? 'low' : 'none';
}

module.exports = { conversationReasoning };
