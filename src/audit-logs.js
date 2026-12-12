'use strict';
const {EmbedBuilder,escapeMarkdown}=require('discord.js');
const auditLogStyles = [
    { value: 'clasico', label: 'Clásico', description: 'Categoría, avatar y detalles en una lista' },
    { value: 'ficha', label: 'Ficha', description: 'Datos en campos separados para encontrarlos de un vistazo' },
    { value: 'compacto', label: 'Compacto', description: 'Detalles en una lista, con la categoría al pie' }
];
const exampleMember = 'Sam · Miembro';
const examples = [
    { value: 'moderation', label: 'Advertencia', description: 'Responsable, persona, canal y motivo', title: 'Advertencia',
        data: { actor: 'Ari · Moderación', target: exampleMember, channel: '#chat-ejemplo', reason: 'Mensajes repetidos después del aviso.' } },
    { value: 'cleanup', label: 'Limpieza de mensajes', description: 'Responsable, canal y cantidad', title: 'Limpieza',
        data: { actor: 'Ari · Moderación', channel: '#chat-ejemplo', count: 7 } },
    { value: 'ticket', label: 'Ticket cerrado', description: 'Responsable, solicitante y detalles', title: 'Ticket cerrado',
        data: { actor: 'Ari · Soporte', target: exampleMember, targetLabel: 'Solicitante', channel: '#ticket-ejemplo', detail: 'Consulta resuelta.' } }
];
const auditLogExamples = examples.map(({ value, label, description }) => ({ value, label, description }));

function auditLogStyle(value) {
    return auditLogStyles.some(style => style.value === value) ? value : 'clasico';
}
const styles={
    'Roles de miembro modificados':[0x9a7cf4,'AUDITORÍA','Roles de miembro modificados'],
    'Miembro actualizado':[0x4b8bff,'AUDITORÍA','Miembro actualizado'],
    'Rol creado':[0x36c995,'AUDITORÍA','Rol creado'],
    'Rol modificado':[0x9a7cf4,'AUDITORÍA','Rol modificado'],
    'Rol eliminado':[0xe45565,'AUDITORÍA','Rol eliminado'],
    'Canal creado':[0x36c995,'AUDITORÍA','Canal creado'],
    'Canal modificado':[0x4b8bff,'AUDITORÍA','Canal modificado'],
    'Canal eliminado':[0xe45565,'AUDITORÍA','Canal eliminado'],
    'Permisos de canal añadidos':[0x9a7cf4,'AUDITORÍA','Permisos de canal añadidos'],
    'Permisos de canal modificados':[0xf0a43a,'AUDITORÍA','Permisos de canal modificados'],
    'Permisos de canal retirados':[0xe45565,'AUDITORÍA','Permisos de canal retirados'],
    'Emoji creado':[0x36c995,'EXPRESIONES','Emoji creado'],
    'Sticker creado':[0x36c995,'EXPRESIONES','Sticker creado'],
    'Miembro baneado':[0xe45565,'AUDITORÍA','Miembro baneado'],
    'Miembro expulsado':[0xe45565,'AUDITORÍA','Miembro expulsado'],
    'Limpieza':[0x4b8bff,'MODERACIÓN','Mensajes eliminados'],
    'Timeout':[0xf0a43a,'MODERACIÓN','Timeout aplicado'],
    'Timeout retirado':[0x36c995,'MODERACIÓN','Timeout retirado'],
    'ban':[0xe45565,'MODERACIÓN','Miembro baneado'],
    'kick':[0xe45565,'MODERACIÓN','Miembro expulsado'],
    'Advertencia':[0xf0a43a,'MODERACIÓN','Advertencia registrada'],
    'Advertencia eliminada':[0x36c995,'MODERACIÓN','Advertencia eliminada'],
    'Cambio de apodo':[0x4b8bff,'ADMINISTRACIÓN','Apodo actualizado'],
    'Rol actualizado':[0x9a7cf4,'ADMINISTRACIÓN','Rol actualizado'],
    'Asignación masiva de roles':[0x9a7cf4,'ADMINISTRACIÓN','Asignación masiva de roles'],
    'Mensaje del bot':[0x4b8bff,'ADMINISTRACIÓN','Mensaje enviado por Timmy'],
    'Plan administrativo IA':[0x9a7cf4,'ADMINISTRACIÓN','Plan administrativo IA'],
    'Antispam':[0xf0a43a,'SEGURIDAD','Antispam detectado'],
    'Entradas rápidas':[0xf0a43a,'SEGURIDAD','Entradas rápidas'],
    'Eliminaciones rápidas':[0xe45565,'SEGURIDAD','Eliminaciones rápidas'],
    'Bloqueo de canal':[0xe45565,'SEGURIDAD','Canal bloqueado'],
    'Canal restaurado':[0x36c995,'SEGURIDAD','Canal restaurado'],
    'Ticket abierto':[0x4b8bff,'SOPORTE','Ticket abierto'],
    'Ticket cerrado':[0x8794ac,'SOPORTE','Ticket cerrado'],
    'Verificación solicitada':[0x4b8bff,'VERIFICACIÓN','Verificación solicitada'],
    'Verificación aprobada':[0x36c995,'VERIFICACIÓN','Verificación aprobada'],
    'Verificación rechazada':[0xe45565,'VERIFICACIÓN','Verificación rechazada'],
    'Miembro nuevo':[0x36c995,'COMUNIDAD','Miembro nuevo'],
    'Miembro salió':[0x8794ac,'COMUNIDAD','Miembro salió']
};
const idPattern=/^\d{17,20}$/u;
const clean=(v,n=500)=>escapeMarkdown(String(v??'').replace(/\r/g,'').replace(/@(everyone|here)/gi,'@\u200b$1').replace(/<(?=[@#])/g,'‹').slice(0,n));
function entity(guild,kind,value){
    const id=typeof value==='object'?value?.id:value;
    if(!idPattern.test(String(id||'')))return clean(id||'No disponible');
    const obj=typeof value==='object'?value:null;
    if(kind==='user'){
        const member=guild.members?.cache?.get(id);
        const name=obj?.displayName||obj?.user?.username||obj?.username||member?.displayName||member?.user?.username;
        return (name?clean(name,90)+' · ':'')+'<@'+id+'>';
    }
    if(kind==='channel'){
        const ch=guild.channels?.cache?.get(id),name=obj?.name||ch?.name;
        return obj?.deleted?(name?'#'+clean(name,90)+' · ':'')+'ID '+id:(name?'#'+clean(name,90)+' · ':'')+'<#'+id+'>';
    }
    const role=guild.roles?.cache?.get(id),name=obj?.name||role?.name;
    return obj?.deleted?(name?clean(name,90)+' · ':'')+'ID '+id:(name?clean(name,90)+' · ':'')+'<@&'+id+'>';
}
function buildAuditLog(guild,title,data,now=new Date(),appearance){
    const style = auditLogStyle(appearance);
    const [color,category,label]=Object.hasOwn(styles,title)?styles[title]:[0x7c83ff,'ACTIVIDAD',String(title||'Registro')];
    const compact = style === 'compacto';
    const e = new EmbedBuilder().setColor(color).setTitle(label.slice(0,256)).setTimestamp(now)
        .setFooter({text: compact ? category + ' · Registro de actividad' : 'Registro de actividad'});
    if (!compact) e.setAuthor({name:'TIMMY MAX · '+category});
    if(typeof data!=='object'||!data){
        e.setDescription(clean(data,3500).slice(0,4000)||'Sin detalles.');return e;
    }
    const rows = [];
    const add = (name, value, inline = true) => {
        if (value !== undefined && value !== null && value !== '') rows.push({ name, value, inline });
    };
    if(data.actor)add(data.actorLabel||'Responsable',entity(guild,'user',data.actor));
    if(data.target)add(data.targetLabel||'Usuario',entity(guild,'user',data.target));
    if(data.channel)add('Canal',entity(guild,'channel',data.channel));
    if(data.role)add('Rol',entity(guild,'role',data.role));
    if(data.count!==undefined)add('Mensajes eliminados',clean(data.count,30));
    if(data.action)add('Acción',clean(data.action,120));
    if(data.duration)add('Duración',clean(data.duration,100));
    if(data.reason)add('Motivo',clean(data.reason,500),false);
    if(data.detail)add('Detalles',clean(data.detail,1500),false);
    const lines = [];
    const fields = [];
    for (const row of rows) {
        if (style === 'ficha' && row.name.length <= 256 && row.value.length <= 1024) fields.push(row);
        else lines.push('**' + row.name + ':** ' + row.value);
    }
    if (fields.length) e.addFields(fields);
    if (lines.length || !fields.length) e.setDescription(lines.join('\n').slice(0,4000) || 'Sin detalles.');
    if (compact) return e;
    const user=data.target||data.actor;
    const uid=typeof user==='object'?user.id:user;
    const member=guild.members?.cache?.get(uid);
    const url=(typeof user==='object'?user.displayAvatarURL?.({size:128})||user.user?.displayAvatarURL?.({size:128}):null)||member?.displayAvatarURL?.({size:128});
    if(typeof url==='string'&&/^https:\/\/cdn\.discordapp\.com\//u.test(url))e.setThumbnail(url);
    return e;
}

function previewAuditLog(style, sample) {
    const example = examples.find(item => item.value === sample) || examples[0];
    const guild = { members: {cache: new Map([[exampleMember, {displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png'}]])} };
    return buildAuditLog(guild, example.title, example.data, undefined, style);
}

module.exports = { buildAuditLog, auditLogStyle, auditLogStyles, auditLogExamples, previewAuditLog };
