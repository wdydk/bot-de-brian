'use strict';

// Adapter for the existing Assistant contract. No commands are executed here.
function schema(node) {
    if (Array.isArray(node)) return node.map(schema);
    if (!node || typeof node !== 'object') return node;
    return Object.fromEntries(Object.entries(node).map(([k,v])=>[k,k==='type'&&typeof v==='string'?v.toLowerCase():schema(v)]));
}
function makeRequest(options) {
    const {model,contents,config={}}=options;
    const messages=[];
    if(config.systemInstruction) messages.push({role:'developer',content:config.systemInstruction});
    if(typeof contents==='string') messages.push({role:'user',content:contents});
    else for(const turn of contents||[]) {
        const role=turn.role==='model'?'assistant':'user';
        const parts=(turn.parts||[]).map(p=>{
            if(typeof p.text==='string') return {type:'text',text:p.text};
            if(role==='user'&&p.inlineData) return {type:'image_url',image_url:{url:'data:'+p.inlineData.mimeType+';base64,'+p.inlineData.data}};
            throw new Error('Unsupported AI input part');
        });
        messages.push({role,content:parts});
    }
    const body={model,messages,max_completion_tokens:config.maxOutputTokens||1200,
        reasoning_effort:config.reasoningEffort==='low'?'low':'none',store:false};
    if(config.responseMimeType==='application/json') body.response_format={type:'json_object'};
    const declarations=(config.tools||[]).flatMap(t=>t.functionDeclarations||[]);
    if(declarations.length){
        body.tools=declarations.map(d=>({type:'function',function:{name:d.name,description:d.description,parameters:schema(d.parameters),strict:false}}));
        const allowed=config.toolConfig?.functionCallingConfig?.allowedFunctionNames;
        body.tool_choice=allowed?.length===1?{type:'function',function:{name:allowed[0]}}:config.toolConfig?.functionCallingConfig?.mode==='ANY'?'required':'auto';
        body.parallel_tool_calls=false;
    }
    return body;
}
function createOpenAIGenerate(key,fetchImpl=globalThis.fetch){
    return async options=>{
        const request=makeRequest(options);
        const signal=AbortSignal.timeout(options.config?.httpOptions?.timeout||30000);
        const send=body=>fetchImpl('https://api.openai.com/v1/chat/completions',{
            method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
            body:JSON.stringify(body),signal
        });
        let response=await send(request);
        if(response.status===400){
            const failure=await response.json().catch(()=>null);
            if(failure?.error?.param==='reasoning_effort'){
                if(failure.error.code==='unsupported_parameter'){
                    const {reasoning_effort,...fallback}=request;
                    response=await send(fallback);
                }else if(failure.error.code==='unsupported_value'&&request.reasoning_effort==='low'){
                    response=await send({...request,reasoning_effort:'none'});
                }
            }
        }
        if(!response.ok) throw Object.assign(new Error('OpenAI request failed'),{status:response.status});
        const data=await response.json();
        const choice=data.choices?.[0], message=choice?.message;
        if(!message) throw new Error('No OpenAI response');
        const functionCalls=(message.tool_calls||[]).filter(c=>c.type==='function').map(c=>{
            let args;try{args=JSON.parse(c.function.arguments);}catch{args=null;}
            return {name:c.function.name,args};
        });
        return {text:message.content||'',functionCalls,candidates:[{finishReason:choice.finish_reason}],usage:data.usage};
    };
}
module.exports={makeRequest,createOpenAIGenerate};
