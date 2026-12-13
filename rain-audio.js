(() => {
  'use strict';

  const toggle = document.getElementById('soundToggle');
  const home = document.getElementById('home');
  const status = document.getElementById('soundStatus');
  if (!toggle || !home) return;

  let player;
  let timer;

  // Two speeds of the same stereo rain field keep the close patter and
  // the softer, more distant rain from audibly repeating together.
  function rain(ctx, output) {
    const rate = 24000;
    const bed = ctx.createBuffer(2, rate * 7, rate);
    for (let ch = 0; ch < 2; ch++) {
      const samples = bed.getChannelData(ch);
      let dark = 0, bright = 0, low = 0, patter = 0;
      for (let i = 0; i < samples.length; i++) {
        const noise = Math.random() * 2 - 1;
        dark += 0.08 * (noise - dark);
        bright += 0.56 * (noise - bright);
        low += 0.024 * (dark - low);
        if (Math.random() < 0.004) patter += Math.random() ** 3 * 0.15;
        patter *= 0.996;
        samples[i] = 0.16 * (dark - low) + (0.026 + patter) * bright;
      }
    }
    for (const speed of [1, 0.613]) {
      const source = ctx.createBufferSource();
      source.buffer = bed;
      source.playbackRate.value = speed;
      source.loop = true;
      source.connect(output);
      source.start(0, Math.random() * bed.duration);
    }
  }

  // A brief splash followed by the rising pitch of a trapped air bubble.
  function drop({ ctx, output }, pan, volume) {
    const rate = 24000;
    const buffer = ctx.createBuffer(1, rate * 0.25, rate);
    const samples = buffer.getChannelData(0);
    const pitch = 360 + Math.random() * 680;
    let noise = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate;
      noise += 0.4 * (Math.random() * 2 - 1 - noise);
      const splash = noise * Math.exp(-65 * t);
      const tone = Math.sin(2 * Math.PI * pitch * t * (1 + 2.4 * t));
      samples[i] = volume * (splash + tone * 0.55 * Math.exp(-34 * t)) * Math.min(1, t * 700);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    if (ctx.createStereoPanner) {
      const spatial = ctx.createStereoPanner();
      spatial.pan.value = pan;
      source.connect(spatial).connect(output);
    } else {
      source.connect(output);
    }
    source.start();
  }

  function scheduleDrop() {
    timer = setTimeout(() => {
      if (!player || document.hidden) return;
      drop(player, Math.random() * 1.6 - 0.8, 0.035 + Math.random() * 0.055);
      scheduleDrop();
    }, 350 + Math.random() ** 2 * 3100);
  }

  function updateButton() {
    toggle.setAttribute('aria-pressed', String(!!player));
    toggle.title = player ? '关闭雨林声' : '开启雨林声';
    toggle.setAttribute('aria-label', toggle.title);
  }

  function stop(fade = true) {
    if (!player) return;
    clearTimeout(timer);
    const { ctx, output } = player;
    player = null;
    updateButton();
    if (fade && ctx.state === 'running' && !document.hidden) {
      output.gain.setTargetAtTime(0, ctx.currentTime, 0.025);
      setTimeout(() => ctx.close(), 150);
    } else if (ctx.state !== 'closed') {
      ctx.close();
    }
  }

  function failed() {
    stop();
    if (status) status.textContent = '暂时无法播放雨林声，请检查浏览器的音频权限。';
  }

  toggle.addEventListener('click', () => {
    if (player) return stop();
    if (status) status.textContent = '';
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      const ctx = new Audio();
      const output = ctx.createGain();
      player = { ctx, output };
      ctx.resume().catch(() => { if (player?.ctx === ctx) failed(); });
      output.gain.value = 0;
      output.connect(ctx.destination);
      rain(ctx, output);
      output.gain.setTargetAtTime(0.64, ctx.currentTime, 0.22);
      scheduleDrop();
      updateButton();
    } catch {
      failed();
    }
  });

  home.addEventListener('click', event => {
    if (!player || event.target.closest('a, button, input, [role="button"]')) return;
    const bounds = home.getBoundingClientRect();
    const pan = (event.clientX - bounds.left) / bounds.width * 2 - 1;
    drop(player, pan * 0.85, 0.32);
  });

  document.addEventListener('visibilitychange', () => {
    if (!player) return;
    clearTimeout(timer);
    const { ctx } = player;
    if (document.hidden) {
      ctx.suspend().catch(() => { if (player?.ctx === ctx) failed(); });
    } else {
      ctx.resume().catch(() => { if (player?.ctx === ctx) failed(); });
      scheduleDrop();
    }
  });
  window.addEventListener('pagehide', () => stop(false));
  updateButton();
})();
