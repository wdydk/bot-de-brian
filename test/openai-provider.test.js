'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {makeRequest,createOpenAIGenerate}=require('../src/openai-provider');

test('maps conversation, images and JSON mode without storing requests',()=>{
 const r=makeRequest({model:'gpt-6-luna',contents:[{role:'model',parts:[{text:'Hola'}]},{role:'user',parts:[{inlineData:{mimeType:'image/png',data:'abcd'}},{text:'JSON'}]}],config:{systemInstruction:'Return JSON',responseMimeType:'application/json',maxOutputTokens:500}});
 assert.equal(r.messages[0].role,'developer');
 assert.equal(r.messages[1].role,'assistant');
 assert.equal(r.messages[2].content[0].image_url.url,'data:image/png;base64,abcd');
 assert.equal(r.response_format.type,'json_object');
 assert.equal(r.max_completion_tokens,500);
 assert.equal(r.store,false);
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
