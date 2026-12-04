'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {nextEffects,lavaFilters,ffmpegFilters}=require('../src/music-effects');
test('bass and slowed are independent, composable and resettable',()=>{
 const bass=nextEffects(undefined,'bass','on'),both=nextEffects(bass,'slowed','on');
 assert.deepEqual(both,{bass:6,slowed:.85});
 assert.equal(lavaFilters(both).timescale.rate,.85);
 assert.ok(lavaFilters(both).equalizer[0].gain>0);
 assert.ok(lavaFilters(both).volume<1);
 assert.match(ffmpegFilters(both)[1],/bass=f=90:g=6.*asetrate=40800/);
 assert.deepEqual(nextEffects(both,'bass','off'),{bass:0,slowed:.85});
 assert.deepEqual(ffmpegFilters({bass:0,slowed:1}),[]);
 assert.throws(()=>nextEffects(both,'bass','99'));
 assert.throws(()=>nextEffects(both,'slowed','NaN'));
});
