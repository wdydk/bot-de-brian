'use strict';
const {DatabaseSync}=require('node:sqlite');
const {createHmac,randomBytes}=require('node:crypto');
const path=require('node:path');
const {ChannelType,MessageType}=require('discord.js');
const {P}=require('./permissions');
const DAY=86400000,day=ts=>new Date(ts).toISOString().slice(0,10);
const id=s=>typeof s==='string'&&/^\d{17,20}$/u.test(s);
class Analytics{
 constructor(store,clock=Date.now){this.store=store;this.clock=clock;this.lastPrune='';}
 open(){
  if(this.db)return this.db;
  const db=new DatabaseSync(path.join(this.store.directory,'timmy-analytics.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS messages (guild TEXT NOT NULL,day TEXT NOT NULL,channel TEXT NOT NULL,total INTEGER NOT NULL,PRIMARY KEY(guild,day,channel)); CREATE TABLE IF NOT EXISTS active (guild TEXT NOT NULL,day TEXT NOT NULL,member TEXT NOT NULL,PRIMARY KEY(guild,day,member)); CREATE INDEX IF NOT EXISTS message_retention ON messages(day); CREATE INDEX IF NOT EXISTS active_retention ON active(day)');
  db.prepare('INSERT OR IGNORE INTO metadata VALUES(?,?)').run('salt',randomBytes(32).toString('hex'));
  this.secret=db.prepare('SELECT value FROM metadata WHERE key=?').get('salt').value;
  this.db=db;return db;
 }
 prune(now=this.clock()){
  const today=day(now);if(today===this.lastPrune)return;
  const db=this.open(),cut=day(now-29*DAY);
  db.prepare('DELETE FROM messages WHERE day<?').run(cut);
  db.prepare('DELETE FROM active WHERE day<?').run(cut);
  this.lastPrune=today;
 }
 start(){
  if(this.timer)return;
  this.timer=setInterval(()=>{try{this.prune();}catch(e){console.warn('[ANALYTICS]',e.code||e.name);}},60*60000);
  this.timer.unref?.();
 }
 close(){clearInterval(this.timer);this.timer=null;if(this.db){this.db.close();this.db=null;}}
 record(message){
  const {guild,channel,author}=message;
  if(!id(guild?.id)||!id(channel?.id)||!id(author?.id)||author.bot||message.webhookId||message.system||![undefined,MessageType.Default,MessageType.Reply].includes(message.type)||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(channel.type))return false;
  if(!this.store.guild(guild.id).analytics?.enabled||!channel.permissionsFor?.(guild.roles.everyone)?.has(P.ViewChannel))return false;
  const now=this.clock();this.prune(now);
  const db=this.open(),date=day(now),member=createHmac('sha256',this.secret).update(guild.id+':'+author.id).digest('hex');
  db.exec('BEGIN IMMEDIATE');
  try{
   db.prepare('INSERT INTO messages VALUES(?,?,?,1) ON CONFLICT(guild,day,channel) DO UPDATE SET total=total+1').run(guild.id,date,channel.id);
   db.prepare('INSERT OR IGNORE INTO active VALUES(?,?,?)').run(guild.id,date,member);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  return true;
 }
 clear(guildId){
  const db=this.open();db.exec('BEGIN IMMEDIATE');
  try{db.prepare('DELETE FROM messages WHERE guild=?').run(guildId);db.prepare('DELETE FROM active WHERE guild=?').run(guildId);db.exec('COMMIT');}
  catch(e){db.exec('ROLLBACK');throw e;}
 }
 summary(guildId,days=7){
  days=days===30?30:7;
  const now=this.clock(),start=day(now-(days-1)*DAY),end=day(now);this.prune(now);
  const db=this.open(),totals=db.prepare('SELECT day,SUM(total) AS count FROM messages WHERE guild=? AND day BETWEEN ? AND ? GROUP BY day').all(guildId,start,end);
  const byDay=new Map(totals.map(x=>[x.day,x.count]));
  const series=Array.from({length:days},(_,i)=>{const date=day(now-(days-1-i)*DAY);return {day:date,count:byDay.get(date)||0};});
  const active=db.prepare('SELECT COUNT(DISTINCT member) AS count FROM active WHERE guild=? AND day BETWEEN ? AND ?').get(guildId,start,end).count;
  const channels=db.prepare('SELECT channel,SUM(total) AS count FROM messages WHERE guild=? AND day BETWEEN ? AND ? GROUP BY channel ORDER BY count DESC,channel LIMIT 10').all(guildId,start,end);
  return {days,series,active,channels,total:series.reduce((sum,x)=>sum+x.count,0)};
 }
}
module.exports={Analytics};
