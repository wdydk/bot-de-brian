'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p && fs.existsSync(p));
async function launchBrowser(t,respond) {
    const profile=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-browser-'));
    const child=spawn(chrome,['--headless','--no-sandbox','--disable-background-networking','--proxy-server=http://127.0.0.1:1','--disable-dev-shm-usage','--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],
        {stdio:['ignore','ignore','ignore','pipe','pipe']});
    const closed=once(child,'exit');
    t.after(async()=>{
        child.kill();
        await closed;
        // Renderer processes can finish writing their profiles after the browser exits.
        fs.rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
    });
    // Use a local pipe, so this test never exposes the browser debugger on the network.
    let id=0, buffer='';
    const requests=new Map(),errors=[];
    t.after(()=>assert.deepEqual(errors,[]));
    child.stdio[4].setEncoding('utf8').on('data',chunk=>{
        buffer+=chunk;
        let end;
        while((end=buffer.indexOf('\0'))>=0){
            const message=JSON.parse(buffer.slice(0,end)); buffer=buffer.slice(end+1);
            const request=requests.get(message.id);
            if(message.method==='Fetch.requestPaused') fulfill(message.params).catch(error=>errors.push(error));
            if(!request)continue;
            requests.delete(message.id);
            if(message.error) request.reject(Error(message.error.message));
            else request.resolve(message.result);
        }
    });
    child.once('exit',()=>{for(const request of requests.values())request.reject(Error('Chrome closed'));requests.clear();});
    function send(method,params={},sessionId){
        const message={id:++id,method,params,sessionId};
        return new Promise((resolve,reject)=>{
            requests.set(message.id,{resolve,reject});
            child.stdio[3].write(JSON.stringify(message)+'\0');
        });
    }
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
    async function evaluate(expression){
        const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true},sessionId);
        assert.ok(!result.exceptionDetails,result.exceptionDetails?.exception?.description);
        return result.result.value;
    }
    async function fulfill({requestId,request}) {
        const response=await respond(request);
        const responseHeaders=Array.from(response.headers,([name,value])=>({name,value}));
        const body=Buffer.from(await response.arrayBuffer()).toString('base64');
        await send('Fetch.fulfillRequest',{requestId,responseCode:response.status,responseHeaders,body},sessionId);
    }
    if(respond) await send('Fetch.enable',{},sessionId);
    return {send,sessionId,evaluate};
}
module.exports={chrome,launchBrowser};
