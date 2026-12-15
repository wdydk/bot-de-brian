'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {settingsView, saveSettings} = require('../src/dashboard');
const {renameCustom} = require('../src/custom-commands');

function fixture() {
    const guild={id:'g',ownerId:'u',name:'Pruebas'};
    const member={id:guild.ownerId};
    const cfg={prefix:'>',custom:{tsb:'Hola',otro:'Otra respuesta'},customActions:{phase:{type:'timeout',minutes:8}}};
    const store={guild:()=>cfg,patchGuild:(_,patch)=>Object.assign(cfg,patch)};
    function edit(name) {
        const html=settingsView({guild,cfg,session:{user:member,csrf:'x'},section:'custom',url:new URL('https://example.org/?comando='+name)});
        const hidden=field=>html.match(new RegExp('name="'+field+'" value="([^"]*)"'))?.[1];
        assert.equal(hidden('original'),name);
        return {section:'custom',revision:hidden('revision'),original:name,name,type:'text',copy:cfg.custom[name]};
    }
    const save = values => saveSettings({guild,member,store,definitions:[{name:'help',aliases:['ayuda']}],form:new URLSearchParams(values)});
    return {store,cfg,edit,save};
}

test('el panel renombra entradas antiguas sin duplicarlas ni sobrescribir el destino',async()=>{
    const {cfg,edit,save}=fixture();
    const previous=edit('tsb');
    for(const name of ['help','ayuda','tsb','ticketextra','filtros','__proto__']) {
        await assert.rejects(save({...previous,name}),/reservado/);
    }
    await assert.rejects(save({...previous,name:'otro'}),/ocupado/);
    assert.equal(cfg.custom.tsb,'Hola');
    assert.equal(cfg.custom.otro,'Otra respuesta');
    await save({...previous,name:'Mi_saludo'});
    assert.deepEqual(cfg.custom,{mi_saludo:'Hola',otro:'Otra respuesta'});
    await assert.rejects(save({...previous,name:'nuevo'}),/Recarga/);
    await save({...edit('phase'),remove:'on'});
    assert.deepEqual(cfg.customActions,{});
});

test('renombrar al alcanzar el máximo es atómico y conserva las acciones si falla el guardado',()=>{
    const {cfg,store}=fixture();
    for(let i=0;i<47;i++)cfg.custom['a'+i]='ok';
    const before=structuredClone(cfg);
    assert.throws(()=>renameCustom({...store,patchGuild(){throw new Error('sin espacio');}},'g','phase','sancion'),/sin espacio/);
    assert.deepEqual(cfg,before);
    renameCustom(store,'g','phase','sancion');
    assert.deepEqual(cfg.customActions,{sancion:{type:'timeout',minutes:8}});
    assert.deepEqual(cfg.custom,before.custom);
});
