/* Notas Staff: notas compartidas del equipo (Guardia). Permisos en las políticas RLS de Supabase. */
(function(){
  'use strict';
  const MAX=500, DAYS=7;
  async function credentials(){
    const {session,user}=await chrome.storage.local.get(['session','user']);
    if(!session?.access_token || !user?.id) throw new Error('Inicia sesión en Agenda Staff.');
    return {token:session.access_token,user};
  }
  async function request(path, options={}){
    const {token}=await credentials();
    return fetch(SUPABASE_URL+'/rest/v1/'+path,{...options,headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json',...(options.headers||{})}});
  }
  const isImportant=t=>/^\s*importante\s*:/i.test(String(t||''));
  const expired=n=>!isImportant(n.texto) && Date.now()-new Date(n.created_at).getTime()>DAYS*864e5;
  const validId=id=>/^[0-9a-f-]{36}$/i.test(String(id));
  async function list(){
    const res=await request('notas_staff?select=id,autor,texto,hecho,hecho_por,created_at&order=created_at.desc&limit=200');
    if(!res.ok) throw new Error('No se pudieron cargar las Notas Staff.');
    const rows=(await res.json()).filter(n=>!expired(n));
    // Importantes primero, luego pendientes, luego tachadas; dentro, las más nuevas arriba.
    return rows.sort((a,b)=>(isImportant(b.texto)-isImportant(a.texto))||(a.hecho-b.hecho)||(new Date(b.created_at)-new Date(a.created_at)));
  }
  async function purge(){
    const cutoff=new Date(Date.now()-DAYS*864e5).toISOString();
    await request('notas_staff?importante=eq.false&created_at=lt.'+encodeURIComponent(cutoff),{method:'DELETE'}).catch(()=>{});
  }
  async function add(texto){
    const t=String(texto||'').trim();
    if(!t) throw new Error('Escribe la nota antes de añadirla.');
    if(t.length>MAX) throw new Error('La nota puede tener como máximo '+MAX+' caracteres.');
    if(/\b\d{8}[A-Z]\b|\b[XYZ]\d{7}[A-Z]\b/i.test(t)) throw new Error('No incluyas DNI ni NIE en las notas.');
    const {user}=await credentials();
    const autor=String(user.name||user.user_metadata?.name||user.email||'').slice(0,120);
    const res=await request('notas_staff',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({texto:t,autor})});
    if(!res.ok) throw new Error('No se pudo guardar la nota. Comprueba tu conexión y sesión.');
  }
  async function setDone(id,hecho){
    if(!validId(id)) throw new Error('Nota no válida.');
    const {user}=await credentials();
    const hecho_por=hecho?String(user.name||user.email||'').slice(0,120):null;
    const res=await request('notas_staff?id=eq.'+id,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({hecho:!!hecho,hecho_por})});
    if(!res.ok) throw new Error('No se pudo actualizar la nota.');
  }
  async function remove(id){
    if(!validId(id)) throw new Error('Nota no válida.');
    const res=await request('notas_staff?id=eq.'+id,{method:'DELETE'});
    if(!res.ok) throw new Error('No se pudo borrar la nota.');
  }
  window.NotasStaff=Object.freeze({list,add,setDone,remove,purge,isImportant,MAX});
})();
