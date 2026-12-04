'use strict';
const {UserError}=require('./core');
function nextEffects(previous,action,value){
 const state={bass:0,slowed:1,...previous};
 const v=String(value??'').toLowerCase();
 if(action==='bass'){
  const n=v===''||v==='on'?(v===''&&state.bass?0:6):v==='off'?0:Number(v);
  if(!Number.isInteger(n)||n<0||n>12)throw new UserError('Usa >bass [on|off|0-12].');
  state.bass=n;
 }else if(action==='slowed'){
  const n=v===''||v==='on'?(v===''&&state.slowed!==1?1:.85):v==='off'?1:Number(v);
  if(!Number.isFinite(n)||n<.65||n>1)throw new UserError('Usa >slowed [on|off|0.65-1].');
  state.slowed=n;
 }else throw new UserError('Efecto inválido.');
 return state;
}
function lavaFilters(state={}){
 const {bass=0,slowed=1}=state;
 const weights=[1,1,.85,.6,.3];
 return {volume:bass?10**(-bass/20):1,equalizer:Array.from({length:15},(_,band)=>({band,gain:band<5?bass/12*.65*weights[band]:0})),timescale:{speed:1,pitch:1,rate:slowed}};
}
function ffmpegFilters(state={}){
 const {bass=0,slowed=1}=state,parts=[];
 if(bass)parts.push('volume=-'+bass+'dB','bass=f=90:g='+bass);
 if(slowed!==1)parts.push('aresample=48000','asetrate='+Math.round(48000*slowed),'aresample=48000');
 if(parts.length)parts.push('alimiter=limit=0.89:level=0');
 return parts.length?['-af',parts.join(',')]:[];
}
function effectLabel(state={}){
 const {bass=0,slowed=1}=state;
 return 'Bass '+(bass? '+'+bass+' dB':'Off')+' · Slowed '+(slowed!==1?Math.round(slowed*100)+'%':'Off');
}
module.exports={nextEffects,lavaFilters,ffmpegFilters,effectLabel};
