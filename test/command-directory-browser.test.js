'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {chrome,launchBrowser}=require('./browser');
const {setTimeout:delay}=require('node:timers/promises');
const {createWeb}=require('../src/web');

test('live command search, copy and shared links work at phone and desktop widths', {skip:!chrome,timeout:30000}, async t=>{
    const definitions=[
        {name:'play',usage:'>play <título>',description:'Reproduce una pista',category:'Música',aliases:['p']},
        {name:'ticket',usage:'>ticket',description:'Indica dónde abrir tu ticket',category:'Tickets',aliases:[],private:true}
    ];
    const web=createWeb({definitions,slashDefinitions:definitions.map(d=>({name:d.name,options:[]})),
        client:{isReady:()=>false},env:{WEB_BASE_URL:'http://localhost'}});
    const {port}=await web.listen(0); t.after(()=>web.close());
    const {send,sessionId,evaluate}=await launchBrowser(t);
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
