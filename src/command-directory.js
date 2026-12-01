'use strict';
const {rank} = require('./command-help');

function commandDirectory(entries, params, escape) {
    const exact=entries.find(e=>e.name===params.get('cmd'));
    const query = (exact? '>'+exact.name : params.get('q') || '').trim().slice(0,160);
    const categories = [...new Set(entries.map(d => d.category))].sort((a,b) => a.localeCompare(b,'es'));
    const category = !exact&&categories.includes(params.get('categoria')) ? params.get('categoria') : '';
    const {items, best, advice} = exact?{items:[exact],best:exact,advice:null}:rank(entries, query, category);
    const visible = new Set(items);
    const ordered = [...items, ...entries.filter(d => !visible.has(d))];
    function card(d) {
        const heading = 'cmd-'+d.name.replace(/ /g,'-');
        const routes = d.slash.map(route => {
            const options = route.options.map(o => (o.required ? o.name : '['+o.name+']')).join(' · ');
            return '<p>En el menú de Discord</p><code>/'+escape(route.name)+'</code>'+(options ? '<p>Opciones: '+escape(options)+'</p>' : '');
        }).join('');
        return '<article class="command tm-dir-card" id="'+escape(heading)+'" data-entry="'+escape(JSON.stringify(d))+'"'+(visible.has(d) ? '' : ' hidden')+'>'+
            '<div class="command-name"><span class="category">'+escape(d.category)+'</span><h3>'+escape('>'+d.name)+'</h3></div>'+
            '<div class="command-body"><p>'+escape(d.description)+'</p></div>'+
            '<button type="button" class="copy command-copy" data-copy="'+escape(d.usage)+'" aria-label="Copiar uso de '+escape(d.name)+'">Copiar</button>'+
            '<a class="quiet tm-share-command" href="/commands?cmd='+encodeURIComponent(d.name)+'#'+escape(heading)+'" data-share-command>Compartir este comando</a>'+
            '<details class="command-details"><summary>Uso y alias</summary><div class="tm-dir-syntax"><code>'+escape(d.usage)+'</code>'+
            (d.example ? '<p>Ejemplo</p><code>'+escape(d.example)+'</code>' : '')+
            (d.aliases.length ? '<p>Alias de prefijo: '+escape(d.aliases.map(a=>'>'+a).join(', '))+'</p>' : '')+
            routes+'</div></details></article>';
    }
    const questions = ['¿Cómo pongo música?', '¿Cómo abro un ticket?', '¿Cómo veo el top de TSB?'];
    return '<section class="tm-directory" aria-labelledby="directory-title">'+
        '<header class="tm-dir-head"><h1 id="directory-title">Directorio de comandos</h1>'+
        '<p>Escribe lo que quieres hacer o busca por nombre y alias. Copia el comando para usarlo en Discord.</p></header>'+
        '<form class="tm-dir-form" action="/commands" method="get" role="search" aria-label="Buscar en el directorio">'+
        '<label>Comando o pregunta<input type="search" name="q" maxlength="160" autocomplete="off" placeholder="¿Qué quieres hacer en Discord?" value="'+escape(query)+'"></label>'+
        '<label>Categoría<select name="categoria"><option value="">Todas las categorías</option>'+
        categories.map(c=>'<option value="'+escape(c)+'"'+(c===category ? ' selected' : '')+'>'+escape(c)+'</option>').join('')+
        '</select></label><button class="button primary" type="submit">Buscar</button></form>'+
        '<div class="tm-dir-examples">'+questions.map(q=>'<a href="/commands?q='+encodeURIComponent(q)+'">'+escape(q)+'</a>').join('')+'</div>'+
        '<section class="tm-dir-answer" aria-label="Respuesta de la guía"'+(best || advice ? '' : ' hidden')+'><h2>Cómo se usa</h2><p>'+escape(advice || best?.description || '')+'</p><code'+(best ? '' : ' hidden')+'>'+escape(best?.usage || '')+'</code><button type="button" class="copy command-copy" data-copy="'+escape(best?.usage || '')+'"'+(best ? '' : ' hidden')+'>Copiar respuesta</button></section>'+
        '<div class="tm-dir-summary"><h2>Comandos</h2><span role="status" aria-live="polite" data-directory-count>'+items.length+(items.length===1 ? ' resultado' : ' resultados')+'</span></div>'+
        '<div class="tm-dir-results">'+ordered.map(card).join('')+'</div>'+
        '<div class="tm-dir-empty"'+(items.length ? ' hidden' : '')+'><p>No encontré un comando con esa búsqueda. Prueba otra palabra o cambia la categoría.</p><a href="/commands">Ver todos los comandos</a></div>'+
        '<nav class="tm-dir-links" aria-label="Más ayuda"><a href="/servers">Comandos de administración</a><a href="/guia">Guía de configuración</a><a href="/support">Soporte oficial</a></nav>'+
        '</section><script defer src="/command-search.js"></script>';
}
module.exports = {commandDirectory};
