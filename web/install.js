'use strict';

const planner = document.querySelector('[data-install-plan]');
if (planner) {
    const form = planner.querySelector('[data-install-form]');
    const choices = [...form.querySelectorAll('input[name="modulo"]')];
    const presets = [...form.querySelectorAll('[data-install-preset]')];
    const permissions = [...planner.querySelectorAll('[data-install-permission]')];
    const steps = [...planner.querySelectorAll('[data-install-step]')];
    const count = planner.querySelector('[data-install-count]');
    const share = planner.querySelector('[data-install-share]');
    const shareStatus = planner.querySelector('[data-install-share-status]');

    function selectModules(ids) {
        for (const choice of choices) choice.checked = ids.includes(choice.value);
    }

    function updatePlan(updateURL = true) {
        const selected = choices.filter(choice => choice.checked);
        const ids = selected.map(choice => choice.value);
        const required = new Set(selected.flatMap(choice => choice.dataset.permissions.split(' ')));
        let granted = 0;
        for (const permission of permissions) {
            permission.hidden = !permission.hasAttribute('data-base') && !required.has(permission.dataset.installPermission);
            if (!permission.hidden) granted++;
        }
        for (const step of steps) step.hidden = !ids.includes(step.dataset.installStep);
        for (const preset of presets) {
            if (preset.dataset.installPreset === ids.join(',')) preset.setAttribute('aria-current', 'true');
            else preset.removeAttribute('aria-current');
        }
        count.textContent = `${granted} permisos · ${ids.length} funciones añadidas`;
        const query = new URLSearchParams(ids.map(id => ['modulo', id])).toString();
        const suffix = query ? '?' + query : '';
        if (updateURL) history.replaceState(history.state, '', '/instalar' + suffix + location.hash);
        shareStatus.hidden = true;
    }

    form.addEventListener('change', () => updatePlan());
    for (const preset of presets) {
        preset.addEventListener('click', event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            selectModules(preset.dataset.installPreset.split(','));
            updatePlan();
        });
    }

    share.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(location.href);
            shareStatus.textContent = 'Enlace del plan copiado.';
        } catch {
            shareStatus.textContent = 'Copia la dirección de esta página para compartir el plan.';
        }
        shareStatus.hidden = false;
    });

    window.addEventListener('pageshow', () => {
        selectModules(new URLSearchParams(location.search).getAll('modulo'));
        updatePlan(false);
    });
    share.hidden = false;
    form.querySelector('[data-install-update]').hidden = true;
    updatePlan(false);
}
