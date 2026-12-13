'use strict';

// Shared by the server-rendered directory, live filtering and Discord help.
const TimmyCommandSearch = (() => {
    const fold = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const words = value => fold(value).match(/[a-z0-9]+/g) || [];
    const stop = new Set(words('a al alguien bot como cual cuales comando comandos cmd de del donde el en es esta este funciona hago hay la las lo los me mi mis para por puedo que quiero se sirve su timmy max un una uso usar usa utilizo ver y yo era eran seria serian recuerdo recuerdas recordar recuerdame dime decir decirme puedes podrias necesito nombre llama llamaba utilizar oye hola hey favor porfa please how do does can i the to a command my with what'));
    function question(text) {
        const q = fold(text).trim().replace(/^[¿¡\s]+/, '');
        const addressed = q.replace(/^(?:(?:oye|hola|hey)[, ]+)?(?:timmy(?: max)?[,\s¿!]+)?/, '');
        const request = addressed.replace(/^(?:(?:por favor|porfa)[,\s]+)?(?:(?:me )?(?:puedes|podrias) (?:decir|recordar)(?:me)? |dime |recuerdame )?/, '');
        return /^(?:como\b|que (?:comando|cmd|hace)\b|cual(?:es)? (?:(?:es|son|era|eran|seria|serian) )?(?:el |los )?(?:comando|cmd)\b|para que\b|(?:ayuda|ejemplo|sintaxis) (?:con|de|para)\b|(?:el |los )?(?:comandos?|cmd) (?:para|de)\b|how (?:do|can|to)\b|what command\b)/.test(request);
    }
    function referenceParts(query, prefix) {
        const marks = [...new Set([fold(prefix), '>', '/', ','].filter(Boolean))].sort((a,b) => b.length-a.length);
        const parts = query.split(/[\s\x60¿¡("'«]+/u);
        const marker = part => marks.find(mark => part.startsWith(mark) && /^[a-z0-9]/.test(part.slice(mark.length)));
        return {parts, marker};
    }
    function references(text, prefix) {
        const {parts, marker} = referenceParts(fold(text), prefix);
        const refs = [];
        for (const part of parts) {
            if (marker(part)) refs.push([]);
            if (refs.length) refs.at(-1).push(part);
        }
        return refs.map(ref => ref.join(' '));
    }
    function rank(entries, raw, category = '', prefix = '>') {
        const scope = category ? entries.filter(e => e.category === category) : entries;
        const q = fold(raw).trim();
        if (!q) return {items:scope, best:null, explicit:false};
        const {parts, marker: markerFor} = referenceParts(q, prefix);
        const refIndex = parts.findIndex(markerFor);
        function matches(entry, phrase, slashOnly) {
            const paths = slashOnly ? entry.slash.map(s => s.name) : [entry.name, ...entry.aliases];
            return paths.some(path => phrase === path || phrase.startsWith(path+' '));
        }
        if (refIndex >= 0) {
            const part = parts[refIndex], marker = markerFor(part);
            const root = part.slice(marker.length).match(/^[a-z0-9][a-z0-9_-]*/)[0];
            const sub = parts[refIndex+1]?.match(/^[a-z0-9][a-z0-9_-]*/)?.[0];
            const third = marker==='/' ? parts[refIndex+2]?.match(/^[a-z0-9][a-z0-9_-]*/)?.[0] : undefined;
            const phrase = [root,sub,third].filter(Boolean).join(' ');
            if (phrase === 'tsb' && marker !== '/') {
                const help = scope.find(e => e.name === 'tsb help');
                if (help) return {items:[help], best:help, explicit:true};
            }
            if(marker==='/'&&root==='tsb'&&scope.some(e=>e.slash.some(s=>s.name==='tsb'))){
                const selected=parts[refIndex+1]?.match(/^accion:(torneo|score)$/)?.[1];
                const action=selected||(!sub?'torneo':sub);
                const target=scope.find(e=>e.name==='tsb '+action);
                if(target)return {items:[target],best:target,explicit:true};
                if(sub==='accion'||['score','torneo'].includes(sub))return {items:[],best:null,explicit:true};
            }
            let found = scope.filter(e => matches(e, phrase, marker === '/'));
            if (!found.length && marker === '/') {
                const path = [root];
                for (const part of [sub, third]) {
                    if (!part || stop.has(part)) break;
                    path.push(part);
                }
                const parent = path.join(' ')+' ';
                found = scope.filter(e => e.slash.some(route => route.name.startsWith(parent)));
                // A known prefix spelling typed after "/" can still lead to the correct documented form.
                if (!found.length) found = scope.filter(e => matches(e, phrase, false));
            }
            return {items:found, best:found.length === 1 ? found[0] : null, explicit:true};
        }
        const tokens = [...new Set(words(q).filter(word => !stop.has(word)))];
        if (!tokens.length) return {items:[], best:null, explicit:false};
        const phrase = tokens.join(' ');
        const asksForSwap = tokens.some(w => ['intercambiar','cambiar','cambio','intercambio','mover'].includes(w))
            && tokens.some(w => ['top','puesto','puestos','posicion','posiciones'].includes(w));
        if (asksForSwap) {
            const swap = scope.find(e => e.name === 'tsb swap');
            if (swap) return {items:[swap], best:swap, explicit:false};
            const top = scope.find(e => e.name === 'tsb top');
            if (top) return {items:[top], best:null, explicit:false,
                advice:'Para cambiar los puestos del top, presenta el marcador en el ticket competitivo. Un árbitro ajeno al combate revisa la prueba y confirma el cambio.'};
            return {items:[], best:null, explicit:false};
        }
        const scored = [];
        for (const entry of scope) {
            const names = [entry.name, ...entry.aliases, ...entry.slash.map(s => s.name)];
            if (names.includes(q) || names.includes(phrase)) {
                scored.push({entry, score:1000});
                continue;
            }
            const named = new Set(words(names.join(' ')));
            const hints = new Set(words(entry.hints));
            const body = new Set(words([entry.description, entry.category, entry.usage].join(' ')));
            let score = 0, hits = 0;
            for (const word of tokens) {
                let weight = named.has(word) ? 12 : hints.has(word) ? 8 : body.has(word) ? 4 : 0;
                // Allow typing the beginning of a word. Never autocomplete an executable reference.
                if (!weight && tokens.length === 1 && word.length >= 3 && [...named,...hints,...body].some(w => w.startsWith(word))) weight = 1;
                if (weight) { score += weight; hits++; }
            }
            if (!hits || hits < Math.ceil(tokens.length * .65)) continue;
            scored.push({entry, score:score * hits / tokens.length});
        }
        scored.sort((a,b) => b.score-a.score);
        const [first,second] = scored;
        const best = first && first.score >= 4 && (!second || first.score >= second.score + 3) ? first.entry : null;
        return {items:scored.map(item => item.entry), best, explicit:false};
    }
    return {rank, question, references};
})();
if (typeof module === 'object' && module.exports) module.exports = TimmyCommandSearch;

if (typeof document !== 'undefined') {
    const directory = document.querySelector('.tm-directory');
    if (directory) {
        const form = directory.querySelector('form');
        const field = form.elements.q, category = form.elements.categoria;
        const list = directory.querySelector('.tm-dir-results');
        const cards = new Map([...list.children].map(card => [JSON.parse(card.dataset.entry),card]));
        const entries = [...cards.keys()].sort((a,b) => a.name.localeCompare(b.name,'es'));
        const answer = directory.querySelector('.tm-dir-answer');
        const answerDetails = answer.querySelector('[data-answer-details]');
        const count = directory.querySelector('[data-directory-count]');
        const empty = directory.querySelector('.tm-dir-empty');
        function filter(updateUrl) {
            const q = field.value.trim();
            const result = TimmyCommandSearch.rank(entries, q, category.value);
            const visible = new Set(result.items);
            for (const [entry,card] of cards) card.hidden = !visible.has(entry);
            for (const entry of result.items) list.append(cards.get(entry));
            count.textContent = result.items.length+(result.items.length === 1 ? ' resultado' : ' resultados');
            empty.hidden = result.items.length > 0;
            answer.hidden = !result.best && !result.advice;
            answer.querySelector('p').textContent = result.advice || result.best?.description || '';
            answer.querySelector('code').textContent = result.best?.usage || '';
            answer.querySelector('code').hidden = !result.best;
            const copy = answer.querySelector('[data-copy]');
            copy.hidden = !result.best;
            copy.dataset.copy = result.best?.usage || '';
            answerDetails.hidden = !result.best;
            if (result.best) {
                const card = cards.get(result.best);
                answerDetails.href = '/commands?cmd=' + encodeURIComponent(result.best.name) + '#' + encodeURIComponent(card.id);
                card.querySelector('details').open = true;
            }
            if (updateUrl) {
                const url = new URL(location.href);
                url.searchParams.delete('cmd');url.hash='';
                for (const [key,value] of [['q',q],['categoria',category.value]]) {
                    if (value) url.searchParams.set(key,value);
                    else url.searchParams.delete(key);
                }
                history.replaceState(null,'',url);
            }
        }
        field.addEventListener('input',() => filter(true));
        category.addEventListener('change',() => filter(true));
        form.addEventListener('submit',event => {event.preventDefault(); filter(true);});
    }
}
