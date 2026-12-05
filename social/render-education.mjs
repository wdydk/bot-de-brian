import {writeFileSync,copyFileSync,mkdtempSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
// Original vector motion graphics and offline speech. No external media or paid API.
const dir=mkdtempSync(join(tmpdir(),'timmy-reel-'))
const run=(bin,args)=>execFileSync(bin,args,{stdio:'inherit'})
const colors={gold:'#ffce68',ink:'#121c31',stone:'#a8adb7'}
const scenes=[
 {eyebrow:'MISIÓN 01  /  EDUCACIÓN',title:['TODO EMPIEZA','DESDE ABAJO'],body:['Una base sólida sostiene','lo que construyes encima.'],voice:'Sensei, misión educativa. Una construcción sólida comienza por una buena cimentación.',mode:0,sec:6},
 {eyebrow:'01  /  ZAPATA',title:['REPARTIR','LAS CARGAS'],body:['La zapata distribuye','las cargas sobre el terreno.'],voice:'La zapata reparte las cargas de la estructura sobre una superficie mayor del terreno.',mode:1,sec:6},
 {eyebrow:'02  /  CIMIENTO',title:['CONECTAR','CON EL TERRENO'],body:['La cimentación transmite','las cargas de la estructura.'],voice:'La cimentación transmite las cargas de la estructura hacia el suelo.',mode:2,sec:6},
 {eyebrow:'03  /  SUELO',title:['UN TERRENO','ADECUADO'],body:['Cada terreno es distinto.','Se necesita un diseño profesional.'],voice:'El terreno debe ser adecuado. En la vida real, el diseño requiere un estudio y profesionales. Misión cumplida, sensei.',mode:3,sec:8}
]
function txt(x,y,text,size,fill='#fff',weight=700){return '<text x="'+x+'" y="'+y+'" font-family="DejaVu Sans" font-size="'+size+'" font-weight="'+weight+'" fill="'+fill+'">'+text+'</text>'}
function cube(x,y,w,h,top,left,right){return '<g stroke="#192434" stroke-width="1.8" stroke-linejoin="round"><path d="M'+x+' '+y+'l'+w+' -'+w/2+' '+w+' '+w/2+' -'+w+' '+w/2+'z" fill="'+top+'"/><path d="M'+x+' '+y+'l'+w+' '+w/2+'v'+h+'l-'+w+' -'+w/2+'z" fill="'+left+'"/><path d="M'+(x+w)+' '+(y+w/2)+'l'+w+' -'+w/2+'v'+h+'l-'+w+' '+w/2+'z" fill="'+right+'"/></g>'}
function landscape(){
 let a=''
 for(let j=0;j<8;j++)for(let i=0;i<10;i++){const x=-210+i*84+j*84,y=650+i*42-j*42;const grass=(i+j)%3;a+=cube(x,y,42,58,['#7c9c4f','#8fae58','#698c43'][grass],'#72503b','#513a30')}
 for(const [x,y] of [[20,310],[565,340],[608,440],[80,450]]){
  a+=cube(x,y,18,78,'#aa7d4a','#6c4730','#4d3529')
  for(let i=0;i<3;i++)for(let j=0;j<2;j++)a+=cube(x-43+i*31+j*31,y-35+i*15-j*15,25,30,'#6f9d49','#416a39','#305331')
 }
 return a
}
function presenter(){
 return '<g transform="translate(55 185) scale(1.55)" stroke-linejoin="round" stroke-linecap="round">'+
 '<path d="M12 274Q8 202 52 174L116 151 176 153Q235 181 247 275L218 342H10Z" fill="#263246" stroke="#111b2b" stroke-width="5"/>'+
 '<path d="M51 177l45 16-19 142H29zM167 166l-37 29 22 140h60l-22-140z" fill="#efac37" stroke="#9e651e" stroke-width="4"/>'+
 '<path d="M31 241l43 8m79-7 47-8M25 287l44 5m89-5 49-5" stroke="#f7db91" stroke-width="10"/>'+
 '<path d="M95 152v34l33 28 32-28v-40" fill="#d99e83" stroke="#172337" stroke-width="4"/>'+
 '<path d="M70 57Q120 26 174 59L178 116Q173 155 129 176 86 159 73 123Z" fill="#edbda1" stroke="#172337" stroke-width="4"/>'+
 '<path d="M67 104L53 63 70 35 95 20 159 20 190 53 183 111 160 68 145 96 132 67 105 100 109 66 83 108Z" fill="#223a66" stroke="#101b2c" stroke-width="4"/>'+
 '<path d="M62 70Q53 24 86 6L111-5h44q40 7 48 57l-6 20Q126 46 62 70Z" fill="#28579a" stroke="#152e53" stroke-width="5"/>'+
 '<path d="M111-5Q97 16 96 51M157 0q11 23 7 48" fill="none" stroke="#6491d0" stroke-width="4"/>'+
 '<path d="M56 65Q121 38 203 61l10 10q-78-16-158 5z" fill="#376ab2" stroke="#14294b" stroke-width="3"/>'+
 '<path d="M132 13l5 10 10 4-10 4-5 10-4-10-10-4 10-4z" fill="#ffd478"/>'+
 '<path d="M86 108l25 4m35 0 23-5" stroke="#1a273a" stroke-width="5"/>'+
 '<path d="M94 114h16m38 0h15" stroke="#fff" stroke-width="6"/>'+
 '<path d="M104 113v7m49-7v7" stroke="#335c92" stroke-width="5"/>'+
 '<path d="M119 143q12 9 27-3" stroke="#713e42" stroke-width="3" fill="none"/>'+
 '<path d="M216 249q-19-6-18-36l9-38 12-10 10 17 5 33 8-31 12 2-1 49-16 39" fill="#e8b29a" stroke="#18263b" stroke-width="4"/>'+
 '<path d="M16 273l-7 32 49 29 10-43" fill="#263246" stroke="#111b2b" stroke-width="4"/>'+
 '<rect x="36" y="218" width="36" height="25" rx="3" fill="#263246"/><path d="M53 222l3 6 6 2-6 2-3 6-2-6-6-2 6-2z" fill="#ffce68"/></g>'
}
function diagram(mode){
 let a='<g transform="translate(75 20)">'
 for(let j=0;j<5;j++)for(let i=0;i<6;i++){a+=cube(42+i*75+j*75-160,820+i*37.5-j*37.5,37.5,mode===3?73:45,mode===3?'#c39a5e':'#8b775b','#815c43','#563f35')}
 const blocks=[[0,0],[1,0],[2,0],[3,0],[0,1],[0,2],[0,3],[3,1],[3,2],[3,3],[1,3],[2,3]]
 for(const [i,j] of blocks)a+=cube(50+i*82+j*82-70,730+i*41-j*41,41,mode===1?28:55,mode===1?'#ffe09a':'#c3cbd4',mode===1?'#d6a74d':'#8797a9',mode===1?'#aa783c':'#657589')
 for(const [i,j] of [[0,0],[3,0],[0,3],[3,3]]){const x=50+i*82+j*82-70+30,y=700+i*41-j*41
  if(mode!==1)a+=cube(x,y,20,90,'#bfc7d4','#8f9dab','#627384')
  if(mode===2)a+='<path d="M'+(x+20)+' '+(y-53)+'v75m-12-58 24 0" stroke="#ffcf68" stroke-width="5" stroke-linecap="round"/>'
 }
 if(mode===1||mode===2){for(const x of [175,335,495])a+='<path d="M'+x+' 470v100l-12-18m12 18 12-18" fill="none" stroke="#ffce68" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>'}
 if(mode===3){a+='<path d="M60 850L280 960 560 820" stroke="#ffce68" stroke-width="6" fill="none" stroke-dasharray="10 10"/>'}
 return a+'</g>'
}
function art(scene,i){
 const hero=i===0
 return '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1280" viewBox="0 0 720 1280"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#112f56"/><stop offset=".55" stop-color="#5e91bf"/><stop offset="1" stop-color="#f5c084"/></linearGradient><linearGradient id="fade" x2="0" y2="1"><stop stop-color="#071221" stop-opacity=".1"/><stop offset="1" stop-color="#0b1220" stop-opacity=".95"/></linearGradient></defs><rect width="720" height="1280" fill="url(#sky)"/><circle cx="590" cy="310" r="70" fill="#ffe2a4" opacity=".8"/><g fill="#d6e5f2" opacity=".65"><path d="M0 165h130v-24h90v50H0z"/><path d="M440 252h90v-24h150v55H440z"/></g>'+landscape()+
 (hero?presenter():diagram(scene.mode))+
 '<rect y="935" width="720" height="345" fill="#101b2c"/><rect y="0" width="720" height="166" fill="#0e192b" opacity=".88"/><rect x="36" y="36" width="5" height="100" rx="2" fill="#ffce68"/>'+
 txt(55,67,'✦  TIMMY LAB',24,colors.gold)+txt(55,116,scene.eyebrow,23,'#e6eaf1',500)+
 (hero?'<g transform="translate(0 160) scale(.82)">'+diagram(2)+'</g>':'')+
 '<rect x="35" y="951" width="650" height="4" rx="2" fill="#ffce68"/>'+txt(36,1014,scene.title[0],43)+txt(36,1066,scene.title[1],43,colors.gold)+txt(36,1125,scene.body[0],28,'#e8edf6',500)+txt(36,1162,scene.body[1],25,'#e8edf6',500)+
 txt(36,1220,'ILUSTRACIÓN EDUCATIVA  •  '+String(i+1).padStart(2,'0')+'/04',18,'#91a5bc',500)+'</svg>'
}
try{
 const clips=[]
 for(let i=0;i<scenes.length;i++){
  const s=scenes[i],stem=join(dir,'s'+i)
  writeFileSync(stem+'.svg',art(s,i))
  run('rsvg-convert',['-o',stem+'.png',stem+'.svg'])
  if(i===0)copyFileSync(stem+'.png','education.png')
  run('espeak-ng',['-v','es','-s','168','-w',stem+'.wav',s.voice])
  // Gentle pan/zoom, independent narration and hard scene cuts.
  const frames=s.sec*24
  run('ffmpeg',['-v','error','-y','-i',stem+'.png','-i',stem+'.wav','-vf',"scale=1440:2560,zoompan=z='1.02+0.025*on/"+frames+"':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d="+frames+":s=720x1280:fps=24,format=yuv420p",'-af','apad','-t',String(s.sec),'-c:v','libx264','-preset','fast','-crf','22','-c:a','aac','-b:a','96k','-ar','44100','-ac','1','-movflags','+faststart',stem+'.mp4'])
  clips.push("file '"+stem+".mp4'")
 }
 writeFileSync(join(dir,'list.txt'),clips.join('\n'))
 run('ffmpeg',['-v','error','-y','-f','concat','-safe','0','-i',join(dir,'list.txt'),'-c','copy','-movflags','+faststart','education.mp4'])
}finally{rmSync(dir,{recursive:true,force:true})}
