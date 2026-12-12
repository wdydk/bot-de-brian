'use strict';
const { randomBytes } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags, AttachmentBuilder, ChannelType } = require('discord.js');
const { UserError, ExpiringCache, Serial } = require('./core');
const { isAdmin } = require('./access');
const { P } = require('./permissions');
const { parseTemplate, validateTemplate, renderTemplate, serializeTemplate } = require('./templates');

const PANELS = {
    fields: { label: 'campo', plural: 'Campos', max: 25 },
    links: { label: 'enlace', plural: 'Enlaces', max: 5 }
};

function panelEntries(draft) {
    return draft.panel === 'links' ? draft.model.buttons : (draft.model.embeds[draft.index]?.fields || []);
}

class Studio {
    constructor() { this.drafts = new ExpiringCache(15 * 60000, 100); this.serial = new Serial(); }
    controls(id, draft) {
        const button = (action, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`tm:studio:${id}:${action}`).setLabel(label).setStyle(style);
        if (draft.panel) {
            const panel = PANELS[draft.panel];
            const entries = panelEntries(draft);
            const selected = Boolean(entries[draft.entry]);
            const selection = `${draft.panel}:${draft.index}:${draft.revision}`;
            const target = `${selection}:${draft.entry}`;
            const rows = [new ActionRowBuilder().addComponents(
                button('back', 'Volver'),
                button(`add-entry:${selection}`, `Añadir ${panel.label}`, ButtonStyle.Primary).setDisabled(entries.length >= panel.max),
                button(`edit-entry:${target}`, `Editar ${panel.label}`).setDisabled(!selected),
                button(`remove-entry:${target}`, `Quitar ${panel.label}`, ButtonStyle.Danger).setDisabled(!selected)
            )];
            if (entries.length) rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId(`tm:studio:${id}:select-entry:${selection}`)
                .setPlaceholder(`${panel.plural}${draft.panel === 'fields' ? ` · Embed ${draft.index + 1}` : ''} · ${entries.length}/${panel.max}`)
                .addOptions(entries.map((entry, index) => ({
                    label: (entry.name || entry.label).slice(0, 100), value: String(index), default: index === draft.entry
                })))));
            return rows;
        }
        const rows = [new ActionRowBuilder().addComponents(button('basic','Texto y color'), button('author','Autor'), button('footer','Pie'), button('images','Imágenes'), button('code','Código')),
            new ActionRowBuilder().addComponents(button('fields','Campos'), button('links','Enlaces'), button('export','Exportar código')),
            new ActionRowBuilder().addComponents(button('commit',draft.save ? 'Guardar diseño' : 'Publicar',ButtonStyle.Success), button('cancel','Cancelar',ButtonStyle.Danger))];
        if (!draft.save) rows[2].addComponents(button('ping',`@everyone: ${draft.everyone ? 'sí' : 'no'}`));
        if (draft.model.embeds.length > 1) rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(`tm:studio:${id}:select`).setPlaceholder('Embed que quieres editar')
            .addOptions(draft.model.embeds.map((e, i) => ({
                label: `Embed ${i + 1}${e.title ? ` · ${e.title}` : ''}`.slice(0, 100), value: String(i), default: i === draft.index
            })))));
        return rows;
    }
    rendered(draft, member) {
        const payload = renderTemplate(draft.model, member, { values: draft.values, everyone: draft.everyone });
        if (draft.everyone && !payload.content.includes('@everyone')) payload.content = ['@everyone', payload.content].filter(Boolean).join('\n');
        if (payload.content.length > 2000) throw new UserError('Reduce el mensaje para añadir @everyone.');
        return payload;
    }
    preview(id, draft, member) {
        const p = this.rendered(draft, member);
        const notice=draft.singlePreview?'**Vista previa · sin publicar** para <#'+draft.channelId+'>. '+(draft.save?'Guarda el diseño para aplicarlo.':'Edita o pulsa Publicar.')+(draft.previewNote||''):'';
        const content=[notice,p.content].filter(Boolean).join('\n\n');
        return { ...p, content: content.length<=2000?content||null:(p.content||null), components: [...p.components, ...this.controls(id,draft)], allowedMentions: { parse: [], repliedUser: false } };
    }
    async create(ctx, source, { channelId = ctx.channel.id, save, values, previewNote = '' } = {}) {
        if (!isAdmin(ctx.member, ctx.guild)) throw new UserError('Solo el dueño o un administrador puede crear diseños.');
        const model = validateTemplate(source, ctx.member, { values });
        const id = randomBytes(10).toString('hex');
        const draft = { guildId: ctx.guild.id, userId: ctx.user.id, channelId, model, index: 0, revision: 0, everyone: false, save, values, singlePreview:Boolean(ctx.working), previewNote };
        this.drafts.set(id, draft);
        if(!ctx.working)await ctx.reply(`Borrador para <#${channelId}>. ${save ? 'Pulsa Guardar diseño para aplicarlo a la configuración.' : 'Pulsa Publicar para enviarlo al canal.'} Puedes editarlo durante 15 minutos. La vista previa no envía menciones.`);
        await ctx.reply(this.preview(id,draft,ctx.member));
        return id;
    }
    async authorise(interaction, id) {
        const draft = this.drafts.get(id);
        if (!draft || draft.done) throw new UserError('Este borrador expiró o ya fue utilizado. Crea otro con >embed.');
        if (draft.guildId !== interaction.guildId || draft.userId !== interaction.user.id) throw new UserError('Este editor pertenece a otra persona o servidor.');
        const member = await interaction.guild.members.fetch({ user: interaction.user.id, force: true });
        if (!isAdmin(member, interaction.guild)) throw new UserError('Ya no tienes permiso de administrador.');
        return { draft, member };
    }
    async destination(interaction, draft, member) {
        const ch = await interaction.guild.channels.fetch(draft.channelId).catch(()=>null);
        const me = await interaction.guild.members.fetchMe();
        if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(ch?.type) || !ch.permissionsFor(member)?.has([P.ViewChannel,P.SendMessages]) || !ch.permissionsFor(me)?.has([P.ViewChannel,P.SendMessages,P.EmbedLinks])) throw new UserError('Revisa Ver canal, Enviar mensajes e Insertar enlaces en el canal de destino.');
        if (draft.everyone && (!ch.permissionsFor(member).has(P.MentionEveryone) || !ch.permissionsFor(me).has(P.MentionEveryone))) throw new UserError('Para mencionar @everyone, tú y el bot necesitan Mencionar a todos en ese canal.');
        return ch;
    }
    modal(id, action, draft) {
        const e = draft.model.embeds[draft.index] || {};
        const entry = panelEntries(draft)[draft.entry];
        const fields = {
            basic: [['content','Mensaje fuera del embed',draft.model.content,2000],['title','Título',e.title,256],['description','Descripción',e.description,4000],['color','Color hexadecimal (ej. #b8a5ff)',e.color,7]],
            author: [['text','Nombre del autor',e.author?.text,256],['icon','URL del icono o {user.avatar}',e.author?.icon,1000],['url','Enlace del autor',e.author?.url,1000]],
            footer: [['text','Texto del pie',e.footer?.text,2048],['icon','URL del icono',e.footer?.icon,1000]],
            images: [['thumbnail','Miniatura: URL o {user.avatar}',e.thumbnail,1000],['image','Imagen grande: URL o GIF',e.image,1000]],
            code: [['code','Plantilla completa (hasta 4000 caracteres)',serializeTemplate(draft.model),4000]],
            fields: [['name','Nombre del campo',entry?.name,256],['value','Valor del campo',entry?.value,1024],['inline','En línea (sí o no)',entry?.inline ? 'sí' : 'no',2]],
            links: [['label','Texto del botón',entry?.label,80],['url','URL de destino',entry?.url,512],['emoji','Emoji opcional',entry?.emoji,80]]
        }[action];
        if (!fields) throw new UserError('Acción de editor desconocida.');
        if (fields.some(([, ,value,max]) => (value?.length || 0) > max)) throw new UserError('Ese texto es demasiado largo para el formulario. Exporta el código y edítalo con el comando completo.');
        const panel = PANELS[action];
        const labels = { basic: 'Texto y color', author: 'Autor', footer: 'Pie', images: 'Imágenes', code: 'Código' };
        const title = panel ? `${entry ? 'Editar' : 'Añadir'} ${panel.label}` : `${labels[action]} · Embed ${draft.index + 1}`;
        const required = action === 'fields' ? ['name', 'value'] : action === 'links' ? ['label', 'url'] : [];
        return new ModalBuilder().setCustomId(`tm:studio:${id}:edit-${action}:${draft.index}:${draft.revision}:${draft.entry ?? ''}`).setTitle(title)
            .addComponents(fields.map(([key,label,value,max])=>new ActionRowBuilder().addComponents(new TextInputBuilder()
                .setCustomId(key).setLabel(label).setStyle(['description','content','code','text','value'].includes(key) ? TextInputStyle.Paragraph : TextInputStyle.Short)
                .setRequired(required.includes(key)).setMaxLength(max).setValue(value || ''))));
    }
    updateModel(draft, model, member) {
        validateTemplate(model, member, { values: draft.values });
        if (draft.everyone) this.rendered({ ...draft, model }, member);
        draft.model = model;
        draft.revision++;
    }
    async handle(i) {
        if (!i.customId?.startsWith('tm:studio:')) return false;
        const [, ,id,action,...state] = i.customId.split(':');
        if (!i.guild) throw new UserError('El editor se usa dentro del servidor.');
        return this.serial.run(id, async () => {
            const { draft, member } = await this.authorise(i,id);
            if (i.isModalSubmit()) {
                const [embedIndex, revision, entryIndex] = state;
                const index = Number(embedIndex);
                if (!Number.isInteger(index) || index < 0 || index > Math.max(0,draft.model.embeds.length - 1)) throw new UserError('El embed ya no existe. Abre de nuevo el editor.');
                if (revision !== undefined && Number(revision) !== draft.revision) throw new UserError('El borrador cambió. Vuelve a abrir el formulario.');
                const next = structuredClone(draft.model);
                const value = key => i.fields.getTextInputValue(key).trim();
                const group = action.replace('edit-','');
                if (group === 'code') {
                    this.updateModel(draft, parseTemplate(value('code')), member);
                    draft.index = 0;
                    draft.panel = null;
                } else if (Object.hasOwn(PANELS, group)) {
                    const entries = group === 'links' ? next.buttons : ((next.embeds[index] ||= {}).fields ||= []);
                    const position = entryIndex ? Number(entryIndex) : entries.length;
                    if (!Number.isInteger(position) || position < 0 || (entryIndex && !entries[position])) throw new UserError('La opción ya no existe. Vuelve a abrir el formulario.');
                    if (position >= PANELS[group].max) throw new UserError(`Máximo ${PANELS[group].max} ${PANELS[group].plural.toLowerCase()}.`);
                    if (group === 'fields') {
                        const name = value('name');
                        const fieldValue = value('value');
                        const inline = value('inline').toLowerCase();
                        if (!name || !fieldValue) throw new UserError('Completa el nombre y el valor del campo.');
                        if (!['', 'sí', 'si', 'no'].includes(inline)) throw new UserError('Escribe sí o no en la opción En línea.');
                        entries[position] = { name, value: fieldValue, inline: inline === 'sí' || inline === 'si' };
                    } else {
                        const emoji = value('emoji');
                        entries[position] = { label: value('label'), url: value('url'), ...(emoji ? { emoji } : {}) };
                    }
                    this.updateModel(draft, next, member);
                    draft.index = index;
                    draft.panel = group;
                    draft.entry = position;
                } else {
                    if (group === 'basic') {
                        next.content = value('content');
                        const fields = { title: value('title'), description: value('description'), color: value('color') };
                        if (next.embeds[index] || Object.values(fields).some(Boolean)) next.embeds[index] = { ...next.embeds[index], ...fields };
                    } else if (group === 'author' || group === 'footer') {
                        (next.embeds[index] ||= {})[group] = { text:value('text'), icon:value('icon'), ...(group === 'author' ? { url:value('url') } : {}) };
                    } else if (group === 'images') {
                        const embed = next.embeds[index] ||= {};
                        for (const key of ['thumbnail','image']) embed[key] = value(key);
                    } else throw new UserError('Acción inválida.');
                    this.updateModel(draft, next, member);
                }
                await i.deferUpdate();
                await i.editReply(this.preview(id,draft,member)); return true;
            }
            if (i.isStringSelectMenu() && action === 'select') {
                const n = Number(i.values[0]);
                if (!Number.isInteger(n) || !draft.model.embeds[n]) throw new UserError('Embed inválido.');
                draft.index=n; await i.update(this.preview(id,draft,member)); return true;
            }
            if (i.isStringSelectMenu() && action === 'select-entry') {
                const [panel, indexAtRender, revision] = state;
                if (panel !== draft.panel || Number(indexAtRender) !== draft.index || Number(revision) !== draft.revision) throw new UserError('La lista cambió. Usa el menú actualizado.');
                const index = Number(i.values[0]);
                if (!draft.panel || !Number.isInteger(index) || !panelEntries(draft)[index]) throw new UserError('Selecciona una opción válida.');
                draft.entry = index;
                await i.update(this.preview(id,draft,member)); return true;
            }
            if (!i.isButton()) return true;
            if (['basic','author','footer','images','code'].includes(action)) { await i.showModal(this.modal(id,action,draft)); return true; }
            if (action === 'fields' || action === 'links' || action === 'back') {
                draft.panel = action === 'back' ? null : action;
                draft.entry = 0;
                await i.update(this.preview(id,draft,member)); return true;
            }
            if (['add-entry','edit-entry','remove-entry'].includes(action)) {
                if (!draft.panel) throw new UserError('Abre Campos o Enlaces.');
                const [panel, indexAtRender, revision, entry] = state;
                if (panel !== draft.panel || Number(indexAtRender) !== draft.index || Number(revision) !== draft.revision || (entry !== undefined && Number(entry) !== draft.entry)) throw new UserError('La lista cambió. Usa los controles actualizados.');
                const entries = panelEntries(draft);
                if (action === 'add-entry') {
                    if (entries.length >= PANELS[draft.panel].max) throw new UserError(`Máximo ${PANELS[draft.panel].max} ${PANELS[draft.panel].plural.toLowerCase()}.`);
                    await i.showModal(this.modal(id, draft.panel, { ...draft, entry: undefined })); return true;
                }
                if (!entries[draft.entry]) throw new UserError('No hay una opción seleccionada.');
                if (action === 'edit-entry') { await i.showModal(this.modal(id, draft.panel, draft)); return true; }
                const next = structuredClone(draft.model);
                panelEntries({ ...draft, model: next }).splice(draft.entry, 1);
                this.updateModel(draft, next, member);
                draft.entry = Math.max(0, Math.min(draft.entry, entries.length - 2));
                await i.update(this.preview(id,draft,member)); return true;
            }
            if (action === 'export') {
                await i.reply({ flags: MessageFlags.Ephemeral, files:[new AttachmentBuilder(Buffer.from(serializeTemplate(draft.model)), {name:'embed.txt'})] }); return true;
            }
            if (action === 'ping') {
                if (draft.save) throw new UserError('Esta plantilla no admite menciones masivas.');
                const next = { ...draft, everyone: !draft.everyone };
                await i.update(this.preview(id,next,member));
                draft.everyone = next.everyone;
                return true;
            }
            if (action === 'cancel') { draft.done=true; await i.update({content:'Borrador cancelado.',embeds:[],components:[]}); return true; }
            if (action !== 'commit') throw new UserError('Acción inválida.');
            await i.deferUpdate();
            const channel = await this.destination(i,draft,member);
            if (draft.save) {
                const source = serializeTemplate(draft.model);
                validateTemplate(source,member,{values:draft.values});
                await draft.save(source);
                draft.done=true;
                await i.editReply({content:'Diseño guardado para este servidor. Usa el comando de prueba o publica el panel para verlo.',embeds:[],components:[]});
            } else {
                const payload = this.rendered(draft, member);
                const sent = await channel.send(payload);
                draft.done=true;
                await i.editReply({content:`Publicado: https://discord.com/channels/${draft.guildId}/${channel.id}/${sent.id}`,embeds:[],components:[]});
            }
            return true;
        });
    }
}
module.exports = { Studio };
