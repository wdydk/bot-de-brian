'use strict';

const { ApplicationIntegrationType, InteractionContextType, OAuth2Scopes, Routes } = require('discord.js');

const { GuildInstall, UserInstall } = ApplicationIntegrationType;
const { Guild, BotDM, PrivateChannel } = InteractionContextType;
const { ApplicationsCommands } = OAuth2Scopes;

function userInstallURL(applicationId) {
    const url = new URL('https://discord.com/oauth2/authorize');
    url.search = new URLSearchParams({
        client_id: applicationId,
        integration_type: String(UserInstall),
        scope: ApplicationsCommands
    }).toString();
    return url.href;
}

async function enableUserInstall(rest) {
    const route = Routes.currentApplication();
    const application = await rest.get(route);
    const existing = application.integration_types_config;
    const params = existing?.[UserInstall]?.oauth2_install_params;
    if (params?.scopes?.length === 1 && params.scopes[0] === ApplicationsCommands && params.permissions === '0') return;

    // Legacy applications can omit per-context settings while still supporting guild installation.
    const configs = existing && Object.keys(existing).length ? existing : {
        [GuildInstall]: application.install_params ? { oauth2_install_params: application.install_params } : {}
    };
    await rest.patch(route, { body: { integration_types_config: {
        ...configs,
        [UserInstall]: {
            ...configs[UserInstall],
            oauth2_install_params: { scopes: [ApplicationsCommands], permissions: '0' }
        }
    } } });
}

async function registerGlobalCommands(client, definitions, logger = console) {
    const supportsUserInstall = definition => definition.integration_types?.includes(UserInstall);
    if (definitions.some(supportsUserInstall)) {
        try {
            await enableUserInstall(client.rest);
        } catch (error) {
            const code = String(error?.code ?? error?.name ?? 'Error');
            logger.warn('[SLASH] Instalación personal pendiente. Se registrarán los comandos de servidor y de DM con Timmy.',
                /^[a-z0-9_]{1,48}$/iu.test(code) ? code : 'Error');
            definitions = definitions.map(definition => supportsUserInstall(definition) ? {
                ...definition,
                integration_types: definition.integration_types.filter(type => type !== UserInstall),
                contexts: (definition.contexts || [Guild, BotDM]).filter(context => context !== PrivateChannel)
            } : definition);
        }
    }
    return client.application.commands.set(definitions);
}

module.exports = { registerGlobalCommands, userInstallURL };
