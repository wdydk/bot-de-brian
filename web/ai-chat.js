'use strict';
(async()=>{
 const config=await fetch('/api/web-ai',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
 if(!config?.enabled)return;
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const toggle=el('button','twai-toggle');toggle.type='button';toggle.setAttribute('aria-label','Abrir Timmy AI');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','twai-panel');
 const avatar=el('img');avatar.src='/bot-avatar';avatar.alt='';avatar.width=40;avatar.height=40;toggle.append(avatar,el('span','','Pregúntale a Timmy'));
 const panel=el('section','twai-panel');panel.id='twai-panel';panel.hidden=true;panel.setAttribute('aria-label','Timmy AI');
 const head=el('header','twai-head');const brand=el('div');brand.append(el('strong','','Timmy AI'),el('small','','Asistente de ayuda · Solo lectura'));
 const close=el('button','twai-close','×');close.type='button';close.setAttribute('aria-label','Cerrar asistente');head.append(brand,close);
 const log=el('div','twai-log');log.setAttribute('role','log');log.setAttribute('aria-live','polite');
 function message(who,text){const node=el('div','twai-message '+(who==='user'?'twai-user':'twai-bot'));node.textContent=text;log.append(node);log.scrollTop=log.scrollHeight;return node;}
 message('assistant','¡Hola! Soy Timmy. Pregúntame qué puedo hacer, cómo funcionan los comandos o dónde configurar un módulo.');
 const shortcuts=el('div','twai-shortcuts');
 for(const q of ['¿Qué puedes hacer?','¿Cómo configuro tickets?','¿Dónde está la jerarquía?']){const b=el('button','',q);b.type='button';b.addEventListener('click',()=>{field.value=q;field.focus();});shortcuts.append(b);}
 const nav=el('nav','twai-links');nav.setAttribute('aria-label','Enlaces de ayuda');
 for(const [name,href] of [['Comandos','/commands'],['Guía','/guia'],['Soporte','/support'],['Mi panel','/servers']]){const a=el('a','',name);a.href=href;nav.append(a);}
 const form=el('form','twai-form');const field=el('textarea');field.rows=2;field.maxLength=800;field.placeholder='Escribe tu pregunta…';field.setAttribute('aria-label','Pregunta para Timmy');field.required=true;
 const send=el('button','twai-send','Enviar');send.type='submit';form.append(field,send);
 const info=el('p','twai-info','Tu pregunta y los últimos mensajes se envían a OpenAI. No compartas claves ni datos privados.');
 panel.append(head,log,shortcuts,nav,form,info);document.body.append(panel,toggle);
 const show=open=>{panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));if(open)field.focus();else toggle.focus();};
 toggle.addEventListener('click',()=>show(panel.hidden));close.addEventListener('click',()=>show(false));panel.addEventListener('keydown',e=>{if(e.key==='Escape')show(false);});
 let history=[],busy=false;
 form.addEventListener('submit',async e=>{
  e.preventDefault();const question=field.value.trim();if(!question||busy)return;
  busy=true;send.disabled=true;field.value='';message('user',question);const pending=message('assistant','Timmy está pensando…');
  try{
   const r=await fetch('/api/web-ai',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({question,history}),signal:AbortSignal.timeout(25000)});
   const data=await r.json();if(!r.ok||typeof data.answer!=='string')throw Error(data.message||'El asistente no está disponible.');
   pending.textContent=data.answer;history=[...history,{role:'user',text:question},{role:'assistant',text:data.answer.slice(0,1200)}].slice(-4);
  }catch(error){pending.textContent=error.name==='TimeoutError'?'La consulta tardó demasiado. Intenta de nuevo.':error.message||'No pude responder.';}
  finally{busy=false;send.disabled=false;log.scrollTop=log.scrollHeight;if(!panel.hidden)field.focus();}
 });
})();