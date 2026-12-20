// reader/keys.js
// Standalone, dependency-free piano keyboard for the reader (C4–C6, 25 keys).
// Visuals live in reader/keys.css. Sound is owned by the caller via on(midi, velocity) / off(midi).

const MIDI_MIN = 60;
const MIDI_MAX = 84;
const DEFAULT_VELOCITY = 0.7;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// label on the key, MIDI note, KeyboardEvent.code
// C4–C5: ASDFGHJK (white) + WETYU (black)
// C#5–C6: 2 3 5 6 7 (black) + ZXCVBNM (white, D5–C6); C5 is shared with K.
const KEY_LAYOUT = [
  ['A', 60, 'KeyA'],
  ['W', 61, 'KeyW'],
  ['S', 62, 'KeyS'],
  ['E', 63, 'KeyE'],
  ['D', 64, 'KeyD'],
  ['F', 65, 'KeyF'],
  ['T', 66, 'KeyT'],
  ['G', 67, 'KeyG'],
  ['Y', 68, 'KeyY'],
  ['H', 69, 'KeyH'],
  ['U', 70, 'KeyU'],
  ['J', 71, 'KeyJ'],
  ['K', 72, 'KeyK'],
  ['2', 73, 'Digit2'],
  ['Z', 74, 'KeyZ'],
  ['3', 75, 'Digit3'],
  ['X', 76, 'KeyX'],
  ['C', 77, 'KeyC'],
  ['5', 78, 'Digit5'],
  ['V', 79, 'KeyV'],
  ['6', 80, 'Digit6'],
  ['B', 81, 'KeyB'],
  ['7', 82, 'Digit7'],
  ['N', 83, 'KeyN'],
  ['M', 84, 'KeyM'],
];

const LABEL_BY_MIDI = new Map();
const CODE_TO_MIDI = new Map();
const KEY_TO_MIDI = new Map();
for (const [label, midi, code] of KEY_LAYOUT) {
  LABEL_BY_MIDI.set(midi, label);
  CODE_TO_MIDI.set(code, midi);
  KEY_TO_MIDI.set(label.toLowerCase(), midi);
}

const EDITABLE_SELECTOR = [
  'input',
  'textarea',
  'select',
  'option',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="combobox"]',
  '[role="spinbutton"]',
].join(', ');

// Visible overlays / popups / open pickers. Add semantic roles or the usual
// open-state class names; elements that contain the keyboard are ignored.
const OVERLAY_SELECTOR = [
  'dialog[open]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[aria-modal="true"]',
  '[role="listbox"]',
  '[role="menu"]',
  '[role="tree"]',
  '[role="combobox"][aria-expanded="true"]',
  '[aria-haspopup][aria-expanded="true"]',
  '[data-modal]:not([hidden])',
  '[data-dialog]:not([hidden])',
  '[data-popup]:not([hidden])',
  '[data-picker]:not([hidden])',
  '.modal:not([hidden])',
  '.dialog:not([hidden])',
  '.popup:not([hidden])',
  '.popover:not([hidden])',
  '.picker:not([hidden])',
  '.lightbox:not([hidden])',
].join(', ');

function isBlackMidi(midi) {
  const pc = midi % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

function noteName(midi) {
  return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
}

function ariaNoteName(midi) {
  return noteName(midi).replace('#', '升');
}

function isEnterEvent(event) {
  return event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter';
}

function closestKey(target, keysLayer) {
  if (!target || target.nodeType !== 1 || typeof target.closest !== 'function') return null;
  const keyEl = target.closest('.rk-key');
  return keyEl && keysLayer.contains(keyEl) ? keyEl : null;
}

/**
 * Mount the piano keyboard into an empty host element.
 *
 * @param {HTMLElement} host
 * @param {(midi: number, velocity?: number) => void} on   called synchronously when a note starts
 * @param {(midi: number) => void} off                      called when the last source for a note ends
 * @returns {{ release: () => void, destroy: () => void }}
 */
export function mountKeys(host, on, off) {
  if (!host || typeof host.appendChild !== 'function') {
    throw new TypeError('mountKeys(host, on, off): host must be an element');
  }

  const doc = host.ownerDocument || document;
  const win = doc.defaultView || window;
  const onNote = typeof on === 'function' ? on : () => {};
  const offNote = typeof off === 'function' ? off : () => {};

  // ---------- DOM ----------
  const root = doc.createElement('div');
  root.className = 'rk-shell';
  root.setAttribute('data-rk-root', '');

  const board = doc.createElement('div');
  board.className = 'rk-board';
  board.setAttribute('role', 'group');
  board.setAttribute('aria-label', '钢琴键盘，C4 至 C6');
  board.tabIndex = 0;

  const felt = doc.createElement('span');
  felt.className = 'rk-felt';
  felt.setAttribute('aria-hidden', 'true');

  const keysLayer = doc.createElement('div');
  keysLayer.className = 'rk-keys';

  const keyEls = new Map();
  const keyMidi = new WeakMap();
  let whiteIndex = 0;

  for (let midi = MIDI_MIN; midi <= MIDI_MAX; midi++) {
    const label = LABEL_BY_MIDI.get(midi);
    if (!label) continue;
    const black = isBlackMidi(midi);
    const pos = whiteIndex;
    if (!black) whiteIndex++;

    const keyEl = doc.createElement('button');
    keyEl.type = 'button';
    keyEl.className = 'rk-key ' + (black ? 'rk-key--black' : 'rk-key--white');
    keyEl.tabIndex = -1;
    keyEl.dataset.midi = String(midi);
    keyEl.dataset.note = noteName(midi);
    keyEl.setAttribute('aria-label', `${ariaNoteName(midi)}，${black ? '黑键' : '白键'}，键盘 ${label}`);
    keyEl.setAttribute('aria-keyshortcuts', label);
    keyEl.style.setProperty(black ? '--rk-b' : '--rk-i', String(pos));

    const labelEl = doc.createElement('span');
    labelEl.className = 'rk-key__label';
    labelEl.setAttribute('aria-hidden', 'true');
    labelEl.textContent = label;
    keyEl.appendChild(labelEl);

    keysLayer.appendChild(keyEl);
    keyEls.set(midi, keyEl);
    keyMidi.set(keyEl, midi);
  }

  board.appendChild(felt);
  board.appendChild(keysLayer);
  root.appendChild(board);
  host.appendChild(root);

  // ---------- State ----------
  const noteSources = new Map(); // midi -> Set<source>
  const pointers = new Map(); // pointerId -> { id, midi, keyEl, captureEl }
  const keyboardHeld = new Map(); // source id -> midi
  let intersecting = true;
  let destroyed = false;
  let observer = null;

  function reportCallbackError(error) {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[reader/keys]', error);
    }
  }

  function pressNote(midi, source) {
    let sources = noteSources.get(midi);
    if (sources && sources.has(source)) return;
    if (!sources) {
      sources = new Set();
      noteSources.set(midi, sources);
    }
    const wasSilent = sources.size === 0;
    sources.add(source);
    if (!wasSilent) return;

    const keyEl = keyEls.get(midi);
    if (keyEl) keyEl.setAttribute('data-active', 'true');
    try {
      onNote(midi, DEFAULT_VELOCITY);
    } catch (error) {
      reportCallbackError(error);
    }
  }

  function releaseNote(midi, source) {
    const sources = noteSources.get(midi);
    if (!sources || !sources.delete(source)) return;
    if (sources.size > 0) return;

    noteSources.delete(midi);
    const keyEl = keyEls.get(midi);
    if (keyEl) keyEl.removeAttribute('data-active');
    try {
      offNote(midi);
    } catch (error) {
      reportCallbackError(error);
    }
  }

  function clearPointerCapture(pointer) {
    if (!pointer || !pointer.captureEl) return;
    try {
      const el = pointer.captureEl;
      if (typeof el.hasPointerCapture !== 'function' || el.hasPointerCapture(pointer.id)) {
        el.releasePointerCapture(pointer.id);
      }
    } catch {
      /* capture may already be gone */
    }
  }

  // Release every sounding note and forget all held keys/pointers. Safe to call
  // from blur, visibilitychange, pagehide, the public release() and destroy().
  function releaseAll() {
    const active = Array.from(noteSources.keys());
    noteSources.clear();
    keyboardHeld.clear();
    const tracked = Array.from(pointers.values());
    pointers.clear();

    for (const midi of active) {
      const keyEl = keyEls.get(midi);
      if (keyEl) keyEl.removeAttribute('data-active');
    }
    for (const pointer of tracked) clearPointerCapture(pointer);
    for (const midi of active) {
      try {
        offNote(midi);
      } catch (error) {
        reportCallbackError(error);
      }
    }
  }

  // ---------- Visibility & context guards ----------
  function deepActiveElement() {
    let active = doc.activeElement;
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active;
  }

  function isEditableElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    try {
      if (el.closest(EDITABLE_SELECTOR)) return true;
    } catch {
      /* ignore selector errors from exotic hosts */
    }
    return false;
  }

  function elementIsVisible(el) {
    if (!(el instanceof win.Element)) return false;
    if (el === root || root.contains(el) || el.contains(root)) return false;
    if (el.hidden) return false;
    try {
      if (el.closest('[aria-hidden="true"]')) return false;
    } catch {
      /* ignore */
    }
    if (typeof el.checkVisibility === 'function') {
      let visible = true;
      try {
        visible = el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      } catch {
        visible = true;
      }
      if (!visible) return false;
    } else {
      const cs = win.getComputedStyle(el);
      if (
        cs.display === 'none' ||
        cs.visibility === 'hidden' ||
        cs.visibility === 'collapse' ||
        parseFloat(cs.opacity) === 0
      ) {
        return false;
      }
    }
    if (el.getClientRects().length === 0) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    const vw = win.innerWidth || doc.documentElement.clientWidth || 0;
    const vh = win.innerHeight || doc.documentElement.clientHeight || 0;
    if (vw > 0 && vh > 0) {
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) return false;
    }
    return true;
  }

  function hasOpenOverlay() {
    const candidates = [];
    try {
      candidates.push(...doc.querySelectorAll(OVERLAY_SELECTOR));
    } catch {
      /* ignore */
    }
    for (const selector of [':modal', ':popover-open']) {
      try {
        candidates.push(...doc.querySelectorAll(selector));
      } catch {
        /* selector not supported in this browser */
      }
    }
    for (const el of candidates) {
      if (elementIsVisible(el)) return true;
    }
    return false;
  }

  function isShown() {
    if (destroyed || !root.isConnected) return false;
    if (doc.visibilityState === 'hidden' || doc.hidden) return false;
    if (!intersecting) return false;
    try {
      if (board.closest('[inert]')) return false;
    } catch {
      /* ignore */
    }
    const rect = board.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    if (typeof board.checkVisibility === 'function') {
      let visible = true;
      try {
        visible = board.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
      } catch {
        visible = true;
      }
      if (!visible) return false;
    } else {
      const cs = win.getComputedStyle(board);
      if (
        cs.display === 'none' ||
        cs.visibility === 'hidden' ||
        cs.visibility === 'collapse' ||
        parseFloat(cs.opacity) === 0
      ) {
        return false;
      }
    }
    const vw = win.innerWidth || doc.documentElement.clientWidth || 0;
    const vh = win.innerHeight || doc.documentElement.clientHeight || 0;
    if (vw > 0 && vh > 0) {
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= vw || rect.top >= vh) return false;
    }
    return true;
  }

  function isBlockedContext(event) {
    if (doc.designMode === 'on') return true;
    if (isEditableElement(deepActiveElement())) return true;
    if (event) {
      if (isEditableElement(event.target)) return true;
      if (typeof event.composedPath === 'function') {
        const path = event.composedPath();
        if (path.length && isEditableElement(path[0])) return true;
      }
    }
    return hasOpenOverlay();
  }

  // ---------- Keyboard ----------
  function resolveBinding(event) {
    const code = typeof event.code === 'string' ? event.code : '';
    if (code && CODE_TO_MIDI.has(code)) {
      const midi = CODE_TO_MIDI.get(code);
      const id = 'c:' + code;
      const altIds = [];
      const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
      if (key.length === 1 && KEY_TO_MIDI.get(key) === midi) altIds.push('k:' + key);
      return { midi, id, altIds };
    }
    const key = typeof event.key === 'string' ? event.key.toLowerCase() : '';
    if (key.length === 1 && KEY_TO_MIDI.has(key)) {
      const midi = KEY_TO_MIDI.get(key);
      const id = 'k:' + key;
      const altIds = [];
      if (code && CODE_TO_MIDI.get(code) === midi) altIds.push('c:' + code);
      return { midi, id, altIds };
    }
    return null;
  }

  function focusedPianoKey() {
    const active = deepActiveElement();
    if (
      active &&
      active.nodeType === 1 &&
      active.classList &&
      active.classList.contains('rk-key') &&
      keysLayer.contains(active)
    ) {
      return active;
    }
    return null;
  }

  function onKeyDown(event) {
    if (destroyed) return;
    if (event.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    let midi;
    let id;
    if (isEnterEvent(event)) {
      // Enter plays the focused key only; Space, Esc and arrow keys are never handled here.
      if (event.repeat) return;
      const keyEl = focusedPianoKey();
      if (!keyEl) return;
      midi = keyMidi.get(keyEl);
      if (midi == null) return;
      id = 'e:enter';
    } else {
      const binding = resolveBinding(event);
      if (!binding) return;
      midi = binding.midi;
      id = binding.id;
    }

    // While hidden, typing, or under an open popup/select, let the letter go untouched.
    if (!isShown() || isBlockedContext(event)) return;
    if (event.repeat) return;

    if (keyboardHeld.has(id)) {
      event.preventDefault();
      return;
    }

    event.preventDefault();
    keyboardHeld.set(id, midi);
    pressNote(midi, 'k:' + id);
  }

  function releaseKeyboardSource(id) {
    const midi = keyboardHeld.get(id);
    if (midi == null) return;
    keyboardHeld.delete(id);
    releaseNote(midi, 'k:' + id);
  }

  function onKeyUp(event) {
    if (destroyed) return;
    if (isEnterEvent(event)) {
      releaseKeyboardSource('e:enter');
      return;
    }
    const binding = resolveBinding(event);
    if (!binding) return;
    if (keyboardHeld.has(binding.id)) {
      releaseKeyboardSource(binding.id);
      return;
    }
    for (const altId of binding.altIds) {
      if (keyboardHeld.has(altId)) {
        releaseKeyboardSource(altId);
        return;
      }
    }
    // Synthetic or cross-layout keyup whose code/key token changed mid-press.
    for (const [heldId, heldMidi] of keyboardHeld) {
      if (heldMidi === binding.midi) {
        releaseKeyboardSource(heldId);
        return;
      }
    }
  }

  // ---------- Pointers (mouse, pen, multi-touch, glissando) ----------
  function releasePointer(pointerId) {
    const pointer = pointers.get(pointerId);
    if (!pointer) return;
    pointers.delete(pointerId);
    if (pointer.midi != null) releaseNote(pointer.midi, 'p:' + pointerId);
    clearPointerCapture(pointer);
  }

  function onPointerDown(event) {
    if (destroyed) return;
    if (event.button !== 0) return;
    const keyEl = closestKey(event.target, keysLayer);
    if (!keyEl) return;
    const midi = keyMidi.get(keyEl);
    if (midi == null) return;

    if (pointers.has(event.pointerId)) releasePointer(event.pointerId);
    event.preventDefault();

    // Move keyboard focus onto the played key (useful for Enter / assistive tech).
    try {
      keyEl.focus({ preventScroll: true });
    } catch {
      try {
        keyEl.focus();
      } catch {
        /* ignore */
      }
    }

    let captureEl = null;
    try {
      if (typeof keyEl.setPointerCapture === 'function') {
        keyEl.setPointerCapture(event.pointerId);
        captureEl = keyEl;
      }
    } catch {
      captureEl = null;
    }

    pointers.set(event.pointerId, { id: event.pointerId, midi, keyEl, captureEl });
    pressNote(midi, 'p:' + event.pointerId);
  }

  function onPointerMove(event) {
    const pointer = pointers.get(event.pointerId);
    if (!pointer) return;
    // A mouse that was released outside the window (or missed pointerup) must not stick.
    if (event.pointerType === 'mouse' && event.buttons === 0) {
      releasePointer(event.pointerId);
      return;
    }

    let hit = null;
    try {
      hit = doc.elementFromPoint(event.clientX, event.clientY);
    } catch {
      hit = null;
    }
    const nextKey = closestKey(hit, keysLayer);
    const nextMidi = nextKey ? keyMidi.get(nextKey) : null;
    if (nextMidi === pointer.midi) return;

    const source = 'p:' + event.pointerId;
    if (pointer.midi != null) releaseNote(pointer.midi, source);
    pointer.midi = nextMidi == null ? null : nextMidi;
    pointer.keyEl = nextKey || null;
    if (pointer.midi != null) pressNote(pointer.midi, source);
  }

  function onPointerEnd(event) {
    if (pointers.has(event.pointerId)) releasePointer(event.pointerId);
  }

  function onContextMenu(event) {
    if (closestKey(event.target, keysLayer)) event.preventDefault();
  }

  function onWindowBlur() {
    releaseAll();
  }

  function onPageHide() {
    releaseAll();
  }

  function onVisibilityChange() {
    if (doc.visibilityState === 'hidden' || doc.hidden) releaseAll();
  }

  // ---------- Listeners, observer, teardown ----------
  win.addEventListener('keydown', onKeyDown, { capture: true, passive: false });
  win.addEventListener('keyup', onKeyUp, true);
  win.addEventListener('blur', onWindowBlur);
  win.addEventListener('pagehide', onPageHide);
  win.addEventListener('pointermove', onPointerMove, true);
  win.addEventListener('pointerup', onPointerEnd, true);
  win.addEventListener('pointercancel', onPointerEnd, true);
  win.addEventListener('lostpointercapture', onPointerEnd, true);
  doc.addEventListener('visibilitychange', onVisibilityChange);
  root.addEventListener('pointerdown', onPointerDown);
  root.addEventListener('contextmenu', onContextMenu);

  if (typeof win.IntersectionObserver === 'function') {
    try {
      observer = new win.IntersectionObserver(
        (entries) => {
          const last = entries[entries.length - 1];
          if (last) intersecting = last.isIntersecting;
        },
        { threshold: 0.01 },
      );
      observer.observe(root);
    } catch {
      observer = null;
    }
  }

  function release() {
    releaseAll();
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    releaseAll();
    win.removeEventListener('keydown', onKeyDown, true);
    win.removeEventListener('keyup', onKeyUp, true);
    win.removeEventListener('blur', onWindowBlur);
    win.removeEventListener('pagehide', onPageHide);
    win.removeEventListener('pointermove', onPointerMove, true);
    win.removeEventListener('pointerup', onPointerEnd, true);
    win.removeEventListener('pointercancel', onPointerEnd, true);
    win.removeEventListener('lostpointercapture', onPointerEnd, true);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    root.removeEventListener('pointerdown', onPointerDown);
    root.removeEventListener('contextmenu', onContextMenu);
    if (observer) {
      try {
        observer.disconnect();
      } catch {
        /* ignore */
      }
      observer = null;
    }
    if (root.parentNode) root.parentNode.removeChild(root);
  }

  return { release, destroy };
}
