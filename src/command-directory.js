'use strict';
const {rank} = require('./command-help');

const shortcuts = [
    ['play', 'Reproducir música'],
    ['ticket', 'Abrir un ticket'],
    ['level', 'Consultar mi nivel'],
    ['translate', 'Traducir un mensaje'],
    ['tsb top', 'Ver la clasificación de TSB']
];

function commandPath(name) {
    return '/commands?cmd=' + encodeURIComponent(name) + '#cmd-' + encodeURIComponent(name.replaceAll(' ', '-'));
}

function commandDirectory(entries, params, escape) {
    const exact=entries.find(e=>e.name===params.get('cmd'));
    const query = (exact? '>'+exact.name : params.get('q') || '').trim().slice(0,160);
    const categories = [...new Set(entries.map(d => d.category))].sort((a,b) => a.localeCompare(b,'es'));
    const category = !exact&&categories.includes(params.get('categoria')) ? params.get('categoria') : '';
    const {items, best, advice} = exact?{items:[exact],best:exact,advice:null}:rank(entries, query, category);
    const visible = new Set(items);
    const ordered = [...items, ...entries.filter(d => !visible.has(d))];
    function card(d) {
        const heading = 'cmd-'+d.name.replaceAll(' ','-');
        const routes = d.slash.map(route => {
            const required = route.options.filter(o => o.required).map(o => o.name).join(', ');
            const optional = route.options.filter(o => !o.required).map(o => o.name).join(', ');
            return '<div><code>/'+escape(route.name)+'</code>'+
                (required ? '<p>Completa '+escape(required)+'.</p>' : '')+
                (optional ? '<p>Puedes añadir '+escape(optional)+'.</p>' : '')+'</div>';
        }).join('');
        const steps = d.steps || [];
        const instructions = steps.length > 1 ? '<ol class="tm-dir-steps">'+steps.map(step=>'<li>'+escape(step)+'</li>').join('')+'</ol>'
            : steps.length ? '<p>'+escape(steps[0])+'</p>' : '';
        return '<article class="command tm-dir-card" id="'+escape(heading)+'" data-entry="'+escape(JSON.stringify(d))+'"'+(visible.has(d) ? '' : ' hidden')+'>'+
            '<div class="command-name"><span class="category">'+escape(d.category)+'</span><h3>'+escape('>'+d.name)+'</h3></div>'+
            '<div class="command-body"><p>'+escape(d.description)+'</p></div>'+
            '<button type="button" class="copy command-copy" data-copy="'+escape(d.usage)+'" aria-label="Copiar sintaxis de '+escape(d.name)+'">Copiar sintaxis</button>'+
            '<details class="command-details"'+(best === d ? ' open' : '')+'><summary>Cómo usar '+escape(d.name)+'</summary><div class="tm-dir-syntax">'+
            instructions+
            (routes ? '<p><strong>En el menú de Discord</strong></p>'+routes : '')+
            '<p><strong>En un mensaje del chat</strong></p><code>'+escape(d.usage)+'</code>'+
            (d.example ? '<div class="tm-dir-example"><p>Ejemplo <code>'+escape(d.example)+'</code></p><button type="button" class="copy" data-copy="'+escape(d.example)+'">Copiar ejemplo</button></div>' : '')+
            (d.aliases.length ? '<p>También puedes escribir '+escape(d.aliases.map(a=>'>'+a).join(', '))+'.</p>' : '')+
            '<a class="quiet tm-share-command" href="'+escape(commandPath(d.name))+'" data-share-command>Compartir este comando</a>'+
            '</div></details></article>';
    }
    const links = shortcuts.filter(([name])=>entries.some(entry=>entry.name===name))
        .map(([name,label])=>'<a href="'+escape(commandPath(name))+'">'+escape(label)+'</a>');
    return '<section class="tm-directory" aria-labelledby="directory-title">'+
        '<header class="tm-dir-head"><h1 id="directory-title">Directorio de comandos</h1>'+
        '<p>Busca lo que quieres hacer en Discord. Para consultar los comandos disponibles para ti en tu servidor, abre <code>/help</code> allí.</p></header>'+
        '<form class="tm-dir-form" action="/commands" method="get" role="search" aria-label="Buscar en el directorio">'+
        '<label>Comando o pregunta<input type="search" name="q" maxlength="160" autocomplete="off" placeholder="¿Cómo pongo música?" value="'+escape(query)+'"></label>'+
        '<label>Categoría<select name="categoria"><option value="">Todas las categorías</option>'+
        categories.map(c=>'<option value="'+escape(c)+'"'+(c===category ? ' selected' : '')+'>'+escape(c)+'</option>').join('')+
        '</select></label><button class="button primary" type="submit">Buscar</button></form>'+
        (links.length ? '<nav class="tm-dir-examples" aria-label="Tareas frecuentes">'+links.join('')+'</nav>' : '')+
        '<details class="tm-dir-reading"><summary>Cómo leer los comandos</summary><ul><li>Si empieza con <code>/</code>, búscalo en el menú de Discord y rellena sus opciones.</li><li>Si empieza con <code>&gt;</code>, escríbelo en el chat. Usa el prefijo configurado si tu servidor usa otro.</li><li>Sustituye <code>&lt;dato&gt;</code> por un valor real y omite <code>[dato]</code> si es opcional. El símbolo <code>|</code> separa alternativas.</li></ul></details>'+
        '<section class="tm-dir-answer" aria-label="Respuesta de la guía"'+(best || advice ? '' : ' hidden')+'><h2>Cómo se usa</h2><p>'+escape(advice || best?.description || '')+'</p><code'+(best ? '' : ' hidden')+'>'+escape(best?.usage || '')+'</code>'+
        '<div class="tm-dir-answer-actions"><button type="button" class="copy command-copy" data-copy="'+escape(best?.usage || '')+'"'+(best ? '' : ' hidden')+'>Copiar sintaxis</button>'+
        '<a class="quiet" data-answer-details href="'+(best ? escape(commandPath(best.name)) : '/commands')+'"'+(best ? '' : ' hidden')+'>Ver pasos del comando</a></div></section>'+
        '<div class="tm-dir-summary"><h2>Comandos</h2><span role="status" aria-live="polite" data-directory-count>'+items.length+(items.length===1 ? ' resultado' : ' resultados')+'</span></div>'+
        '<div class="tm-dir-results">'+ordered.map(card).join('')+'</div>'+
        '<div class="tm-dir-empty"'+(items.length ? ' hidden' : '')+'><p>No encontré un comando con esa búsqueda. Prueba otra palabra o cambia la categoría.</p><a href="/commands">Ver todos los comandos</a></div>'+
        '<nav class="tm-dir-links" aria-label="Más ayuda"><a href="/guia">Guía rápida de Timmy</a><a href="/servers">Abrir el panel de mi servidor</a><a href="/support">Soporte oficial</a></nav>'+
        '</section><script defer src="/command-search.js"></script>';
}
module.exports = {commandDirectory};
