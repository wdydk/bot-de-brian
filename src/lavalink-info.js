'use strict';
// Read-only connection probe. It never loads, plays, or modifies tracks.
async function lavalinkInfo({env=process.env,request=fetch}={}) {
    const managed=env.MUSIC_CATALOG==='lavahost';
    const host=managed?'gateway.lavahost.net':String(env.LAVALINK_HOST||'').trim();
    const password=managed?String(env.LAVAHOST_KEY||'').trim():env.LAVALINK_PASSWORD;
    const port=managed?443:Number(env.LAVALINK_PORT||2333);
    if(!host||!password)return {status:'missing'};
    if(managed&&!/^lh_[a-f0-9]{48}$/i.test(password))return {status:'config'};
    if(!/^[a-z0-9.-]+$/i.test(host)||!Number.isInteger(port)||port<1||port>65535)return {status:'config'};
    try {
        const origin=new URL((managed||env.LAVALINK_SECURE==='true'?'https':'http')+'://'+host+':'+port);
        const response=await request(new URL('/v4/info',origin),{headers:{Authorization:password,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(5000)});
        if(!response.ok){await response.body?.cancel();return {status:response.status===401||response.status===403?'auth':'http',code:response.status};}
        const data=await response.json();
        if(!data||!Array.isArray(data.sourceManagers)||!Array.isArray(data.plugins))return {status:'invalid'};
        const safe=v=>String(v||'').replace(/[^a-zA-Z0-9._+ -]/g,'').slice(0,80);
        return {status:'ok',version:safe(data.version?.semver),sources:data.sourceManagers.slice(0,30).map(safe).filter(Boolean),plugins:data.plugins.slice(0,20).map(p=>safe(p?.name)+' '+safe(p?.version))};
    } catch {return {status:'network'};}
}
function publicMusicStatus(result,env=process.env){
 if(env.MUSIC_CATALOG==='lavahost')return result.status==='ok'?{status:'catalog-present',message:'Lavahost conectado; audio sin verificar'}:{status:'unavailable',message:'Lavahost no disponible o sin configurar'};
 if(env.MUSIC_CATALOG!=='lavasrc')return {status:'alternate',message:'Catálogo alternativo configurado; reproducción sin verificar'};
 if(result.status!=='ok')return {status:'unavailable',message:'Lavalink no disponible o sin configurar'};
 if(!result.sources.some(x=>x.toLowerCase()==='spotify')||!result.plugins.some(x=>/lavasrc/i.test(x)))return {status:'catalog-missing',message:'Lavalink conectado; catálogo Spotify o LavaSrc ausente'};
 return {status:'catalog-present',message:'Lavalink conectado y catálogo Spotify anunciado; audio sin verificar'};
}
function formatLavalinkInfo(result,env=process.env){
    const errors={missing:'Variables no configuradas',config:'Host o puerto inválido',auth:'Contraseña rechazada',http:'Respuesta HTTP '+(result.code||''),invalid:'Respuesta incompatible con Lavalink v4',network:'No se pudo alcanzar el servidor en 5 s'};
    if(result.status!=='ok')return 'Lavalink: '+(errors[result.status]||'No disponible');
    return ['Lavalink: conectado por API REST', 'Versión: '+(result.version||'desconocida'),'Fuentes: '+(result.sources.join(', ')||'ninguna'),'Plugins: '+(result.plugins.join(', ')||'ninguno'),'Catálogo: '+publicMusicStatus(result,env).message,'Nota: esta prueba no inicia audio ni verifica permisos de retransmisión.'].join('\n').slice(0,950);
}
module.exports={lavalinkInfo,formatLavalinkInfo,publicMusicStatus};
