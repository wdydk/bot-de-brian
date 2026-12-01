'use strict';
const path=require('node:path');
const {spawn}=require('node:child_process');
const MAX_AVATAR=1024*1024;
async function avatarData(url,fetcher=globalThis.fetch){
    try{
        const u=new URL(url);
        if(u.protocol!=='https:'||u.hostname!=='cdn.discordapp.com'||u.username||u.password||u.port)return null;
        const response=await fetcher(u.href,{redirect:'error',signal:AbortSignal.timeout(4500)});
        if(!response.ok||!response.body)return null;
        if(Number(response.headers.get('content-length'))>MAX_AVATAR)return null;
        const chunks=[];let size=0;
        for await(const chunk of response.body){
            size+=chunk.length;
            if(size>MAX_AVATAR)return null;
            chunks.push(Buffer.from(chunk));
        }
        return Buffer.concat(chunks).toString('base64');
    }catch{return null;}
}
function renderPNG(data,kind='score'){
    const script=kind==='tournament'?'tournament-card.py':'score-card.py';
    return new Promise((resolve,reject)=>{
        const child=spawn(process.env.SCORE_PYTHON||'/usr/bin/python3',[path.join(__dirname,script)],{stdio:['pipe','pipe','pipe']});
        const chunks=[];let bytes=0,done=false;
        const finish=(error,value)=>{if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(value);};
        const timer=setTimeout(()=>{child.kill('SIGKILL');finish(new Error('Score card timed out'));},8000);
        child.on('error',e=>finish(e));
        child.stdin.on('error',e=>finish(e));
        child.stderr.resume();
        child.stdout.on('data',chunk=>{
            bytes+=chunk.length;
            if(bytes>3*1024*1024){child.kill('SIGKILL');finish(new Error('Score card too large'));return;}
            chunks.push(chunk);
        });
        child.on('close',code=>{
            const png=Buffer.concat(chunks);
            if(code!==0||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return finish(new Error('Score card generation failed'));
            finish(null,png);
        });
        child.stdin.end(JSON.stringify(data));
    });
}
async function scoreImage(ctx,match,players,phaseLabel){
    const entries=await Promise.all([match.a,match.b,match.referee].map(async uid=>{
        try{return await ctx.guild.members.fetch({user:uid,force:true});}catch{return null;}
    }));
    const data={score:match.score,id:match.id,at:match.at,note:match.note||'',referee:entries[2]?.displayName||entries[2]?.user?.username||match.referee,
        players:await Promise.all([match.a,match.b].map(async(uid,i)=>{
            const p=players[uid],m=entries[i];
            const url=m?.displayAvatarURL?.({size:256,extension:'png',forceStatic:true})||m?.user?.displayAvatarURL?.({size:256,extension:'png',forceStatic:true});
            return {name:m?.displayName||m?.user?.username||p.displayName||p.username||'Jugador',rank:phaseLabel(p),
                record:p.wins+'V / '+p.losses+'D',top:p.position?'Top #'+p.position:'Sin puesto',won:uid===match.winner,avatar:await avatarData(url)};
        }))};
    return renderPNG(data);
}
module.exports={scoreImage,renderPNG,avatarData};
