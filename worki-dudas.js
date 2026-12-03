/* Buzón Workí: la autorización efectiva está en las políticas RLS de Supabase. */
(function(){
  'use strict';
  async function credentials(){
    const {session,user}=await chrome.storage.local.get(['session','user']);
    if(!session?.access_token || !user?.id) throw new Error('Inicia sesión en Agenda Staff.');
    return {token:session.access_token,id:user.id};
  }
  async function request(path, options={}){
    const {token}=await credentials();
    const res=await fetch(SUPABASE_URL+'/rest/v1/'+path,{...options,headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json',...(options.headers||{})}});
    return res;
  }
  async function isAdmin(){
    const res=await request('worki_dudas_admins?select=user_id&limit=1');
    return res.ok && (await res.json()).length===1;
  }
  async function submit(question,id){
    const q=String(question||'').trim();
    if(q.length<3||q.length>500) throw new Error('La pregunta debe tener entre 3 y 500 caracteres.');
    if(/\b\d{8}[A-Z]\b|\b[XYZ]\d{7}[A-Z]\b|\b\d{9}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(q)) throw new Error('Elimina los datos personales antes de enviar la duda.');
    const res=await request('worki_dudas',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({id,question:q})});
    if(res.status===409){const body=await res.json().catch(()=>({})); if(body.code==='23505')return;}
    if(!res.ok)throw new Error('No se pudo enviar la duda. Comprueba tu conexión y sesión.');
  }
  async function list(){
    if(!(await isAdmin()))throw new Error('Acceso restringido.');
    const all=[];
    for(let offset=0;;offset+=500){
      const res=await request('worki_dudas?select=id,question,status,created_at&order=created_at.desc,id.asc&limit=500&offset='+offset);
      if(!res.ok)throw new Error('No se pudieron consultar las dudas.');
      const rows=await res.json(); all.push(...rows); if(rows.length<500)return all;
    }
  }
  async function setStatus(ids,status){
    if(!(await isAdmin()))throw new Error('Acceso restringido.');
    if(!['pendiente','en_desarrollo','resuelta'].includes(status)||!ids.length||ids.some(id=>!(/^[0-9a-f-]{36}$/i.test(id))))throw new Error('Estado no válido.');
    for(let i=0;i<ids.length;i+=100){
      const res=await request('worki_dudas?id=in.('+ids.slice(i,i+100).join(',')+')',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({status})});
      if(!res.ok || (await res.json()).length!==ids.slice(i,i+100).length)throw new Error('No se pudieron actualizar todas las dudas.');
    }
  }
  window.WorkiDudas=Object.freeze({isAdmin,submit,list,setStatus});
})();
