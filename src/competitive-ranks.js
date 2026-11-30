'use strict';
const {UserError}=require('./core');
const {P,safeRole}=require('./permissions');
const {guardCommunityRole,guardEarnedRole}=require('./delegation');
const names=[...Array.from({length:5},(_,i)=>'Phase '+i),'Low','Mid','High','Weak','Stable','Strong'];
const key=n=>n.toLowerCase();
async function validateRole(guild,cfg,role,me){
    safeRole(role,me);
    guardCommunityRole(role,{...cfg,delegatedRoles:cfg.delegatedRoles||{}});guardEarnedRole(role,cfg);
    if(role.permissions.bitfield!==0n)throw new UserError('El rol '+role.name+' debe tener cero permisos.');
    const reserved=[cfg.supportRole,cfg.autorole,cfg.tsb?.refereeRole,...Object.values(cfg.staffPolicy||{}).flat()];
    if(reserved.includes(role.id))throw new UserError('Un rol competitivo no puede ser un rol de administración o soporte.');
    if(guild.channels.cache.some(ch=>ch.permissionOverwrites?.cache.get(role.id)?.allow.bitfield>0n))throw new UserError('El rol '+role.name+' concede acceso a canales. Retira esos permisos primero.');
}
async function ensureRankRoles(guild,store,s){
    const me=await guild.members.fetchMe({force:true});
    if(!me.permissions.has(P.ManageRoles))throw new UserError('Timmy necesita Gestionar roles.');
    await guild.channels.fetch();const roles=await guild.roles.fetch();
    const mapping={...s.rankRoles};
    if(new Set(Object.values(mapping)).size!==Object.keys(mapping).length)throw new UserError('Hay roles competitivos duplicados en la configuración.');
    for(const name of names){
        const k=key(name);
        let role=mapping[k]?roles.get(mapping[k]):null;
        if(!role){
            const existing=roles.filter(r=>r.name.toLowerCase()===k);
            if(existing.size>1)throw new UserError('Hay más de un rol llamado '+name+'. Resuelve el duplicado.');
            role=existing.first();
            if(!role)role=await guild.roles.create({name,permissions:[],mentionable:false,hoist:false,reason:'Timmy TSB: rol visual competitivo'});
            await validateRole(guild,store.guild(guild.id),role,me);
            mapping[k]=role.id;
            // Persist each successfully mapped role even if later creation fails.
            s.rankRoles={...mapping};store.patchGuild(guild.id,{tsb:s});
        }else await validateRole(guild,store.guild(guild.id),role,me);
    }
    return mapping;
}
async function syncRankRoles(guild,store,s,uid,rank){
    // Never infer competitive permissions from role names; only use validated mapped IDs.
    const me=await guild.members.fetchMe({force:true});
    if(!me.permissions.has(P.ManageRoles))throw new UserError('Timmy necesita Gestionar roles.');
    await guild.channels.fetch();
    const member=await guild.members.fetch({user:uid,force:true});
    if(!member||member.user?.bot||member.manageable===false)throw new UserError('No puedo gestionar los roles de ese miembro por la jerarquía.');
    const mapping=rank?.phase!=null?await ensureRankRoles(guild,store,s):s.rankRoles||{};
    const wanted=new Set(rank?.phase!=null?[mapping['phase '+rank.phase],mapping[rank.tier],mapping[rank.strength]].filter(Boolean):[]);
    // Re-fetch all roles, including freshly created roles.
    const fresh=await guild.roles.fetch();
    for(const roleId of Object.values(mapping)){
        const role=fresh.get(roleId);
        if(!role)continue;
        await validateRole(guild,store.guild(guild.id),role,me);
        if(member.roles.cache.has(roleId)&&!wanted.has(roleId))await member.roles.remove(roleId,'Timmy TSB: actualización de rango');
    }
    for(const roleId of wanted)if(!member.roles.cache.has(roleId)){
        await validateRole(guild,store.guild(guild.id),fresh.get(roleId),me);
        await member.roles.add(roleId,'Timmy TSB: rango evaluado por árbitro');
    }
}
module.exports={ensureRankRoles,syncRankRoles,names};
