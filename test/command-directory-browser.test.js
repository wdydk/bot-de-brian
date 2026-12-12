'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const {createWeb}=require('../src/web');

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p && fs.existsSync(p));
test('live command search, copy and shared links work at phone and desktop widths', {skip:!chrome,timeout:30000}, async t=>{
    const profile=fs.mkdtempSync(path.join(os.tmpdir(),'timmy-browser-'));
    const child=spawn(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-pipe','--user-data-dir='+profile,'about:blank'],
        {stdio:['ignore','ignore','ignore','pipe','pipe']});
    const closed=once(child,'exit');
    t.after(async()=>{child.kill();await closed;fs.rmSync(profile,{recursive:true,force:true});});
    // Use a local pipe, so this test never exposes the browser debugger on the network.
    let id=0, buffer='';
    const requests=new Map();
    child.stdio[4].setEncoding('utf8').on('data',chunk=>{
        buffer+=chunk;
        let end;
        while((end=buffer.indexOf('\0'))>=0){
            const message=JSON.parse(buffer.slice(0,end)); buffer=buffer.slice(end+1);
            const request=requests.get(message.id);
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
    const definitions=[
        {name:'play',usage:'>play <título>',description:'Reproduce una pista',category:'Música',aliases:['p']},
        {name:'ticket',usage:'>ticket',description:'Indica dónde abrir tu ticket',category:'Tickets',aliases:[],private:true}
    ];
    const web=createWeb({definitions,slashDefinitions:definitions.map(d=>({name:d.name,options:[]})),
        client:{isReady:()=>false},env:{WEB_BASE_URL:'http://localhost'}});
    const {port}=await web.listen(0); t.after(()=>web.close());
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true});
    async function evaluate(expression){
        const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true},sessionId);
        assert.ok(!result.exceptionDetails,result.exceptionDetails?.exception?.description);
        return result.result.value;
    }
    async function open(url){
        await send('Page.navigate',{url},sessionId);
        for(let i=0;i<100;i++){
            if(await evaluate('location.href === '+JSON.stringify(url)+' && document.readyState === "complete" && !!document.querySelector(".tm-dir-form")'))return;
            await delay(50);
        }
        assert.fail('The command directory did not load');
    }
    const base='http://127.0.0.1:'+port+'/commands';
    await open(base);
    for(const width of [390,1280]){
        await send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:1,mobile:width===390},sessionId);
        assert.equal(await evaluate('innerWidth'),width);
        assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth+1'));
        assert.equal(await evaluate("document.querySelector('.tm-dir-examples a').getAttribute('href')"),'/commands?cmd=play#cmd-play');
        assert.deepEqual(await evaluate("(()=>{const f=document.querySelector('.tm-dir-form');f.elements.q.value='¿Cómo pongo música?';f.elements.q.dispatchEvent(new Event('input',{bubbles:true}));return [document.querySelector('.tm-dir-answer code').textContent,document.querySelectorAll('.tm-dir-card:not([hidden])').length,new URL(location).searchParams.get('q')];})()"),
            ['>play <título>',1,'¿Cómo pongo música?']);
        assert.equal(await evaluate("(()=>{const f=document.querySelector('.tm-dir-form');f.elements.categoria.value='Tickets';f.elements.categoria.dispatchEvent(new Event('change'));return !document.querySelector('.tm-dir-empty').hidden;})()"),true);
        await open(base+'?q=%2Cp');
        assert.equal(await evaluate("document.querySelector('.tm-dir-card:not([hidden]) h3').textContent"),'>play');
        const copied=await evaluate("(async()=>{let copied;Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{copied=value;}}});document.querySelector('#cmd-play [data-copy]').click();await Promise.resolve();return [copied,document.getElementById('toast').hidden];})()");
        assert.deepEqual(copied,['>play <título>',false]);
        assert.equal(await evaluate("document.querySelector('.tm-dir-answer [data-copy]').dataset.copy"),'>play <título>');
        assert.equal(await evaluate("document.querySelector('.tm-dir-answer [data-answer-details]').href"),base+'?cmd=play#cmd-play');
        assert.equal(await evaluate("(()=>{const f=document.querySelector('.tm-dir-form');f.elements.q.value='desconocido';f.elements.q.dispatchEvent(new Event('input',{bubbles:true}));return document.querySelector('.tm-dir-answer [data-copy]').hidden;})()"),true);
        await open(base+'?cmd=play#cmd-play');
        assert.deepEqual(await evaluate("(()=>{const card=document.querySelector('#cmd-play');const details=card.querySelector('details');return [details.open,details.querySelector('code').textContent, details.querySelector('[data-copy]').dataset.copy,document.querySelectorAll('.tm-dir-card:not([hidden])').length];})()"),
            [true,'/play','>play Blinding Lights The Weeknd',1]);
        await open(base);
    }
});
