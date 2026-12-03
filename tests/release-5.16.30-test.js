const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p,'utf8');
const manifest = JSON.parse(read('manifest.json'));
assert.equal(manifest.version,'5.16.30');
const scripts=read('sidepanel.html');
assert.ok(scripts.indexOf('src="worki-dudas.js"') < scripts.indexOf('src="worki-profesor.js"'));
assert.ok(scripts.includes('src="worki-dudas.js"'));
assert.ok(read('worki-monedas.js').includes('CHAMPIONSHIP_ENABLED = false'));
const core=read('worki-core.js');
assert.equal(new Set(core.match(/https:\/\/drive.google.com\/file\/d\/[^']+/g)).size,6);
assert.ok(!read('pdf-editor-full.js').includes("chrome.tabs.create({ url: chrome.runtime.getURL('clearcut/dist/index.html') })"));
for(const id of ['btnApplyWhiteBg','whiteBgOutput','whiteBgAIProgress'])assert.ok(read('pdf-editor-full.html').includes('id="'+id+'"'));
const frames=JSON.parse(read('mascota-evora/frames.json'));
for(const a of Object.values(frames.anims))for(const f of a)assert.ok(fs.existsSync('mascota-evora/sprites/'+f+'.webp'));
console.log('Release 5.16.30: source integration checks passed');

const panel=read('sidepanel.js');
assert.ok(!panel.includes("id:'worki-duda-'+q.id"));
assert.ok(panel.includes("refreshWorkiTasks"));
assert.ok(panel.includes("await window.WorkiDudas.isAdmin()"));
assert.ok(panel.includes("q.status==='pendiente'||q.status==='en_desarrollo'"));
assert.ok(read('sidepanel.html').includes('id="workiTasks"'));
assert.ok(!read('worki-profesor.js').includes('data-wkp="questions"'));
assert.ok(read('worki-profesor.js').includes('WorkiDudas.submit'));
assert.ok(panel.includes("window.WorkiDudas.setStatus"));
assert.ok(read('sidepanel.html').includes('class="btn-add-label"'));
assert.ok(read('sidepanel.css').includes('.btn-add-label{display:none;}'));
console.log('Private undated tasks and responsive add button verified');

assert.ok(read('sidepanel.css').includes('width: 18px; height: 18px;'));

global.window={};
require('../worki-core.js');
const W=window.Worki;
const all=[...W.LESSONS,...W.SUBLESSONS];
const fotos=all.find(l=>l.id==='fondo');
assert.equal(fotos.title,'Modificar Fotos');
assert.deepEqual(fotos.parts,['fondo-blanco','fondo-ia']);
const html=read('pdf-editor-full.html');
for(const id of fotos.parts){
  const l=all.find(x=>x.id===id);
  assert.ok(l&&l.parent==='fondo'&&l.steps.length>=5);
  for(const s of l.steps){assert.ok(s.on);for(const sel of String(s.sel||'').split(',').map(x=>x.trim()).filter(Boolean)){const m=sel.match(/^#([\w-]+)$/);if(m)assert.ok(html.includes('id="'+m[1]+'"'),sel);}}
}
assert.ok(html.includes('id="btnOpenAICutout"')&&html.includes('id="btnWhiteBgTraditional"'));
console.log('Worki Modificar Fotos lesson (fondo blanco + ClearCut IA) verified');

const vac=all.find(l=>l.id==='vacaciones');
assert.ok(vac.svg&&vac.svg.includes('stroke="currentColor"'));
assert.ok(W.iconHtml(vac).startsWith('<svg'));
assert.ok(read('worki-profesor.js').includes('W.iconHtml(l)')&&read('worki-guia.js').includes('W.iconHtml(lesson)'));
assert.ok(read('worki-core.css').includes('.wk-svg-icon'));
console.log('Worki monochrome palm icon for vacations verified');

const side=read('sidepanel.html');
assert.ok(side.includes('id="notasStaff"')&&side.includes('>Notas Staff<'));
assert.ok(side.indexOf('id="workiTasks"')<side.indexOf('id="notasStaff"')&&side.indexOf('id="notasStaff"')<side.indexOf('id="daysList"'));
assert.ok(side.includes('src="notas-staff.js"'));
const notas=read('notas-staff.js');
assert.ok(notas.includes("notas_staff?")&&notas.includes('IMPORTANTE'.toLowerCase())&&notas.includes('DAYS=7'));
assert.ok(read('supabase/notas_staff.sql').includes('enable row level security'));
assert.ok(panel.includes('refreshNotasStaff(loadingUserId, true)')&&panel.includes('clearNotasStaff();'));
const wf=read('.github/workflows/release-v5.16.9.yml');
assert.ok(wf.includes('node --check notas-staff.js')&&wf.includes('worki-dudas.js notas-staff.js'));
assert.ok(read('sidepanel.css').includes('.main-screen > .header > button.btn-add{width:76px;max-width:none;}'));
const prof=read('worki-profesor.js');
assert.ok(prof.includes("¡WOW, eres muy crack! 🎉")&&prof.includes("data-wkp=\"diploma-show\"")&&prof.includes('let diplomaOpen = false;'));
console.log('Notas Staff, diploma escondido y botón Añadir verified');

const bg=read('background.js');
assert.ok(JSON.parse(read('manifest.json')).permissions.includes('alarms'));
assert.ok(bg.includes("NOTAS_STAFF_HOUR = 18")&&bg.includes("NOTAS_STAFF_MINUTE = 30")&&bg.includes('chrome.alarms.onAlarm.addListener'));
assert.ok(bg.includes('maybeShowNotasStaffReminder')&&panel.includes("NOTAS_STAFF_REMINDER"));
console.log('Notas Staff 18:30 reminder verified');

assert.ok(prof.includes("{ id: 'agenda', icon: '📅', title: 'Agenda Staff'")&&prof.includes("{ id: 'erp', icon: '🏢', title: 'ERP'"));
assert.ok(prof.includes("data-wkp=\"subject\"")&&prof.includes('const doneCount = () => progress.done.filter(id => W.LESSONS.some(l => l.id === id)).length;'));
console.log('Worki materias Agenda Staff + ERP verified');
