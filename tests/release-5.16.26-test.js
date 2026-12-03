const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = p => fs.readFileSync(p,'utf8');
const manifest = JSON.parse(read('manifest.json'));
assert.equal(manifest.version,'5.16.26');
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
console.log('Release 5.16.26: source integration checks passed');

const panel=read('sidepanel.js');
assert.ok(panel.includes("id:'worki-duda-'+q.id"));
assert.ok(panel.includes("window.WorkiDudas.setStatus"));
assert.ok(read('sidepanel.html').includes('class="btn-add-label"'));
assert.ok(read('sidepanel.css').includes('.btn-add-label{display:none;}'));
console.log('Calendar questions and responsive add button verified');

assert.ok(read('sidepanel.css').includes('width: 18px; height: 18px;'));
