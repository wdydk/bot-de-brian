'use strict';

const { basePermissions, modules, permissions } = require('./install-planner');
const { icon } = require('./web-design');

const icons = {
    comunidad: 'communityplus', tickets: 'bienvenidas', moderacion: 'proteccion',
    musica: 'musica', eventos: 'sorteos', multimedia: 'ask'
};
const presets = [
    { title: 'Esencial', modules: [] },
    { title: 'Comunidad', modules: ['comunidad', 'tickets', 'eventos'] },
    { title: 'En directo', modules: ['musica', 'eventos', 'multimedia'] }
];

const escape = text => String(text).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

function planPath(path, selection) {
    const query = new URLSearchParams(selection.map(id => ['modulo', id])).toString();
    return query ? path + '?' + query : path;
}

function installPage(selection) {
    const selected = modules.filter(module => selection.includes(module.id));
    const required = new Set([...basePermissions, ...selected.flatMap(module => module.permissions)]);
    const visible = condition => condition ? '' : ' hidden';
    const presetLinks = presets.map(preset => {
        const current = preset.modules.join(',') === selection.join(',');
        return `<a href="${escape(planPath('/instalar', preset.modules))}" data-install-preset="${preset.modules.join(',')}"${current ? ' aria-current="true"' : ''}>${preset.title}</a>`;
    }).join('');
    const options = modules.map(module => `
        <label class="install-module install-${module.id}">
            ${icon(icons[module.id])}
            <input type="checkbox" name="modulo" value="${module.id}" data-permissions="${module.permissions.join(' ')}"${selection.includes(module.id) ? ' checked' : ''}>
            <strong>${escape(module.title)}</strong>
            <span class="install-module-detail">${escape(module.description)}</span>
        </label>`).join('');
    const permissionList = Object.entries(permissions).map(([key, label]) =>
        `<li data-install-permission="${key}"${basePermissions.includes(key) ? ' data-base' : ''}${visible(required.has(key))}>${escape(label)}</li>`).join('');
    const setup = modules.map(module => `
        <li data-install-step="${module.id}"${visible(selection.includes(module.id))}>
            <div>
                <h3>${escape(module.title)}</h3>
                <p>${escape(module.tip)}</p>
            </div>
            <div class="install-step-actions">
                <code>${escape(module.command)}</code>
                <a href="${escape(module.guide)}" aria-label="Guía de ${escape(module.title)}">Ver guía <span aria-hidden="true">→</span></a>
            </div>
        </li>`).join('');
    return `<div class="install-page" data-install-plan>
        <header class="install-hero">
            <a class="install-back" href="/">← Volver a Timmy Max</a>
            <h1>Instala Timmy a tu <em>medida.</em></h1>
            <p>Elige las funciones de tu comunidad y revisa los permisos antes de autorizar a Timmy en Discord.</p>
        </header>

        <div class="install-workspace">
            <form class="install-form" id="install-form" action="/instalar" method="get" data-install-form>
                <div class="install-form-head">
                    <div>
                        <h2>Elige tus funciones</h2>
                        <p>Parte de un plan o arma el tuyo.</p>
                    </div>
                    <nav class="install-presets" aria-label="Planes de instalación">${presetLinks}</nav>
                </div>
                <fieldset class="install-modules">
                    <legend class="install-sr-only">Funciones del servidor</legend>
                    ${options}
                </fieldset>
                <button class="button install-update" type="submit" data-install-update>Actualizar permisos</button>
            </form>

            <aside class="install-summary" aria-labelledby="install-summary-title">
                <div class="install-summary-head">
                    ${icon('proteccion')}
                    <div>
                        <h2 id="install-summary-title">Permisos solicitados</h2>
                        <p data-install-count role="status">${required.size} permisos · ${selected.length} funciones añadidas</p>
                    </div>
                </div>
                <ul class="install-permissions">${permissionList}</ul>
                <p class="install-scope">Acceso limitado a los permisos de esta lista.</p>
                <button class="button primary install-continue" type="submit" form="install-form" formaction="/instalar/discord">Continuar a Discord <span aria-hidden="true">→</span></button>
                <button class="install-share" type="button" data-install-share hidden>Copiar enlace del plan</button>
                <p class="install-share-status" data-install-share-status role="status" hidden></p>
            </aside>
        </div>

        <section class="install-next" aria-labelledby="install-next-title">
            <h2 id="install-next-title">Después de autorizar</h2>
            <p>Abre <code>/setup</code> en tu servidor para configurar Timmy. Revisa también los pasos de las funciones que elegiste.</p>
            <ul>${setup}</ul>
            <a href="/guia#inicio">Guía de primeros pasos <span aria-hidden="true">→</span></a>
        </section>
    </div>`;
}

module.exports = { installPage };
