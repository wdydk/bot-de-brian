'use strict';
(async()=>{
 const config=await fetch('/api/web-ai',{credentials:'same-origin',cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
 if(!config?.enabled)return;
 const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
 const toggle=el('button','twai-toggle');toggle.type='button';toggle.setAttribute('aria-label','Abrir Timmy AI');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','twai-panel');
 const avatar=el('img');avatar.src='/bot-avatar';avatar.alt='';avatar.width=40;avatar.height=40;toggle.append(avatar,el('span','','Pregúntale a Timmy'));
 const panel=el('section','twai-panel');panel.id='twai-panel';panel.hidden=true;panel.setAttribute('aria-label','Timmy AI');
 const head=el('header','twai-head');const brand=el('div','twai-brand');const logo=el('img');logo.src='/bot-avatar';logo.alt='';const identity=el('div');identity.append(el('strong','','Timmy AI'),el('small','','Asistente de ayuda y configuración'));brand.append(logo,identity);
 const close=el('button','twai-close','×');close.type='button';close.setAttribute('aria-label','Cerrar asistente');const controls=el('div','twai-head-controls');const expand=el('button','twai-expand','⤢');expand.type='button';expand.setAttribute('aria-label','Ampliar chat');expand.setAttribute('aria-pressed','false');expand.addEventListener('click',()=>{const wide=panel.classList.toggle('twai-expanded');expand.setAttribute('aria-pressed',String(wide));expand.setAttribute('aria-label',wide?'Reducir chat':'Ampliar chat');});controls.append(expand,close);head.append(brand,controls);
 const log=el('div','twai-log');log.setAttribute('role','log');log.setAttribute('aria-live','polite');
 function message(who,text){const node=el('div','twai-message '+(who==='user'?'twai-user':'twai-bot'));node.textContent=text;log.append(node);log.scrollTop=log.scrollHeight;return node;}
 message('assistant','¡Hola! Soy Timmy. Puedo guiarte paso a paso y, en tu panel de servidor, ayudarte a crear canales privados o publicar tickets con tu autorización.');
 const shortcuts=el('div','twai-shortcuts');
 for(const q of ['¿Qué puedes hacer?','¿Cómo configuro tickets?','¿Dónde está la jerarquía?']){const b=el('button','',q);b.type='button';b.addEventListener('click',()=>{field.value=q;field.focus();});shortcuts.append(b);}
 const nav=el('nav','twai-links');nav.setAttribute('aria-label','Enlaces de ayuda');
 for(const [name,href] of [['Comandos','/commands'],['Guía','/guia'],['Soporte','/support'],['Mi panel','/servers']]){const a=el('a','',name);a.href=href;nav.append(a);}
 const guild=location.pathname.match(/^\/servers\/(\d{17,20})(?:\/|$)/)?.[1];
 let actionBusy=false;
 async function actionRequest(body,csrf){
  const r=await fetch('/api/web-ai/actions'+(body?'':'?guild='+encodeURIComponent(guild)),{credentials:'same-origin',...(body?{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','X-CSRF-Token':csrf},body:JSON.stringify({...body,guild})}:{headers:{Accept:'application/json'}})});
  const d=await r.json();if(!r.ok)throw Error(d.message||'No pude comprobar el acceso.');return d;
 }
 function actionLink(kind,target){
  const btn=el('button','twai-action',kind==='channel'?'Crear canal privado':'Publicar / editar panel de tickets');btn.type='button';target.append(btn);
  btn.addEventListener('click',()=>openAction(kind));
 }
 async function openAction(kind){
  if(actionBusy)return;
  if(!guild){const m=message('assistant','Para ayudarte a realizar esta acción, inicia sesión con Discord y abre el servidor que administras.');const a=el('a','twai-action','Elegir mi servidor');a.href='/servers';m.append(document.createElement('br'),a);return;}
  actionBusy=true;const m=message('assistant','Comprobando permisos y opciones del servidor…');
  try{
   const opts=await actionRequest();
   m.textContent='Servidor: '+opts.guild;
   if(kind==='ticket'&&!opts.ticketReady){m.append(el('p','','Antes de publicar, configura la categoría y el rol de soporte en Discord con /setup → Tickets. Después vuelve aquí.'));const a=el('a','twai-action','Abrir guía de tickets');a.href='/guia#bienvenidas';m.append(a);return;}
   const fields=el('div','twai-action-fields');
   const addField=(label,node)=>{const wrap=el('label','',label);wrap.append(node);fields.append(wrap);return node;};
   const select=(entries)=>{const s=el('select');for(const [v,n] of entries){const o=el('option','',n);o.value=v;s.append(o);}return s;};
   let name,access,role,channel;
   if(kind==='channel'){
    name=addField('Nombre del canal',el('input'));name.maxLength=100;name.placeholder='admin-chat';
    access=addField('Quién puede acceder',select([['admins','Dueño y administradores'],['members','Rol de miembros']]));
    role=addField('Rol de miembros',select([['','Selecciona un rol'],...opts.roles.map(r=>[r.id,r.name])]));
    const sync=()=>{role.parentElement.hidden=access.value!=='members';};access.addEventListener('change',sync);sync();
   }else channel=addField('Canal de publicación',select([['','Selecciona un canal'],...opts.channels.map(c=>[c.id,'#'+c.name])]));
   const preview=el('button','twai-action','Revisar acción');preview.type='button';fields.append(preview);m.append(fields);
   preview.addEventListener('click',async()=>{
    if(actionBusy)return;actionBusy=true;preview.disabled=true;
    try{
     const draft=await actionRequest({op:'prepare',kind,name:name?.value,access:access?.value,role:role?.value,channel:channel?.value},opts.csrf);
     const review=message('assistant',draft.summary);
     const yes=el('button','twai-action','Confirmar y ejecutar'),no=el('button','twai-action','Cancelar');yes.type=no.type='button';review.append(document.createElement('br'),yes,no);
     no.addEventListener('click',()=>{yes.disabled=no.disabled=true;review.append(el('p','','Cancelado.'));});
     yes.addEventListener('click',async()=>{if(actionBusy)return;yes.disabled=no.disabled=true;actionBusy=true;try{const result=await actionRequest({op:'confirm',token:draft.token},opts.csrf);const done=message('assistant',result.answer);if(result.url&&/^https:\/\/discord\.com\/channels\/\d+\/\d+(?:\/\d+)?$/.test(result.url)){const link=el('a','twai-action','Abrir en Discord');link.href=result.url;done.append(document.createElement('br'),link);}}catch(e){message('assistant',e.message);}finally{actionBusy=false;}});
    }catch(e){message('assistant',e.message);}finally{actionBusy=false;preview.disabled=false;log.scrollTop=log.scrollHeight;}
   });
  }catch(e){m.textContent=e.message;}finally{actionBusy=false;log.scrollTop=log.scrollHeight;}
 }
 actionLink('channel',shortcuts);actionLink('ticket',shortcuts);
 const form=el('form','twai-form');const field=el('textarea');field.rows=2;field.maxLength=800;field.placeholder='Escribe tu pregunta…';field.setAttribute('aria-label','Pregunta para Timmy');field.required=true;
 const send=el('button','twai-send','Enviar');send.type='submit';form.append(field,send);
 const info=el('p','twai-info','Tu pregunta y los últimos mensajes se envían a OpenAI. No compartas claves ni datos privados.');
 panel.append(head,log,shortcuts,nav,form,info);document.body.append(panel,toggle);
 const show=open=>{panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));if(open){if(matchMedia('(min-width: 601px)').matches)field.focus();else close.focus({preventScroll:true});}else toggle.focus();};
 toggle.addEventListener('click',()=>show(panel.hidden));close.addEventListener('click',()=>show(false));panel.addEventListener('keydown',e=>{if(e.key==='Escape')show(false);});
 let history=[],busy=false;
 form.addEventListener('submit',async e=>{
  e.preventDefault();const question=field.value.trim();if(!question||busy)return;
  busy=true;send.disabled=true;field.value='';message('user',question);const pending=message('assistant','Timmy está pensando…');
  try{
   const r=await fetch('/api/web-ai',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({question,history}),signal:AbortSignal.timeout(25000)});
   const data=await r.json();if(!r.ok||typeof data.answer!=='string')throw Error(data.message||'El asistente no está disponible.');
   pending.textContent=data.answer.replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\x60([^\x60]+)\x60/g,'$1');if(['channel','ticket'].includes(data.action)){pending.append(document.createElement('br'));actionLink(data.action,pending);}history=[...history,{role:'user',text:question},{role:'assistant',text:data.answer.slice(0,1200)}].slice(-4);
  }catch(error){pending.textContent=error.name==='TimeoutError'?'La consulta tardó demasiado. Intenta de nuevo.':error.message||'No pude responder.';}
  finally{busy=false;send.disabled=false;log.scrollTop=log.scrollHeight;if(!panel.hidden)field.focus();}
 });
})();