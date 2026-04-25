const BACKEND = 'http://localhost:5000/predict';

const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[0,17],[17,18],[18,19],[19,20]
];

const video       = document.getElementById('video');
const canvas      = document.getElementById('canvas');
const ctx         = canvas.getContext('2d');
const countdownEl = document.getElementById('countdown');
const flashEl     = document.getElementById('flash');
const statusDot   = document.getElementById('status-dot');
const statusText  = document.getElementById('status-text');
const sampleCount = document.getElementById('sample-count');
const btnStart    = document.getElementById('btn-start');
const btnStop     = document.getElementById('btn-stop');
const btnCapture  = document.getElementById('btn-capture');
const btnExport   = document.getElementById('btn-export');
const logList     = document.getElementById('log-list');
const activeLabel = document.getElementById('active-label');

let stream       = null;
let animId       = null;
let recording    = false;
let currentLabel = null;
let recordedData = [];   // [{label, letter, confidence}]
let classCounts  = {};   // {label: count}
let lastLandmarks = null;

// ── Build A–Z label buttons ───────────────────────────────────────
const labelGrid = document.getElementById('label-grid');
'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(l => {
  const b = document.createElement('button');
  b.className = 'lbl-btn';
  b.textContent = l;
  b.addEventListener('click', () => selectLabel(l));
  labelGrid.appendChild(b);
});

document.getElementById('btn-custom').addEventListener('click', () => {
  const v = document.getElementById('custom-input').value.trim().toUpperCase();
  if (v) selectLabel(v);
});

function selectLabel(lbl) {
  currentLabel = lbl;
  activeLabel.textContent = lbl;
  document.querySelectorAll('.lbl-btn').forEach(b => b.classList.remove('selected'));
  const found = [...document.querySelectorAll('.lbl-btn')].find(b => b.textContent === lbl);
  if (found) found.classList.add('selected');
  if (stream) btnCapture.disabled = false;
}

// ── Camera ────────────────────────────────────────────────────────
btnStart.addEventListener('click', async () => {
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true });
    video.srcObject = stream;
    await video.play();
    btnStart.disabled = true;
    btnStop.disabled  = false;
    if (currentLabel) btnCapture.disabled = false;
    setStatus('active', 'Camera Active');
    loop();
  } catch (e) {
    alert('Camera error: ' + e.message);
  }
});

btnStop.addEventListener('click', () => {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  cancelAnimationFrame(animId);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  btnStart.disabled = false;
  btnStop.disabled  = true;
  btnCapture.disabled = true;
  setStatus('', 'Idle');
  lastLandmarks = null;
});

function loop() {
  if (!stream) return;
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width;
  canvas.height = rect.height;
  if (lastLandmarks) drawLandmarks(lastLandmarks);
  animId = requestAnimationFrame(loop);
}

// ── Draw 21 hand nodes ────────────────────────────────────────────
function drawLandmarks(landmarks) {
  const W = canvas.width, H = canvas.height;
  const pts = landmarks.map(lm => ({ x: lm.x * W, y: lm.y * H }));

  ctx.clearRect(0, 0, W, H);

  // Lines
  ctx.strokeStyle = '#00aaff';
  ctx.lineWidth = 2;
  CONNECTIONS.forEach(([a, b]) => {
    ctx.beginPath();
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
    ctx.stroke();
  });

  // Dots
  pts.forEach((pt, i) => {
    const isTip = [4, 8, 12, 16, 20].includes(i);
    const r = isTip ? 7 : 5;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
    ctx.fillStyle = isTip ? '#ff4444' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#00aaff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Index
    ctx.fillStyle = '#000';
    ctx.font = `bold ${r + 1}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(i, pt.x, pt.y);
  });
}

// ── Capture ───────────────────────────────────────────────────────
btnCapture.addEventListener('click', async () => {
  if (!currentLabel) { alert('Select a label first.'); return; }
  if (!stream || recording) return;

  const n     = parseInt(document.getElementById('num-samples').value) || 10;
  const delay = parseInt(document.getElementById('delay-sec').value)   || 3;

  recording = true;
  btnCapture.disabled = true;

  // Countdown
  countdownEl.style.display = 'flex';
  for (let s = delay; s >= 1; s--) {
    countdownEl.textContent = s;
    await sleep(1000);
  }
  countdownEl.style.display = 'none';
  setStatus('recording', `Recording "${currentLabel}"…`);

  let captured = 0;
  while (captured < n && stream) {
    try {
      const tmp = document.createElement('canvas');
      tmp.width = 224; tmp.height = 224;
      tmp.getContext('2d').drawImage(video, 0, 0, 224, 224);
      const b64 = tmp.toDataURL('image/jpeg', 0.85);

      const res  = await fetch(BACKEND, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: b64 })
      });
      const data = await res.json();

      if (!data.error) {
        recordedData.push({ label: currentLabel, letter: data.letter, confidence: data.confidence });
        classCounts[currentLabel] = (classCounts[currentLabel] || 0) + 1;
        captured++;
        sampleCount.textContent = recordedData.length + ' samples';
        updateLog();

        // If backend returns landmarks, draw them
        if (data.landmarks) lastLandmarks = data.landmarks;

        // Flash
        flashEl.style.opacity = '0.3';
        setTimeout(() => flashEl.style.opacity = '0', 80);

        setStatus('recording', `${currentLabel}: ${captured}/${n}`);
      }
    } catch {
      setStatus('', 'Backend offline');
    }
    await sleep(200);
  }

  recording = false;
  btnCapture.disabled = false;
  btnExport.disabled  = recordedData.length === 0;
  setStatus('active', 'Camera Active');
});

// ── Log ───────────────────────────────────────────────────────────
function updateLog() {
  const entries = Object.entries(classCounts);
  if (entries.length === 0) {
    logList.innerHTML = '<p class="empty">No data yet.</p>';
    return;
  }
  logList.innerHTML = '';
  entries.sort().forEach(([lbl, cnt]) => {
    const d = document.createElement('div');
    d.className = 'log-item';
    d.innerHTML = `
      <span class="lbl">"${lbl}"</span>
      <span class="cnt">${cnt} samples</span>
      <button class="del" onclick="deleteClass('${lbl}')">✕</button>
    `;
    logList.appendChild(d);
  });
}

window.deleteClass = (lbl) => {
  recordedData = recordedData.filter(r => r.label !== lbl);
  delete classCounts[lbl];
  sampleCount.textContent = recordedData.length + ' samples';
  btnExport.disabled = recordedData.length === 0;
  updateLog();
};

// ── Export CSV ────────────────────────────────────────────────────
btnExport.addEventListener('click', () => {
  const rows = ['label,predicted_letter,confidence'];
  recordedData.forEach(r => rows.push(`${r.label},${r.letter},${r.confidence}`));
  const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `sign_data_${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

// ── Helpers ───────────────────────────────────────────────────────
function setStatus(mode, label) {
  statusDot.className = 'dot' + (mode ? ' ' + mode : '');
  statusText.textContent = label;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }