/*
 * Postcard entry for the fogged homepage photograph.
 * Loads postcard.js only when asked, previews in a native dialog, and saves
 * through a real download link. Nothing is stored, uploaded or shared.
 */
(() => {
  "use strict";
  const button = document.querySelector("#postcardToggle");
  const bridge = window.haoshuMist;
  const forest = window.haoshuForest;
  if (!button || !bridge || typeof bridge.capture !== "function" || typeof bridge.freeze !== "function") return;

  const SCENE_TITLES = ["雨林晨雾", "蓝蝶听雨", "夜河流萤"];
  const dialog = document.createElement("dialog");
  if (!dialog || typeof dialog.showModal !== "function") return;

  dialog.className = "postcard-dialog";
  dialog.id = "postcardDialog";
  dialog.dataset.state = "idle";
  dialog.setAttribute("aria-labelledby", "postcardTitle");
  dialog.innerHTML = `
    <div class="postcard-sheet">
      <header class="postcard-head">
        <h2 id="postcardTitle">明信片</h2>
        <button class="postcard-close" type="button" aria-label="关闭明信片预览" autofocus>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6.5 6.5 11 11m0-11-11 11"/></svg>
        </button>
      </header>
      <div class="postcard-stage">
        <p class="postcard-loading">正在制作明信片…</p>
        <div class="postcard-error" hidden>
          <p>明信片没做成，请再试一次。</p>
          <button class="postcard-retry" type="button">重试</button>
        </div>
        <img class="postcard-preview" alt="" decoding="async" hidden>
      </div>
      <footer class="postcard-foot">
        <p class="postcard-tip" hidden>手机上也可以长按图片保存</p>
        <div class="postcard-actions">
          <a class="postcard-save" download hidden>保存明信片</a>
          <button class="postcard-back" type="button" hidden>继续写</button>
        </div>
      </footer>
      <span class="sr-only" role="status" aria-live="polite"></span>
    </div>`;
  document.body.append(dialog);

  const closeBtn = dialog.querySelector(".postcard-close");
  const loadingEl = dialog.querySelector(".postcard-loading");
  const errorEl = dialog.querySelector(".postcard-error");
  const retryBtn = dialog.querySelector(".postcard-retry");
  const preview = dialog.querySelector(".postcard-preview");
  const tipEl = dialog.querySelector(".postcard-tip");
  const saveLink = dialog.querySelector(".postcard-save");
  const backBtn = dialog.querySelector(".postcard-back");
  const statusEl = dialog.querySelector(".sr-only");

  if (matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0) dialog.classList.add("is-touch");

  let composer = null;
  let source = null;
  let blobUrl = "";
  let sceneTitle = "";
  let stampDate = null;
  let run = 0;
  let open = false;

  function loadComposer() {
    if (typeof window.makeRainPostcard === "function") return Promise.resolve(window.makeRainPostcard);
    if (composer) return composer;
    composer = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "postcard.js";
      script.async = true;
      script.onload = () => {
        if (typeof window.makeRainPostcard === "function") resolve(window.makeRainPostcard);
        else { composer = null; script.remove(); reject(new Error("Composer unavailable")); }
      };
      script.onerror = () => { composer = null; script.remove(); reject(new Error("Composer failed to load")); };
      document.head.append(script);
    });
    return composer;
  }

  function setState(state) {
    dialog.dataset.state = state;
    const loading = state === "loading";
    const ready = state === "ready";
    const failed = state === "error";
    dialog.setAttribute("aria-busy", String(loading));
    loadingEl.hidden = !loading;
    errorEl.hidden = !failed;
    preview.hidden = !ready;
    saveLink.hidden = !ready;
    backBtn.hidden = !ready;
    tipEl.hidden = !ready;
  }

  function say(message) {
    if (statusEl) statusEl.textContent = message;
  }

  function releaseSource() {
    if (source) {
      source.width = 0;
      source.height = 0;
      source = null;
    }
  }

  function releaseBlob() {
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      blobUrl = "";
    }
    preview.onload = preview.onerror = null;
    preview.hidden = true;
    preview.removeAttribute("src");
    preview.alt = "";
    saveLink.hidden = true;
    saveLink.removeAttribute("href");
    saveLink.removeAttribute("download");
  }

  function pad(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function fileName() {
    const d = stampDate instanceof Date && isFinite(stampDate.getTime()) ? stampDate : new Date();
    return "haoshu-postcard-" + sceneTitle + "-" + d.getFullYear() + "." + pad(d.getMonth() + 1) + "." + pad(d.getDate()) + ".png";
  }

  function sceneName() {
    const shown = document.querySelector("#sceneTitle");
    const text = shown ? shown.textContent.trim() : "";
    if (SCENE_TITLES.includes(text)) return text;
    const index = forest && typeof forest.scene === "number" ? forest.scene : -1;
    return SCENE_TITLES[index] || text || "雨林";
  }

  function fail(token) {
    if (token !== run || !open) return;
    releaseBlob();
    setState("error");
    say("明信片没做成，请重试。");
    if (dialog.open) retryBtn.focus({preventScroll: true});
  }

  function present(url, token) {
    preview.onload = () => {
      preview.onload = preview.onerror = null;
      if (token !== run || !open) return;
      preview.alt = sceneTitle + "明信片预览";
      saveLink.href = url;
      saveLink.download = fileName();
      releaseSource();
      setState("ready");
      say("明信片已做好，可以保存了。");
    };
    preview.onerror = () => {
      preview.onload = preview.onerror = null;
      fail(token);
    };
    preview.src = url;
  }

  async function generate() {
    const token = ++run;
    releaseBlob();
    setState("loading");
    say("正在制作明信片…");
    if (dialog.open) closeBtn.focus({preventScroll: true});

    let make;
    try {
      make = await loadComposer();
    } catch {
      fail(token);
      return;
    }
    if (token !== run || !open) return;
    if (!source) { fail(token); return; }

    let blob;
    try {
      blob = await make(source, sceneTitle, stampDate);
    } catch {
      fail(token);
      return;
    }
    if (token !== run || !open) return;
    if (!(blob instanceof Blob) || !blob.size) { fail(token); return; }
    blobUrl = URL.createObjectURL(blob);
    present(blobUrl, token);
  }

  function openPreview() {
    if (open) return;
    if (!bridge.freeze()) return;
    const canvas = bridge.capture(1600);
    if (!canvas) { bridge.thaw(); return; }
    source = canvas;
    sceneTitle = sceneName();
    stampDate = new Date();
    open = true;
    releaseBlob();
    setState("loading");
    say("正在制作明信片…");
    dialog.showModal();
    closeBtn.focus({preventScroll: true});
    generate();
  }

  function cleanup() {
    open = false;
    run++;
    releaseBlob();
    releaseSource();
    setState("idle");
    say("");
    bridge.thaw();
  }

  dialog.addEventListener("close", () => {
    cleanup();
    if (button.getClientRects().length) button.focus({preventScroll: true});
    else {
      const mistToggle = document.querySelector("#mistToggle");
      if (mistToggle) mistToggle.focus({preventScroll: true});
    }
  });
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
  closeBtn.addEventListener("click", () => dialog.close());
  backBtn.addEventListener("click", () => dialog.close());
  retryBtn.addEventListener("click", () => { if (open) generate(); });
  button.addEventListener("click", openPreview);
  window.addEventListener("pagehide", () => {
    if (dialog.open) {
      try { dialog.close(); } catch { cleanup(); }
    }
    cleanup();
  });

  button.setAttribute("aria-controls", dialog.id);
  button.hidden = false;
})();
