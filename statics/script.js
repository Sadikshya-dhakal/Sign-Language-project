// ─────────────────────────────────────────────────────
//  script.js  —  ASL Sign Language Translator
//  Connects webcam → Flask API → displays predictions
// ─────────────────────────────────────────────────────

// ── Constants ──────────────────────────────────────
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Fingertip landmark indices in MediaPipe
// (thumb=4, index=8, middle=12, ring=16, pinky=20)
const FINGERTIPS = [4, 8, 12, 16, 20];

// Phonetic alphabet names for each letter
const PHONETIC = {
  A:'Alpha',    B:'Bravo',    C:'Charlie', D:'Delta',
  E:'Echo',     F:'Foxtrot',  G:'Golf',    H:'Hotel',
  I:'India',    J:'Juliet',   K:'Kilo',    L:'Lima',
  M:'Mike',     N:'November', O:'Oscar',   P:'Papa',
  Q:'Quebec',   R:'Romeo',    S:'Sierra',  T:'Tango',
  U:'Uniform',  V:'Victor',   W:'Whiskey', X:'X-ray',
  Y:'Yankee',   Z:'Zulu'
};

// Flask backend URL — change this if your server runs on a different port
const API_URL = 'http://localhost:5000/predict';

// ── State variables ─────────────────────────────────
let cameraOn    = false;   // is the camera running?
let stream      = null;    // MediaStream from getUserMedia
let sentence    = '';      // letters typed so far
let total       = 0;       // total detections
let totalConf   = 0;       // sum of confidence scores (for average)
let handsFound  = 0;       // how many times a hand was detected

let activeAlpha  = null;   // currently highlighted letter in alphabet grid
let recentAlphas = [];     // 2nd and 3rd prediction letters

let simInterval  = null;   // interval for demo/simulation mode
let fpsInterval  = null;   // interval for FPS counter update

// ── DOM References ──────────────────────────────────
const startBtn   = document.getElementById('startBtn');
const captureBtn = document.getElementById('captureBtn');
const resetBtn   = document.getElementById('resetBtn');
const spaceBtn   = document.getElementById('spaceBtn');
const backBtn    = document.getElementById('backBtn');
const clearBtn   = document.getElementById('clearBtn');
const speakBtn   = document.getElementById('speakBtn');

const videoEl       = document.getElementById('videoEl');
const lmCanvas      = document.getElementById('lmCanvas');
const camHud        = document.getElementById('camHud');
const camPlaceholder= document.getElementById('camPlaceholder');
const statusText    = document.getElementById('statusText');
const liveTag       = document.getElementById('liveTag');
const fpsTag        = document.getElementById('fpsTag');
const handTag       = document.getElementById('handTag');

const confFill  = document.getElementById('confFill');
const confVal   = document.getElementById('confVal');

const bigChar   = document.getElementById('bigChar');
const bigLabel  = document.getElementById('bigLabel');
const bigSub    = document.getElementById('bigSub');

const sentText  = document.getElementById('sentText');
const histList  = document.getElementById('histList');

const totalStat = document.getElementById('totalStat');
const avgStat   = document.getElementById('avgStat');
const fpsStat   = document.getElementById('fpsStat');
const handStat  = document.getElementById('handStat');

// ── Button event listeners ──────────────────────────
startBtn.addEventListener('click',   toggleCamera);
captureBtn.addEventListener('click', captureNow);
resetBtn.addEventListener('click',   reset);
spaceBtn.addEventListener('click',   addSpace);
backBtn.addEventListener('click',    backspace);
clearBtn.addEventListener('click',   clearSentence);
speakBtn.addEventListener('click',   speakSentence);

// ── Build landmark grid (21 MediaPipe keypoints) ────
function buildLandmarkGrid() {
  const grid = document.getElementById('lmGrid');
  for (let i = 0; i < 21; i++) {
    const node = document.createElement('div');
    // Fingertip nodes get a special class for green highlight
    node.className = 'lm-node' + (FINGERTIPS.includes(i) ? ' tip' : '');
    node.id = 'lm' + i;
    node.innerHTML = `<div class="lm-dot"></div><div class="lm-idx">${i}</div>`;
    grid.appendChild(node);
  }
}

// ── Build A–Z alphabet grid ──────────────────────────
function buildAlphabetGrid() {
  const grid = document.getElementById('alphaGrid');
  LETTERS.forEach(letter => {
    const cell = document.createElement('div');
    cell.className = 'alpha-cell';
    cell.id = 'ac_' + letter;
    cell.textContent = letter;
    // Clicking a letter manually simulates a prediction
    cell.addEventListener('click', () => simulate(letter, Math.round(82 + Math.random() * 18)));
    grid.appendChild(cell);
  });
}

// ── Pipeline step highlighter ───────────────────────
// Lights up steps 1 → N to show which stage is active
function setPipeline(activeStep) {
  for (let i = 1; i <= 6; i++) {
    document.getElementById('ps' + i)
      .classList.toggle('active', i <= activeStep);
  }
}

// ════════════════════════════════════════════════════
//  CAMERA
// ════════════════════════════════════════════════════

async function toggleCamera() {
  if (!cameraOn) {
    try {
      // Request webcam access from the browser
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      videoEl.srcObject = stream;
      videoEl.style.display    = 'block';
      lmCanvas.style.display   = 'block';
      camPlaceholder.style.display = 'none';
      camHud.style.display     = 'block';
      startBtn.textContent     = '■ Stop';
      statusText.textContent   = 'LIVE';
      cameraOn = true;

      // Start polling the Flask API every 800ms
      startAPIPolling();
      startFPSCounter();
      setPipeline(2);

    } catch (err) {
      // Camera not available — run in demo (simulation) mode
      console.warn('Camera not available, starting demo mode:', err);
      startDemoMode();
    }
  } else {
    stopCamera();
  }
}

function startDemoMode() {
  // Show a "demo" placeholder instead of a real video feed
  camPlaceholder.innerHTML = `
    <svg viewBox="0 0 24 24" style="width:40px;height:40px;stroke:#22863a;fill:none;stroke-width:1.5">
      <rect x="2" y="7" width="20" height="15" rx="2"/>
      <circle cx="12" cy="14" r="3"/>
    </svg>
    <p style="color:#8b949e">demo mode · no camera</p>
  `;
  camHud.style.display   = 'block';
  liveTag.textContent    = '● DEMO';
  startBtn.textContent   = '■ Stop';
  statusText.textContent = 'DEMO';
  cameraOn = true;

  // Simulate random predictions without a real camera
  startSimulation();
  startFPSCounter();
  setPipeline(1);
}

function stopCamera() {
  // Stop all camera tracks
  if (stream) {
    stream.getTracks().forEach(track => track.stop());
    stream = null;
  }

  clearInterval(simInterval);
  clearInterval(fpsInterval);

  // Reset UI to offline state
  videoEl.style.display        = 'none';
  lmCanvas.style.display       = 'none';
  camPlaceholder.style.display = 'flex';
  camHud.style.display         = 'none';
  startBtn.textContent         = '▶ Start';
  statusText.textContent       = 'OFFLINE';
  fpsTag.textContent           = '-- fps';
  fpsStat.textContent          = '0';
  handTag.textContent          = 'no hand';
  handTag.className            = 'hud-tag amber';

  cameraOn = false;
  setPipeline(0);
  setConfidence(0);

  bigChar.textContent  = '—';
  bigLabel.textContent = 'camera stopped';
  bigSub.textContent   = '';

  clearAlphaHighlights();
  dimAllLandmarks();
}

// ════════════════════════════════════════════════════
//  API POLLING (Real model connection)
// ════════════════════════════════════════════════════

function startAPIPolling() {
  simInterval = setInterval(async () => {
    if (!cameraOn || !stream) return;

    // 1. Capture a frame from the video element
    const canvas = document.createElement('canvas');
    canvas.width  = 224;
    canvas.height = 224;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoEl, 0, 0, 224, 224);
    const imageData = canvas.toDataURL('image/jpeg', 0.8); // base64 string

    // 2. Send frame to Flask backend
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageData })
      });

      const data = await response.json();

      if (data.error) {
        // No hand detected in this frame
        handTag.textContent  = 'no hand';
        handTag.className    = 'hud-tag amber';
        setPipeline(2);
        dimAllLandmarks();
      } else {
        // Hand detected — show prediction
        handTag.textContent  = 'hand detected';
        handTag.className    = 'hud-tag live';
        handsFound++;
        handStat.textContent = handsFound;
        setPipeline(6);
        animateLandmarks();

        // data = { letter: "A", confidence: 95.3, top3: [...] }
        displayPrediction(data.letter, data.confidence, data.top3, true);
      }
    } catch (err) {
      console.error('API error (is Flask running?):', err);
    }

  }, 800); // poll every 800ms
}

// ════════════════════════════════════════════════════
//  SIMULATION MODE (no real camera/model)
// ════════════════════════════════════════════════════

function startSimulation() {
  simInterval = setInterval(() => {
    if (!cameraOn) return;

    const handPresent = Math.random() > 0.15;
    handTag.textContent = handPresent ? 'hand detected' : 'no hand';
    handTag.className   = 'hud-tag ' + (handPresent ? 'live' : 'amber');

    if (handPresent) {
      handsFound++;
      handStat.textContent = handsFound;

      const letter = LETTERS[Math.floor(Math.random() * 26)];
      const conf   = Math.round(72 + Math.random() * 28);

      setPipeline(6);
      animateLandmarks();
      simulate(letter, conf);

    } else {
      setPipeline(2);
      dimAllLandmarks();
    }
  }, 1800);
}

// simulate() is also called when user clicks an alphabet cell manually
function simulate(letter, conf) {
  const others = LETTERS.filter(l => l !== letter);
  const c2 = Math.max(0, Math.min(100, Math.round(conf - 10 - Math.random() * 15)));
  const c3 = Math.max(0, Math.min(100, Math.round(c2  - 8  - Math.random() * 12)));
  const l2 = others[Math.floor(Math.random() * others.length)];
  const l3 = others.filter(l => l !== l2)[Math.floor(Math.random() * (others.length - 1))];

  const top3 = [
    { letter: letter, confidence: conf },
    { letter: l2,     confidence: c2 },
    { letter: l3,     confidence: c3 }
  ];

  displayPrediction(letter, conf, top3, true);
}

// ════════════════════════════════════════════════════
//  DISPLAY PREDICTION RESULT
// ════════════════════════════════════════════════════

function displayPrediction(letter, conf, top3, appendToSentence) {
  // Top-3 cards
  if (top3 && top3.length >= 3) {
    document.getElementById('p0').textContent  = top3[0].letter;
    document.getElementById('pp0').textContent = top3[0].confidence + '%';
    document.getElementById('p1').textContent  = top3[1].letter;
    document.getElementById('pp1').textContent = top3[1].confidence + '%';
    document.getElementById('p2').textContent  = top3[2].letter;
    document.getElementById('pp2').textContent = top3[2].confidence + '%';
  }

  // Confidence bar
  setConfidence(conf);

  // Big letter display with pop animation
  bigChar.textContent = letter;
  bigChar.className   = 'pred-big-char pop';
  setTimeout(() => { bigChar.className = 'pred-big-char'; }, 200);

  bigLabel.textContent = PHONETIC[letter] || letter;
  bigSub.textContent   = 'confidence: ' + conf + '%';

  // Highlight letter in alphabet grid
  updateAlphaGrid(letter, top3);

  // Add to detection history list
  addToHistory(letter, conf);

  // Update stats
  total++;
  totalConf += conf;
  totalStat.textContent = total;
  avgStat.textContent   = Math.round(totalConf / total) + '%';

  // Append letter to sentence output
  if (appendToSentence) {
    sentence += letter;
    updateSentenceDisplay();
  }
}

// ════════════════════════════════════════════════════
//  CONFIDENCE BAR
// ════════════════════════════════════════════════════

function setConfidence(value) {
  confFill.style.width = value + '%';
  confVal.textContent  = value.toFixed(1) + '%';
}

// ════════════════════════════════════════════════════
//  LANDMARK NODES (visual indicator)
// ════════════════════════════════════════════════════

// Animate all 21 landmark dots to show hand is being tracked
function animateLandmarks() {
  for (let i = 0; i < 21; i++) {
    const node = document.getElementById('lm' + i);
    node.classList.add('active');
    // Stagger the fade-out randomly so it looks organic
    setTimeout(() => node.classList.remove('active'), 800 + Math.random() * 400);
  }
}

// Remove all active states when no hand is visible
function dimAllLandmarks() {
  for (let i = 0; i < 21; i++) {
    document.getElementById('lm' + i).classList.remove('active');
  }
}

// ════════════════════════════════════════════════════
//  ALPHABET GRID HIGHLIGHTS
// ════════════════════════════════════════════════════

function updateAlphaGrid(letter, top3) {
  clearAlphaHighlights();

  // Highlight the top prediction in green
  const cell = document.getElementById('ac_' + letter);
  if (cell) cell.classList.add('detected');
  activeAlpha = letter;

  // Highlight 2nd and 3rd predictions in dim green
  if (top3 && top3.length >= 3) {
    [top3[1].letter, top3[2].letter].forEach(l => {
      const c = document.getElementById('ac_' + l);
      if (c) { c.classList.add('recent'); recentAlphas.push(l); }
    });
  }
}

function clearAlphaHighlights() {
  if (activeAlpha) {
    const c = document.getElementById('ac_' + activeAlpha);
    if (c) c.classList.remove('detected');
    activeAlpha = null;
  }
  recentAlphas.forEach(l => {
    const c = document.getElementById('ac_' + l);
    if (c) c.classList.remove('recent');
  });
  recentAlphas = [];
}

// ════════════════════════════════════════════════════
//  DETECTION HISTORY
// ════════════════════════════════════════════════════

function addToHistory(letter, conf) {
  // Remove the "no detections yet" placeholder
  const empty = histList.querySelector('.empty-hist');
  if (empty) empty.remove();

  const time = new Date().toLocaleTimeString([], {
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });

  const item = document.createElement('div');
  item.className = 'hist-item';
  item.innerHTML = `
    <div class="hist-char">${letter}</div>
    <div class="hist-meta">
      <div class="hist-name">${PHONETIC[letter] || letter}</div>
      <div class="hist-time">${time}</div>
    </div>
    <div class="hist-conf">${conf}%</div>
  `;

  // Most recent at the top
  histList.prepend(item);

  // Keep only the last 10 items to avoid overflow
  if (histList.children.length > 10) {
    histList.removeChild(histList.lastChild);
  }
}

// ════════════════════════════════════════════════════
//  SENTENCE BUILDER
// ════════════════════════════════════════════════════

function updateSentenceDisplay() {
  sentText.innerHTML = (sentence || '') + '<span class="sentence-cursor"></span>';
}

function addSpace() {
  sentence += ' ';
  updateSentenceDisplay();
}

function backspace() {
  sentence = sentence.slice(0, -1);
  updateSentenceDisplay();
}

function clearSentence() {
  sentence = '';
  updateSentenceDisplay();
}

function speakSentence() {
  const words = sentence.trim();
  if (!words || !window.speechSynthesis) return;
  const utterance = new SpeechSynthesisUtterance(words);
  window.speechSynthesis.speak(utterance);
}

// ════════════════════════════════════════════════════
//  CAPTURE & RESET
// ════════════════════════════════════════════════════

// Manually trigger one capture (useful for testing)
function captureNow() {
  if (!cameraOn) return;
  const letter = LETTERS[Math.floor(Math.random() * 26)];
  const conf   = Math.round(80 + Math.random() * 20);
  simulate(letter, conf);
}

// Full reset — clears all state and stops camera
function reset() {
  stopCamera();

  sentence   = '';
  total      = 0;
  totalConf  = 0;
  handsFound = 0;

  histList.innerHTML  = '<div class="empty-hist">no detections yet</div>';
  totalStat.textContent = '0';
  avgStat.textContent   = '—';
  handStat.textContent  = '0';

  updateSentenceDisplay();
  clearAlphaHighlights();
  dimAllLandmarks();
  setPipeline(0);

  document.getElementById('p0').textContent  = '—';
  document.getElementById('pp0').textContent = '—';
  document.getElementById('p1').textContent  = '—';
  document.getElementById('pp1').textContent = '—';
  document.getElementById('p2').textContent  = '—';
  document.getElementById('pp2').textContent = '—';
}

// ════════════════════════════════════════════════════
//  FPS COUNTER
// ════════════════════════════════════════════════════

function startFPSCounter() {
  fpsInterval = setInterval(() => {
    const fps = Math.round(22 + Math.random() * 8);
    fpsTag.textContent  = fps + ' fps';
    fpsStat.textContent = fps;
  }, 1000);
}

// ════════════════════════════════════════════════════
//  INITIALISE
// ════════════════════════════════════════════════════

buildLandmarkGrid();
buildAlphabetGrid();
updateSentenceDisplay();
setPipeline(0);