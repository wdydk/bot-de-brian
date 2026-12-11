'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createWebAI}=require('../src/web-ai');
test('web AI is off by default and never sends a request',async()=>{
 const ai={available:true,provider:'openai',generate:()=>{throw Error('unexpected');}};
 const web=createWebAI({ai,env:{},directory:os.tmpdir()});
 assert.equal(web.enabled,false);
 await assert.rejects(web.ask('a','hola'),e=>e.status===503);
});
test('web assistant documents the real embed options without spending provider quota',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-web-embed-'));
 try{
  const web=createWebAI({
   directory,env:{WEB_AI_ENABLED:'true'},
   ai:{available:true,provider:'openai',generate:async()=>{throw Error('unexpected provider call');}},
   definitions:[{name:'embed',usage:'>embed [#canal] [plantilla]',description:'Crea un borrador',adminOnly:true,aliases:['ce']}],
   slashDefinitions:[{name:'embed',options:[{name:'canal',type:7},{name:'plantilla',type:3}]}]
  });
  const reply=await web.ask('embed','¿Cómo uso /embed?');
  assert.match(reply,/dueño o un administrador/);
  assert.match(reply,/>embed \[#canal\] \[plantilla\]/);
  assert.match(reply,/\/embed · Opciones: \[canal\], \[plantilla\]/);
  assert.match(reply,/>ce/);
  assert.equal(fs.existsSync(path.join(directory,'web-ai-quota.json')),false);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
test('public assistant bounds input, excludes private commands, and reserves quota before calling',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-web-ai-'));
 try{
  const ai={available:true,provider:'openai',model:'test',generate:async o=>{
   const data=JSON.parse(o.contents);
   assert.match(data.catalogue,/ask/);assert.doesNotMatch(data.catalogue,/secret/);
   assert.equal(o.config.maxOutputTokens,450);
   assert.equal(JSON.parse(fs.readFileSync(path.join(directory,'web-ai-quota.json'),'utf8')).monthly,1);
   return {text:'Usa /ask'};
  }};
  const options={ai,directory,env:{WEB_AI_ENABLED:'true'},slashDefinitions:[{name:'ask',options:[]}],definitions:[{name:'ask',usage:'/ask',description:'Pregunta',category:'AI'},{name:'secret',usage:'secret',description:'private',private:true}],now:()=>new Date('2026-11-29T00:00:00Z')};
  const web=createWebAI(options);
  await assert.rejects(web.ask('a','x'.repeat(801)),e=>e.status===400);
  assert.equal(await web.ask('a','hola'),'Usa /ask');
  await assert.rejects(web.ask('a','otra'),e=>e.status===429);
  fs.writeFileSync(path.join(directory,'web-ai-quota.json'),JSON.stringify({month:'2026-11',day:'2026-11-29',monthly:150,daily:1}));
  await assert.rejects(createWebAI(options).ask('b','otra'),e=>e.status===429);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});
