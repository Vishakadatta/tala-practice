import { TALAS, expandTala } from './talas.js?v=5';
import * as engine from './engine.js?v=5';
import { initAudio, getContext, setVolume, loadSamples } from './audio.js?v=5';

const LOAD_ERROR = 'Tabla sounds could not load. Check your connection and press Start again.';
const BLOCKED_ERROR = 'The browser is blocking sound. Press Stop, then Start again.';
const AUDIO_CHECK_MS = 1000;

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

let currentTala = null;
let playing = false;
let handsLoaded = false;

const handsStub = {
  init() { return Promise.reject(new Error('hands module unavailable')); },
  setPose() {}, schedulePose() {}, settle() {},
  setClock() {}, resize() {}, setVisible() {}, resetView() {},
  isReady() { return false; },
};
let hands = handsStub;

function getNadaiValue() {
  const checked = $('input[name="nadai"]:checked');
  return checked ? parseInt(checked.value) : 1;
}

function updateSegPill(fieldset) {
  const options = [...fieldset.querySelectorAll('.seg-option')];
  const checked = fieldset.querySelector('input:checked');
  if (!checked) return;
  const index = options.indexOf(checked.closest('.seg-option'));
  const pill = fieldset.querySelector('.seg-pill');
  const count = options.length;
  pill.style.width = `${100 / count}%`;
  pill.style.transform = `translateX(${index * 100}%)`;
}

function updateTalaPill() {
  const list = $('#tala-list');
  const pill = list.querySelector('.tala-pill');
  const active = list.querySelector('li.active');
  if (!pill || !active) {
    if (pill) pill.style.opacity = '0';
    return;
  }
  pill.style.height = `${active.offsetHeight}px`;
  pill.style.transform = `translateY(${active.offsetTop}px)`;
  pill.style.opacity = '1';
}

function animateToggle(track) {
  track.classList.add('is-sliding');
  setTimeout(() => track.classList.remove('is-sliding'), 120);
}

function textSpan(className, text) {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

async function boot() {
  const canvas = $('#scene');
  const wrap = $('#canvas-wrap');
  const placeholder = $('#canvas-placeholder');

  buildSidebar();
  wireControls();

  const samplesLoaded = loadSamples().catch(err => {
    console.error('Tabla samples failed to load:', err);
    showSoundError(LOAD_ERROR);
  });

  selectTala(TALAS[0]);

  $('#btn-start').disabled = true;

  let handsOk = false;
  try {
    hands = await import('../../js/hands.js?v=5');
    await Promise.all([hands.init(canvas), samplesLoaded]);
    handsOk = true;
  } catch (err) {
    console.error('Hand models failed to load:', err);
    if (!handsOk) hands = handsStub;
  }

  if (handsOk) {
    handsLoaded = true;
    const ro = new ResizeObserver(() => {
      hands.resize(wrap.clientWidth, wrap.clientHeight);
    });
    ro.observe(wrap);
    hands.setPose('REST');
  } else if (!handsLoaded) {
    placeholder.textContent = 'Hand models could not load.';
    placeholder.classList.add('is-error');
  }

  canvas.classList.add('is-ready');
  if (!placeholder.classList.contains('is-error')) {
    placeholder.classList.add('is-faded');
  }
  $('#btn-start').disabled = false;
}

function buildSidebar() {
  const list = $('#tala-list');

  const pill = document.createElement('div');
  pill.className = 'tala-pill';
  list.appendChild(pill);

  for (const tala of TALAS) {
    const li = document.createElement('li');
    li.append(textSpan('tala-item-name', tala.name), textSpan('tala-item-hi', tala.nameHi));
    li.dataset.id = tala.id;
    li.addEventListener('click', () => { selectTala(tala); collapseSidebarOnMobile(); });
    list.appendChild(li);
  }

  $('#sidebar-toggle').addEventListener('click', () => {
    $('#sidebar').classList.toggle('open');
    setTimeout(updateTalaPill, 220);
  });

  window.addEventListener('resize', updateTalaPill);
}

function collapseSidebarOnMobile() {
  if (window.innerWidth <= 768) {
    $('#sidebar').classList.remove('open');
  }
}

function selectTala(tala) {
  currentTala = tala;
  if (playing) stopPlayback();

  $$('#tala-list li').forEach(li => {
    li.classList.toggle('active', li.dataset.id === tala.id);
  });
  updateTalaPill();

  $('#tala-name').textContent = `${tala.name}`;
  $('#tala-name-hi').textContent = tala.nameHi;

  const structure = tala.vibhags.join('+');
  const markerStr = tala.markers.join(' ');
  $('#tala-info').textContent = `${tala.matras} matras · ${structure} · ${markerStr}`;

  const thekaStr = [];
  let idx = 0;
  for (const size of tala.vibhags) {
    thekaStr.push(tala.theka.slice(idx, idx + size).join(' '));
    idx += size;
  }
  $('#theka-display').textContent = thekaStr.join(' | ');

  buildBeatStrip(tala);
  engine.setTala(tala);

  if (handsLoaded) hands.setPose('REST');
}

function buildBeatStrip(tala) {
  const strip = $('#anga-strip');
  strip.replaceChildren();

  const beats = expandTala(tala, engine.getKalai());
  let currentVibhag = -1;
  let groupDiv = null;
  let beatsDiv = null;

  for (const beat of beats) {
    if (beat.angaIndex !== currentVibhag) {
      currentVibhag = beat.angaIndex;
      groupDiv = document.createElement('div');
      groupDiv.className = 'anga-group';

      const label = document.createElement('span');
      label.className = 'anga-group-label';
      const m = tala.markers[currentVibhag];
      label.textContent = m;
      if (m === '0') label.classList.add('khali-marker');
      else if (m === '×') label.classList.add('sam-marker');
      groupDiv.appendChild(label);

      beatsDiv = document.createElement('div');
      beatsDiv.className = 'anga-beats';
      groupDiv.appendChild(beatsDiv);

      strip.appendChild(groupDiv);
    }

    const cell = document.createElement('div');
    cell.className = 'beat-cell';
    cell.dataset.beat = beat.index;

    const num = document.createElement('span');
    num.className = 'beat-num';
    num.textContent = beat.index + 1;
    cell.appendChild(num);

    const bol = document.createElement('span');
    bol.className = 'beat-bol';
    bol.textContent = beat.bol;
    cell.appendChild(bol);

    const nadai = getNadaiValue();
    const dots = document.createElement('div');
    dots.className = 'sub-dots';
    for (let i = 1; i < nadai; i++) {
      dots.appendChild(document.createElement('span'));
    }
    cell.appendChild(dots);

    beatsDiv.appendChild(cell);
  }

  $('#anga-label').textContent = '';
}

function scheduleUI(beatIndex, beat, time) {
  const ctx = getContext();
  if (!ctx) return;

  const poseOf = b => (b.gesture === 'NONE' ? 'REST' : b.gesture);
  hands.schedulePose(poseOf(beat), time);

  const beats = engine.getBeats();
  hands.schedulePose(poseOf(beats[(beatIndex + 1) % beats.length]), time + 60 / engine.getBpm(), true);

  const delay = Math.max(0, (time - ctx.currentTime) * 1000);
  setTimeout(() => {
    if (!playing) return;

    $$('.beat-cell').forEach(c => c.classList.remove('active'));
    const cell = $(`.beat-cell[data-beat="${beatIndex}"]`);
    if (cell) cell.classList.add('active');

    $('#anga-label').textContent = beat.angaName;
  }, delay);
}

function showSoundError(message) {
  const el = $('#sound-error');
  el.textContent = message;
  el.hidden = false;
}

async function startPlayback() {
  const ctx = initAudio();
  const button = $('#btn-start');
  button.disabled = true;
  try {
    await loadSamples();
  } catch (err) {
    console.error('Tabla samples failed to load:', err);
    showSoundError(LOAD_ERROR);
    return;
  } finally {
    button.disabled = false;
  }
  $('#sound-error').hidden = true;

  hands.setClock(() => ctx.currentTime);
  engine.onBeatCallback(scheduleUI);
  engine.start();
  playing = true;
  button.textContent = 'Stop';

  setTimeout(() => {
    if (playing && ctx.state !== 'running') showSoundError(BLOCKED_ERROR);
  }, AUDIO_CHECK_MS);
}

function stopPlayback() {
  engine.stop();
  playing = false;
  $('#btn-start').textContent = 'Start';
  $$('.beat-cell').forEach(c => c.classList.remove('active'));
  $('#anga-label').textContent = '';
  hands.settle();
}

function wireControls() {
  $('#btn-start').addEventListener('click', () => {
    if (playing) stopPlayback();
    else startPlayback();
  });

  $$('.tempo-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const delta = parseInt(btn.dataset.delta);
      const next = Math.max(30, Math.min(160, engine.getBpm() + delta));
      engine.setBpm(next);
      $('#tempo-display').textContent = `${next} BPM`;
    });
  });

  const nadaiSeg = $('#nadai-seg');
  updateSegPill(nadaiSeg);
  nadaiSeg.addEventListener('change', e => {
    engine.setNadai(parseInt(e.target.value));
    if (currentTala) buildBeatStrip(currentTala);
    updateSegPill(nadaiSeg);
  });

  $('#volume').addEventListener('input', e => {
    setVolume(parseFloat(e.target.value) / 100);
  });

  $('#hands-toggle').addEventListener('change', e => {
    animateToggle(e.target.nextElementSibling);
    hands.setVisible(e.target.checked);
  });

  $('#reset-view').addEventListener('click', () => hands.resetView());

  document.addEventListener('keydown', e => {
    if (e.code === 'Space' && e.target === document.body) {
      e.preventDefault();
      $('#btn-start').click();
    }
  });

  if (location.search.includes('debug')) {
    const poses = ['REST', 'CLAP', 'FINGER_LITTLE', 'FINGER_RING', 'FINGER_MIDDLE',
      'FINGER_INDEX', 'FINGER_THUMB', 'WAVE'];
    document.addEventListener('keydown', e => {
      const i = parseInt(e.key, 10);
      if (!playing && i >= 0 && i < poses.length) hands.setPose(poses[i]);
    });
  }
}

boot();
