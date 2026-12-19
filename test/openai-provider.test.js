'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeRequest,createOpenAIGenerate,checkChatModels}=require('../src/openai-provider');
const {conversationReasoning}=require('../src/ai-generation');

test('startup checks only the chat model IDs without generating text or logging account data', async () => {
 const status = await checkChatModels('fake', async (url, options) => {
  assert.equal(url, 'https://api.openai.com/v1/models');
  assert.equal(options.method ?? 'GET', 'GET');
  assert.equal(options.headers.Authorization, 'Bearer fake');
  return Response.json({data:[{id:'gpt-6.2-sol'}, {id:'private-model'}]});
 });
 assert.equal(status, 'gpt-6.2-sol disponible, gpt-6.3-astra sin confirmar');
 assert.equal(await checkChatModels('fake',async()=>new Response('private',{status:403})), 'HTTP 403');
});

test('maps conversation, images and JSON mode without storing requests',()=>{
 const r=makeRequest({model:'gpt-6-luna',contents:[{role:'model',parts:[{text:'Hola'}]},{role:'user',parts:[{inlineData:{mimeType:'image/png',data:'abcd'}},{text:'JSON'}]}],config:{systemInstruction:'Return JSON',responseMimeType:'application/json',maxOutputTokens:500}});
 assert.equal(r.messages[0].role,'developer');
 assert.equal(r.messages[1].role,'assistant');
 assert.equal(r.messages[2].content[0].image_url.url,'data:image/png;base64,abcd');
 assert.equal(r.response_format.type,'json_object');
 assert.equal(r.max_completion_tokens,500);
 assert.equal(r.reasoning_effort,'none');
 assert.equal(r.store,false);
});
test('Sol and Astra use supported reasoning for text and images and preserve the caller’s limits',()=>{
 for(const [model,defaultEffort] of [['gpt-6.2-sol','low'],['gpt-6.3-astra','medium']]){
  assert.equal(makeRequest({model,contents:'Hola'}).reasoning_effort,defaultEffort);
  for(const [reasoningEffort,expected] of [['none',defaultEffort],['low','low'],['medium','medium']]){
   const request=makeRequest({model,contents:[{role:'user',parts:[
    {inlineData:{mimeType:'image/jpeg',data:'abcd'}},{text:'Describe esta foto'}
   ]}],config:{reasoningEffort,maxOutputTokens:3400}});
   assert.equal(request.model,model);
   assert.equal(request.reasoning_effort,expected);
   assert.equal(request.messages[0].content[0].image_url.url,'data:image/jpeg;base64,abcd');
   assert.equal(request.max_completion_tokens,3400);
   assert.equal(request.store,false);
  }
 }
});
test('Sol and Astra never retry with none or switch models on failure',async()=>{
 for(const model of ['gpt-6.2-sol','gpt-6.3-astra']){
  for(const status of [400,401,403,404,429,500]){
   const calls=[];
   const generate=createOpenAIGenerate('test-key',async(url,options)=>{
    calls.push({body:JSON.parse(options.body),signal:options.signal});
    return Response.json({error:{param:'reasoning_effort',code:'unsupported_value'}},{status});
   });
   await assert.rejects(generate({model,contents:'Hola'}),{status});
   assert.equal(calls.length,status===400?2:1);
   assert.equal(calls[0].body.model,model);
   if(status===400){
    const {reasoning_effort,...fallback}=calls[0].body;
    assert.deepEqual(calls[1].body,fallback);
    assert.equal(calls[1].signal,calls[0].signal);
   }
  }
 }
});
test('maps constrained tool proposal and never executes it',async()=>{
 const generate=createOpenAIGenerate('test-key',async(url,opts)=>{
  const r=JSON.parse(opts.body);
  assert.equal(url,'https://api.openai.com/v1/chat/completions');
  assert.equal(r.tools[0].function.parameters.type,'object');
  assert.equal(r.tools[0].function.parameters.properties.action.type,'string');
  assert.equal(r.tool_choice.function.name,'music_action');
  assert.equal(r.parallel_tool_calls,false);
  assert.equal(r.reasoning_effort,'none');
  return {ok:true,json:async()=>({choices:[{finish_reason:'tool_calls',message:{tool_calls:[{type:'function',function:{name:'music_action',arguments:'{"action":"pause"}'}}]}}]})};
 });
 const r=await generate({model:'gpt-6-luna',contents:'pause',config:{tools:[{functionDeclarations:[{name:'music_action',parameters:{type:'OBJECT',properties:{action:{type:'STRING'}},required:['action']}}]}],toolConfig:{functionCallingConfig:{mode:'ANY',allowedFunctionNames:['music_action']}}}});
 assert.deepEqual(r.functionCalls,[{name:'music_action',args:{action:'pause'}}]);
});
test('does not expose upstream response bodies or API key on error',async()=>{
 const generate=createOpenAIGenerate('secret',async()=>({ok:false,status:429}));
 await assert.rejects(generate({model:'gpt-6-luna',contents:'hi'}),e=>e.status===429&&!e.message.includes('secret'));
});

test('enables reasoning for analytical questions while preserving token limits and the default',()=>{
 for(const text of ['Compara los pros y contras de las opciones', 'Diagnostica las posibles causas', 'Solve this step by step']){
  assert.equal(conversationReasoning(text),'low',text);
 }
 for(const text of ['Hola', '¿Quién te creó?', '¿Cómo se usa /play?', 'Resume en una frase']){
  assert.equal(conversationReasoning(text),'none',text);
 }
 const request=makeRequest({model:'gpt-6-luna',contents:'Dame las diferencias entre las opciones',config:{reasoningEffort:'low',maxOutputTokens:1800}});
 assert.equal(request.reasoning_effort,'low');
 assert.equal(request.max_completion_tokens,1800);
});

test('retries unsupported reasoning once with the default and the original deadline',async()=>{
 const calls=[];
 const generate=createOpenAIGenerate('test-key',async(url,options)=>{
  calls.push([JSON.parse(options.body),options.signal]);
  return calls.length===1
   ? Response.json({error:{param:'reasoning_effort',code:'unsupported_value'}},{status:400})
   : Response.json({choices:[{finish_reason:'stop',message:{content:'Respuesta'}}]});
 });
 assert.equal((await generate({model:'gpt-6-luna',contents:'Compara',config:{reasoningEffort:'low',maxOutputTokens:1800}})).text,'Respuesta');
 assert.equal(calls.length,2);
 assert.equal(calls[0][0].reasoning_effort,'low');
 assert.deepEqual(calls[1][0],{...calls[0][0],reasoning_effort:'none'});
 assert.equal(calls[0][1],calls[1][1]);
});

test('omits unsupported reasoning parameter once for both low and none under the original deadline',async()=>{
 for(const reasoningEffort of ['low','none']){
  const calls=[];
  const generate=createOpenAIGenerate('test-key',async(url,options)=>{
   const body=JSON.parse(options.body);
   calls.push({body,signal:options.signal});
   return Object.hasOwn(body,'reasoning_effort')
    ? Response.json({error:{param:'reasoning_effort',code:'unsupported_parameter'}},{status:400})
    : Response.json({choices:[{finish_reason:'stop',message:{content:'Respuesta'}}]});
  });
  const result=await generate({model:'test',contents:'Pregunta',config:{reasoningEffort,maxOutputTokens:1800}});
  assert.equal(result.text,'Respuesta');
  assert.equal(calls.length,2);
  assert.equal(calls[0].body.reasoning_effort,reasoningEffort);
  const expected={...calls[0].body};
  delete expected.reasoning_effort;
  assert.deepEqual(calls[1].body,expected);
  assert.equal(calls[0].signal,calls[1].signal);
 }
});

test('rejects unrelated request failures and never retries the fallback itself',async()=>{
 const generateWithError=(param,code)=>{
  let calls=0;
  return {
   generate:createOpenAIGenerate('test-key',async()=>{
    calls++;
    return Response.json({error:{param,code}},{status:400});
   }),
   calls:()=>calls
  };
 };
 const request={model:'gpt-6-luna',contents:'Compara',config:{reasoningEffort:'low'}};
 const unrelated=generateWithError('max_completion_tokens','unsupported_value');
 await assert.rejects(unrelated.generate(request),{status:400});
 assert.equal(unrelated.calls(),1);
 const unsupported=generateWithError('reasoning_effort','unsupported_parameter');
 await assert.rejects(unsupported.generate(request),{status:400});
 assert.equal(unsupported.calls(),2);
});
