'use strict';

const {UserError}=require('./core');
const {request,audience}=require('./selected-channel-request');
const {execute}=require('./selected-channel-access');

const normalize=name=>name.normalize('NFC').toLocaleLowerCase('es');
const mention=id=>'<#'+id+'>';
function list(ids){
    const text=ids.map(mention).join(', ');
    return text.length<=700?text:ids.length+' canales';
}

// Resolve once, before asking about the audience. A follow-up cannot pick up a
// replacement channel with the same name or silently drop part of the list.
async function resolve(guild,references){
    const channels=await guild.channels.fetch();
    const result=new Map();
    for(const ref of references){
        const matches=ref.id?[channels.get(ref.id)].filter(Boolean)
            :[...channels.values()].filter(ch=>ch&&normalize(ch.name)===normalize(ref.name));
        if(matches.length!==1){
            if(matches.length)throw new UserError('Hay varios canales llamados #'+ref.name+'. Selecciona la mención exacta de Discord.');
            throw new UserError('No encontré '+(ref.id?mention(ref.id):'#'+ref.name)+' en este servidor. No cambié ningún canal.');
        }
        const ch=matches[0];
        if(ref.id&&ref.name&&ch.name!==ref.name)throw new UserError('Uno de los canales cambió de nombre. Vuelve a mencionar los canales que quieres hacer privados.');
        result.set(ch.id,{id:ch.id,name:ch.name});
    }
    if(!result.size)throw new UserError('Menciona los canales que quieres hacer privados.');
    return [...result.values()];
}

function confirms(text){
    return audience(text)==='admins'||/^(?:s[ií](?:,?\s+confirm(?:o|ar))?|confirm(?:o|ar)(?:\s+hacer(?:lo|la)s?\s+privad[oa]s?)?|hazlo|dale)[.!]?$/iu.test(text);
}

function question(channels){
    const targets=channels.map(ch=>mention(ch.id)).join(', ');
    if(targets.length>1640)throw new UserError('Incluye «solo para administradores» en la orden o divide la lista para que pueda mostrarte todos los canales.');
    return '¿Dejo '+targets+' solo para el dueño y quienes tengan Administrador? Timmy conservará acceso. Responde «sí» o «cancelar» a este mensaje en los próximos 5 minutos.';
}

function summary(result){
    const lines=[];
    if(result.done.length)lines.push((result.done.length===1?'Hice privado ':'Hice privados ')+list(result.done)+'.');
    if(result.unchanged.length)lines.push(list(result.unchanged)+(result.unchanged.length===1?' ya tenía ese acceso.':' ya tenían ese acceso.'));
    if(result.done.length||result.unchanged.length)lines.push('Pueden entrar el dueño, quienes tienen Administrador y Timmy.');
    if(result.error)lines.push('Me detuve en '+mention(result.failed)+'. '+result.error);
    return lines.join('\n');
}

module.exports={request,resolve,confirms,question,summary,execute};
