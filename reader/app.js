import { createStage } from './stage.js';
import { createSound } from './sound.js';

const $ = id => document.getElementById(id);
const body = document.body;
const root = document.documentElement;
const stage = createStage($('world'));
const sound = createSound();
const prefs = matchMedia('(prefers-reduced-motion: reduce)');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const clamp = x => Math.min(1, Math.max(0, x));
const veil = id => ({id, art:['cover'], layers:['desk'], focus:[.653,.58]});
const progress = Object.create(null);
const cover = veil('cover'), letter = veil('letter');
let scenes = [], pages = [], current, pageNo, stopped = false, quiet = false;
let muted = true, audioSeq = 0, keyboard, routeSerial = 0, workSerial = 0, progressIndex = 0;
let warning, revealTimer, addressTimer, drag, lastScene = 'field', frameKey = '', noteCount = 0;
let moving = false, heardAt = 0;
const openDialog = () => document.querySelector('dialog[open]');
const still = () => stopped || $('reduce').checked;
const plain = (element, str) => { if (element.textContent !== str) element.textContent = str; };
function button(text, fn, cls = '') {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = cls;
  el.textContent = text;
  el.addEventListener('click',fn);
  return el;
}
function icon(el, key) {
  el.querySelector('use').setAttribute('href','#'+key);
}
function alertReader(msg) {
  clearTimeout(warning);
  $('error').hidden = false;
  $('error').textContent = msg;
  warning = setTimeout(() => { $('error').hidden = true; },4800);
}

// The world stops at the reader's page. Audio has its own opt-in switch.
function syncPause() {
  root.dataset.still = String(still());
  stage.setPaused(still() || !!openDialog());
  const status = still() ? '播放画面' : '暂停画面';
  $('pauseBtn').title = status;
  $('pauseBtn').setAttribute('aria-label',status);
  icon($('pauseBtn'),still() ? 'play' : 'pause');
}
function audioLabel() {
  const label = muted ? '开启声音' : '关闭声音';
  $('audio').title = label;
  $('audio').setAttribute('aria-label',label);
  $('audio').setAttribute('aria-pressed',String(!muted));
  plain($('soundText'),muted ? '开启声音' : '声音已开');
  plain($('setupMute'),label);
  if ($('audition')) $('audition').hidden = !muted;
}
async function toggleSound() {
  const seq = ++audioSeq;
  if (!muted) {
    muted = true;
    sound.mute();
  } else {
    const ok = await sound.enable();
    if (seq !== audioSeq) return;
    muted = !ok;
    if (!ok) alertReader('这个浏览器暂时无法播放声音。');
  }
  audioLabel();
}
$('volume').oninput = () => {
  const n = Number($('volume').value);
  sound.volume(n / 100);
  document.querySelector('output[for=volume]').value = n + '%';
};
$('volume').oninput();
$('setupMute').onclick = $('audio').onclick = toggleSound;
$('quality').onchange = () => stage.setQuality($('quality').value);
$('pauseBtn').onclick = () => {
  if (still()) { stopped = false; $('reduce').checked = false; }
  else stopped = true;
  syncPause();
};
$('reduce').checked = prefs.matches;
$('reduce').onchange = syncPause;
prefs.addEventListener?.('change', e => { $('reduce').checked = e.matches; syncPause(); });
document.addEventListener('visibilitychange', () => {
  sound.hidden(document.hidden);
  if (document.hidden) { ++audioSeq; keyboard?.release(); muted = true; audioLabel(); }
});
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  keyboard?.destroy();
  sound.destroy();
  stage.destroy();
});
function modal(id) {
  const el = $(id);
  keyboard?.release();
  if (!el.open) el.showModal();
  el.scrollTop = 0;
  syncPause();
}
for (const id of ['paper','setup','index']) {
  const dialog = $(id);
  dialog.querySelector('.close').onclick = () => dialog.close();
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });
  dialog.addEventListener('close',syncPause);
}
$('options').onclick = () => modal('setup');
$('chapters').onclick = () => modal('index');
function showTools(hide) {
  quiet = hide;
  body.classList.toggle('clear',hide);
  for (const el of document.querySelectorAll('.ui')) el.inert = hide;
  $('restore').hidden = !hide;
  $('restore').classList.remove('dim');
  clearTimeout(revealTimer);
  if (hide) {
    keyboard?.release();
    revealTimer = setTimeout(() => $('restore').classList.add('dim'),1850);
  }
}
$('restore').onclick = () => showTools(false);
$('hide').onclick = () => showTools(true);

const opening = {
  name:'致一位可能存在的读者', type:'序信', sample:true,
  file:'opening.txt'
};
const lastLetter = { name:'致你。', type:'回信', file:'letter.txt', sample:true };
async function readWork(i=0) {
  if (!current || moving) return;
  const scene = current;
  const first = scene === cover, last = scene === letter;
  const work = first ? opening : last ? lastLetter : scene.works[i];
  if (!work) return;
  const request = ++workSerial;
  sound.effect('paper');
  plain($('meta'),work.type + (work.sample ? '　·　虚构示例' : ''));
  plain($('workName'),work.name);
  $('bodyText').className = first || last ? 'letters' : work.type.includes('诗') ? 'poem' : '';
  $('bodyText').replaceChildren();
  const actions = $('paperActions');
  actions.replaceChildren();
  const add = (text,fn) => actions.append(button(text,fn,'textlink'));
  if (first) {
    add(scenes[0].id === 'field' ? '走进麦田　→' : '读第一章　→',() => go(scenes[0].id));
  } else if (last) {
    add('收起信纸',() => $('paper').close());
    add('写张明信片　→',openEditor);
  } else {
    if (i > 0) add('←　上一篇',() => readWork(i - 1));
    add('回到景中',() => $('paper').close());
    if (i + 1 < scene.works.length) add('下一篇　→',() => readWork(i + 1));
    else add(scene === scenes.at(-1) ? '去收信　→' : '下一章　→',() => go(pages[pageNo+1].id));
  }
  modal('paper');
  $('paper').querySelector('.close').focus({preventScroll:true});
  try {
    let paragraphs = work.paragraphs;
    if (!paragraphs) {
      if (!/^[^\\/:]+\.txt$/u.test(work.file)) throw new Error('Bad file');
      const response = await fetch(new URL('content/' + encodeURIComponent(work.file),import.meta.url));
      if (!response.ok) throw new Error('Missing file');
      const text = (await response.text()).trim().replace(/\r/g,'');
      if (text.startsWith('【虚构示例】')) plain($('meta'),work.type + '　·　虚构示例');
      paragraphs = text.replace(/^【虚构示例】\s*/,'').split(/\n\s*\n/);
    }
    if (request !== workSerial) return;
    for (const line of paragraphs) {
      const p = document.createElement('p');
      p.textContent = line;
      $('bodyText').append(p);
    }
  } catch {
    $('bodyText').textContent = '这一页暂时打不开。';
    actions.prepend(button('再试一次',() => readWork(i),'textlink'));
  }
}
async function openEditor() {
  if ($('editor').open || moving) return;
  $('paper').close();
  const serial = routeSerial;
  try {
    const {editCard} = await import('./editor.js');
    if (serial !== routeSerial || openDialog()) return;
    const positions = {sea:.16,room:1,lamp:.5,...progress,field:0};
    // A postcard from the lane keeps the memory uncovered even after the mist returns.
    positions.lane = 1;
    editCard({dialog:$('editor'),scenes,stage,initial:lastScene,positions,
      onClose:syncPause,onStay:id=>go(id)});
    syncPause();
  } catch { alertReader('暂时无法打开明信片，请稍后再试。'); }
}
$('makeCard').onclick = openEditor;
$('finalRead').onclick = $('unseal').onclick = $('wax').onclick = () => readWork();
$('replay').onclick = () => {
  for(const key of Object.keys(progress)) delete progress[key];
  go(scenes[0].id);
};
$('read').onclick = () => readWork(progressIndex);
$('prev').onclick = () => go(pages[pageNo-1].id);
$('next').onclick = () => go(pages[pageNo+1].id);

// A different gesture belongs to each place. Progress is reversible.
const idNow = () => current?.id;
const value = () => progress[idNow()] || 0;
function syncScene() {
  const s = current, v = value();
  let line = 0;
  switch (s.id) {
    case 'field':
      line = Math.round(v*2);
      plain($('advance'),['沿田埂走','走到门前','回到田里'][line]);
      $('spot').classList.toggle('sugar',line === 0);
      plain($('spot').firstChild,['按住糖纸','自行车','木门'][line]);
      break;
    case 'lane':
      line = Number(v > .5);
      plain($('advance'),v ? '让雾回来' : '看清巷子');
      $('specific').querySelector('.secondary').hidden = v > 0;
      break;
    case 'sea':
      line = v < .36 ? 0 : v < .69 ? 1 : 2;
      $('hour').value = Math.round(v * 100);
      $('hour').setAttribute('aria-valuetext',['黄昏','蓝调时刻','夜幕'][line] + ' ' + Math.round(v*100) + '%');
      break;
    case 'room':
      line = Number(v > .52);
      plain($('advance'),v >= .98 ? '回到城里' : '望向森林');
      break;
    case 'lamp':
      line = Math.round(v*2);
      plain($('advance'),['点亮窗户','等天亮','回到冬夜'][line]);
      $('spot').hidden = v > 0;
      plain($('spot').firstChild,'点灯');
      break;
  }
  if (s.lines?.length) plain($('verse'),s.lines[line] ?? s.lines[0]);
  progressIndex = Math.min(s.works.length-1,s.id === 'field' ? line : 0);
  $('read').hidden = progressIndex < 0;
  if (progressIndex >= 0) plain($('readText'),'读《' + s.works[progressIndex].name + '》');
  if (!$('spot').hidden) $('spot').setAttribute('aria-label',$('spot').textContent);
  frameKey = '';
}
function setValue(v, immediate=false) {
  progress[current.id] = clamp(v);
  syncScene();
  stage.setProgress(value(),immediate);
}
function action() {
  const v = value();
  switch (current.id) {
    case 'field': sound.effect('step');setValue(v >= 1 ? 0 : v+.5);break;
    case 'lane':
      if (v) stage.send('clear');
      else sound.effect('train');
      setValue(1-v); break;
    case 'room': setValue(v >= .98 ? 0 : 1); noteCount = 0; break;
    case 'lamp':
      if (!v) sound.effect('switch');
      setValue(v >= 1 ? 0 : v+.5); break;
  }
}
// A brief tap lifts the paper for a moment. Hold it to see the field through it.
let holding = 0, foilTimer;
const canLift = () => !moving && current?.id === 'field' && progressIndex === 0;
function lowerPaper() {
  clearTimeout(foilTimer);
  if (!holding) return;
  holding = 0;
  body.classList.remove('holding');
  stage.send('foil',{held:false});
}
function liftPaper() {
  if (holding || !canLift()) return;
  holding = performance.now();
  body.classList.add('holding');
  sound.effect('foil');
  stage.send('foil',{held:true,tilt:0});
}
function finishPaper() {
  clearTimeout(foilTimer);
  if (!canLift()) return lowerPaper();
  if (!holding) liftPaper();
  foilTimer = setTimeout(() => {
    lowerPaper();
    if (canLift() && !openDialog()) readWork(0);
  },still() ? 0 : Math.max(0,730-(performance.now()-holding)));
}
$('spot').onpointerdown = e => {
  if (!canLift() || !e.isPrimary || e.button !== 0) return;
  $('spot').setPointerCapture(e.pointerId);
  liftPaper();
};
$('spot').onpointermove = e => {
  if (holding && e.isPrimary) stage.send('foil',{held:true,tilt:e.clientX*2/innerWidth-1});
};
$('spot').onpointercancel = lowerPaper;
$('spot').oncontextmenu = e => { if(canLift()) e.preventDefault(); };
$('spot').onkeydown = e => { if (e.code === 'Space' && !e.repeat) liftPaper(); };
$('spot').onblur = lowerPaper;
window.addEventListener('blur',lowerPaper);
function prepareScene(s) {
  const specific = $('specific');
  specific.replaceChildren();
  $('spot').classList.remove('sugar');
  $('spot').hidden = !['field','lamp'].includes(s.id);
  $('spot').onclick = () => {
    if (s.id === 'lamp') return action();
    if (canLift()) return finishPaper();
    sound.effect('step');
    readWork(progressIndex);
  };
  $('world').style.cursor = ({lane:'crosshair',sea:'ns-resize',lamp:'pointer',field:'pointer'})[s.id] || 'default';
  const advance = button('',action);
  advance.id = 'advance';
  const hint = text => {
    const span = document.createElement('span');span.className='secondary';span.textContent = text;
    specific.append(span);
  };
  if (s.id === 'sea') {
    const strip = document.createElement('div');
    strip.className='twilight';
    strip.innerHTML = '<button data-hour="0">黄昏</button><input id="hour" aria-label="落日时间" type="range" min="0" max="100" value="0"><button data-hour="1">夜幕</button>';
    specific.append(strip);
    for (const b of strip.querySelectorAll('button')) b.onclick = () => setValue(+b.dataset.hour);
    $('hour').oninput = e => setValue(Number(e.target.value)/100,true);
  } else if (s.id === 'room') {
    specific.append(advance);
    noteCount = 0;
    const play = button('收起琴键',()=> {
      if (keyboard) {
        keyboard.destroy();
        keyboard = null;
        play.textContent = '坐下弹琴';
      } else attach();
    });
    play.className = 'secondary';
    const listen = button('开启琴声',toggleSound);
    listen.id = 'audition';
    listen.hidden = !muted;
    specific.prepend(listen,play);
    async function attach() {
      try {
        const {mountKeys} = await import('./keys.js');
        if (current !== s || keyboard) return;
        keyboard = mountKeys($('keys'),(midi,velocity) => {
          sound.note(midi,velocity);
          stage.note(midi,velocity);
          noteCount++;
          if (muted && noteCount === 1) $('audition').animate?.([{color:'#fff3dd'},{color:'#ffb65b'},{color:'#fff3dd'}],{duration:still()?0:1300});
          if (value() < 1) setValue(Math.min(1, value()+.18));
        },midi => sound.noteOff(midi));
        play.textContent = '收起琴键';
      } catch { play.textContent='再试一次'; }
    }
    attach();
  } else if (s.id === 'lane') {
    hint('轻擦雾面'); specific.append(advance);
  } else if (s.id === 'field' || s.id === 'lamp') {
    specific.append(advance);
  }
  syncScene();
}


// The seal, the inscription and objects live in the photograph's coordinates.
stage.onFrame(f => {
  if (!f || !current) return;
  // Keep the room tone in step with the visible light, including mid-fade pauses.
  if (!moving && (Math.abs(f.progress - heardAt) > .023 || (heardAt !== f.progress && f.progress === value()))) {
    heardAt = f.progress;
    sound.position(heardAt);
  }
  const {rect:r,w,h} = f;
  const key = [w,h,r.x,r.y,r.w,r.h].join();
  if (key === frameKey) return;
  frameKey = key;
  const dy = (innerHeight - h)/2;
  function pin(el,x,y,keep=false) {
    const px = r.x + x*r.w, py = dy + r.y + y*r.h;
    el.style.left = (keep ? Math.max(40,Math.min(w-40,px)) : px) + 'px';
    el.style.top = py + 'px';
  }
  if (current === cover || current === letter) {
    pin($('wax'),.678,.644);
    pin($('inscription'),.537,.737);
    $('inscription').style.transform = 'rotate(-10deg) skewX(12deg) scale(' + r.w/1490 + ',' + r.w/2100 + ')';
  } else if (current.id === 'field') {
    const [x,y] = [[.60,.758],[.475,.545],[.38,.513]][Math.round(value()*2)];
    pin($('spot'),x,y,true);
  } else if (current.id === 'lamp') pin($('spot'),.593,.49,true);
});

function initializeIndex() {
  for (const [i,scene] of pages.entries()) {
    const to = () => go(scene.id);
    const label = scene.title || (i ? '致你。' : '可能存在的读者');
    const link = button(label,to);
    const no = document.createElement('i');
    no.textContent = i === 0 ? '序' : scene === letter ? '终' : String(i).padStart(2,'0');
    link.prepend(no);
    link.dataset.to = scene.id;
    $('list').append(link);
    if (scene.title) {
      const line = button('',to);
      line.dataset.to = scene.id;
      line.title = label;
      line.setAttribute('aria-label',label);
      $('sequence').append(line);
    }
  }
}
function go(id) {
  if (openDialog()) openDialog().close();
  if (id === current?.id && !moving) return;
  history.pushState(null,'','#'+id);
  showPage(id);
}
async function showPage(id) {
  const scene = pages.find(s => s.id === id) || cover;
  const previous = current;
  const request = ++routeSerial;
  ++workSerial;
  moving = true;
  drag = null;
  lowerPaper();
  clearTimeout(addressTimer);
  if (openDialog()) openDialog().close();
  showTools(false);
  if (previous) {
    body.classList.add('leaving');
    keyboard?.release();
    if (!still()) await delay(390);
  }
  if (request !== routeSerial) return;
  keyboard?.destroy();
  keyboard = null;
  $('keys').replaceChildren();
  current = scene;
  frameKey = '';
  pageNo = pages.indexOf(scene);
  const chapter = scene !== cover && scene !== letter;
  body.dataset.page = scene.id;
  body.classList.remove('addressed');
  $('opening').hidden = scene !== cover;
  $('ending').hidden = scene !== letter;
  $('scene').hidden = !chapter;
  $('inscription').hidden = $('wax').hidden = chapter;
  $('world').style.cursor = 'default';
  $('backlink').href = scene === cover || scene === letter ? '../' : '#cover';
  const backLabel = chapter ? '书封' : '草稿本';
  $('backlink').setAttribute('aria-label','返回'+backLabel);
  $('backlink').querySelector('span').textContent = backLabel;
  $('backlink').onclick = chapter ? e => {e.preventDefault();go('cover');} : null;
  const name = scene.title || (scene === cover ? '可能存在的读者' : '致你。');
  document.title = name + ' · ' + (scene === cover ? 'The Possible Reader' : '可能存在的读者');
  for (const b of document.querySelectorAll('[data-to]')) {
    if (b.dataset.to === scene.id) b.setAttribute('aria-current','page');
    else b.removeAttribute('aria-current');
  }
  if (chapter) {
    lastScene = scene.id;
    plain($('number'),'第' + (['','一','二','三','四','五','六','七','八','九','十'][pageNo] || pageNo) + '章');
    plain($('title'),name);
    plain($('prev').querySelector('span'),pageNo === 1 ? '书封' : '上一章');
    plain($('next').querySelector('span'),pageNo === scenes.length ? '去收信' : '下一章');
    prepareScene(scene);
  }
  sound.scene(scene.sound || (['cover','field','lane','sea','room','lamp','letter'].includes(scene.id) ? scene.id : 'cover'));
  heardAt = value();
  sound.position(heardAt);
  const ok = await stage.load(scene,value());
  if (request !== routeSerial) return;
  if (ok === false) alertReader('画面暂时没有加载好，仍可阅读文字。');
  if (scene === letter) addressTimer = setTimeout(() => body.classList.add('addressed'),still()?0:1120);
  plain($('announcement'),name);
  body.classList.remove('leaving');
  body.classList.add('ready');
  moving = false;
  syncPause();
  if (previous) (chapter ? $('title') : scene === cover ? $('unseal') : $('finalRead')).focus({preventScroll:true});
  const next = pages[pageNo+1];
  if (next && !navigator.connection?.saveData) {
    setTimeout(() => { if (current === scene) stage.prefetch(next); },1200);
  }
}
function onPointer(e,down) {
  const rect = $('world').getBoundingClientRect();
  const x = e.clientX-rect.left, y = e.clientY-rect.top;
  if (current?.id === 'lane' && !stage.isPaused() && (down || e.type === 'pointerup')) {
    stage.send('wipe',{x,y,down});
  }
  stage.pointer(x,y,down,x>=0 && x<=rect.width && y>=0 && y<=rect.height);
}
$('world').addEventListener('pointerdown', e => {
  if (e.button !== 0 || moving || !e.isPrimary) return;
  $('world').setPointerCapture(e.pointerId);
  drag = {x:e.clientX,y:e.clientY,n:e.pointerId,progress:value(),d:0};
  onPointer(e,true);
  if (current.id === 'lane' && value() === 0 && !progress.trainSeen) {
    sound.effect('train');
    progress.trainSeen = true;
  }
});
$('world').addEventListener('pointermove', e => {
  if (!e.isPrimary || moving) return;
  if (drag && e.pointerId === drag.n) {
    const y = e.clientY-drag.y;
    drag.d = Math.max(drag.d,Math.hypot(e.clientX-drag.x,y));
    if (current.id === 'sea') setValue(drag.progress+y/(innerHeight*.45),true);
    else if (current.id === 'field' && drag.d > 20) setValue(drag.progress-y/(innerHeight*.6),true);
  }
  onPointer(e,!!drag);
});
$('world').addEventListener('pointerleave',()=>stage.pointer(-1,-1,false,false));
$('world').addEventListener('pointerup',e=>{
  if (!drag || e.pointerId !== drag.n) return;
  const {d} = drag; drag=null;
  onPointer(e,false);
  if (quiet && d<7) {showTools(false);return;}
  if (current.id === 'field' && d > 20) setValue(Math.round(value()*2)/2);
  else if (d < 7 && ['field','lamp'].includes(current.id)) action();
  else if (d < 7 && [cover,letter].includes(current)) {
    const f = stage.getFrame();
    if (!f) return;
    const px=(e.clientX-f.rect.x)/f.rect.w, py=(e.clientY-(innerHeight-f.h)/2-f.rect.y)/f.rect.h;
    if (px>.455 && px<.9 && py>.47 && py<.828) readWork();
  }
});
$('world').addEventListener('lostpointercapture',e=>{
  if (drag && e.pointerId === drag.n) {
    drag=null;
    stage.pointer(-1,-1,false,false);
  }
});
window.addEventListener('keydown',e=>{
  if (moving || !current || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented || openDialog() || e.isComposing) return;
  if (e.key==='Escape' && holding) { lowerPaper(); return; }
  if (e.key==='Escape' && quiet) { showTools(false); return; }
  if (e.code === 'KeyR' && !e.repeat) { showTools(!quiet); return; }
  if (e.target.matches('input,select,textarea')) return;
  if (e.key === 'ArrowLeft' && pages[pageNo-1]) go(pages[pageNo-1].id);
  else if (e.key === 'ArrowRight' && pages[pageNo+1]) go(pages[pageNo+1].id);
  else if (e.key === 'Escape' && current!==cover) go('cover');
});
window.addEventListener('hashchange',()=>showPage(location.hash.slice(1)));
async function start() {
  syncPause();
  const response = await fetch('./content/book.json');
  scenes = await response.json();
  if (!scenes.length) throw new Error('Empty book');
  pages = [cover,...scenes,letter];
  initializeIndex();
  await showPage(location.hash.slice(1));
}
start().catch(err=>{
  console.error(err);
  $('error').hidden=false;
  $('error').textContent='没有读到目录。请从本地网页服务器打开，或重新载入。';
});
