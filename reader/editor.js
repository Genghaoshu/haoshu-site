import {printCard} from './print.js';

// In-memory only. Nothing written here is put in storage, history or a URL.
let draft = '';
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-CN') : null;
const letters = str => segmenter ? Array.from(segmenter.segment(str),s=>s.segment) : Array.from(str);

export function editCard({dialog,scenes,stage,initial,positions,onClose,onStay}) {
  const now = new Date();
  let index = Math.max(0,scenes.findIndex(s => s.id === initial));
  let revision = 0, stamp = 0, blobURL, frame, timer, destination, busy = false, queued = false;
  dialog.innerHTML = `
    <button class="close" type="button" aria-label="关闭明信片"><svg><use href="#close"/></svg></button>
    <div class="printshop">
      <figure>
        <div id="proof"><img alt="印好的明信片，可长按保存" hidden draggable="false">
          <span role="status" id="status">正在冲印…</span>
        </div>
        <figcaption>
          <button id="before" aria-label="上一幅"><svg><use href="#back"/></svg></button>
          <span id="viewName" aria-live="polite"></span>
          <button id="after" aria-label="下一幅"><svg><use href="#forward"/></svg></button>
        </figcaption>
      </figure>
      <div class="write">
        <h2>留一张明信片</h2>
        <label for="message">这几行，留给你写。</label>
        <textarea name="message" id="message" rows="5" spellcheck="false" autocomplete="off" autocorrect="off" aria-describedby="limits"></textarea>
        <div id="limits"><small>仅在本页处理，不上传</small><output for="message"></output></div>
        <a id="save" class="textlink" aria-disabled="true" download>保存明信片 <svg><use href="#forward"/></svg></a>
        <button id="stay" class="textlink">留在这幅景里</button>
        <button id="retry" hidden>重新冲印</button>
      </div>
    </div>`;
  const find = s => dialog.querySelector(s);
  const proof = find('img'), status = find('#status'), input = find('textarea'), link = find('#save');
  function clearSource() {
    if (frame) {frame.width = frame.height = 0;frame = null;}
  }
  function clearImage() {
    proof.hidden = true;
    proof.removeAttribute('src');
    if (blobURL) URL.revokeObjectURL(blobURL);
    blobURL = null;
  }
  function ready(value) {
    link.setAttribute('aria-disabled',String(!value));
    if (!value) link.removeAttribute('href');
    status.hidden = value;
    find('#retry').hidden = true;
    status.textContent = '正在冲印…';
  }
  function error() {
    status.textContent = '这张照片暂时无法冲印。';
    find('#retry').hidden = false;
  }
  async function render() {
    if (!dialog.open || !frame) return;
    if (busy) {queued = true;return;}
    const tick = stamp;
    const scene = scenes[index];
    busy = true;
    try {
      const blob = await printCard({source:frame,id:scene.id,title:scene.title,text:draft,date:now});
      if (!dialog.open || tick !== stamp) return;
      clearImage();
      blobURL = URL.createObjectURL(blob);
      link.download = '致你－'+scene.title+'.png';
      link.href = proof.src = blobURL;
      proof.hidden = false;
      ready(true);
    } catch {
      if (tick === stamp && dialog.open) error();
    } finally {
      busy = false;
      if (queued) {queued = false;render();}
    }
  }
  async function choose(offset) {
    index = (index + scenes.length + offset) % scenes.length;
    const scene = scenes[index], ticket = ++revision;
    ++stamp;
    clearTimeout(timer);
    clearSource();
    clearImage();
    ready(false);
    find('#viewName').textContent = scene.title;
    try {
      const image = await stage.capture(scene,positions[scene.id] || 0,1600);
      if (ticket !== revision || !dialog.open) {image.width = 0;return;}
      frame = image;
      render();
    } catch { if (ticket === revision && dialog.open) error(); }
  }
  function edit(e) {
    if (e?.isComposing) return;
    const value = letters(input.value.split('\n').slice(0,6).join('\n')).slice(0,80);
    draft = value.join('');
    if (input.value !== draft) input.value = draft;
    find('output').textContent = value.length+' / 80';
    ++stamp;
    clearTimeout(timer);
    if (frame) {
      ready(false);
      timer = setTimeout(render,480);
    }
  }
  input.value = draft;
  edit();
  input.oninput = input.oncompositionend = edit;
  find('.close').onclick = () => dialog.close();
  find('#before').onclick = () => choose(-1);
  find('#after').onclick = () => choose(1);
  find('#retry').onclick = () => choose(0);
  find('#stay').onclick = () => { destination = scenes[index].id;dialog.close(); };
  dialog.addEventListener('close',() => {
    ++revision;
    ++stamp;
    clearTimeout(timer);
    clearSource();
    clearImage();
    dialog.replaceChildren();
    onClose();
    if (destination) onStay(destination);
  },{once:true});
  dialog.showModal();
  choose(0);
}
