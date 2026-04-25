const BACKEND = 'http://localhost:5000/predict';

// MediaPipe hand connections
const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[0,17],[17,18],[18,19],[19,20]
];

const video     = document.getElementById('video');
const canvas    = document.getElementById('canvas');
const ctx       = canvas.getContext('2d');
const noHand    = document.getElementById('no-hand');
const predLetter= document.getElementById('pred-letter');
const predConf  = document.getElementById('pred-conf');
const sentence  = document.getElementById('sentence');
const btnStart  = document.getElementById('btn-start');
const btnStop   = document.getElementById('btn-stop');
const btnAdd    = document.getElementById('btn-add');
const btnClear  = document.getElementById('btn-clear');

let stream = null;
let animId = null;
let busy   = false;
let currentLetter = null;
let text = '';
let lastLandmarks = null;

// ── Start / Stop ──────────────────────────────────────
btnStart.addEventListener('click', async () => {
  try {
    // Step 1: Ask permission first
    await navigator.mediaDevices.getUserMedia({ video: true });

    // Step 2: Get all cameras
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videoDevices = devices.filter(d => d.kind === 'videoinput');

    console.log("Available cameras:", videoDevices);

    // Step 3: Prefer laptop camera
    let selectedDevice = videoDevices.find(d =>
      d.label.toLowerCase().includes('integrated') ||
      d.label.toLowerCase().includes('webcam') ||
      d.label.toLowerCase().includes('hd')
    );

    // Fallback
    if (!selectedDevice) {
      selectedDevice = videoDevices[0];
    }

    console.log("Using camera:", selectedDevice.label);

    // Step 4: Start stream
    stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: selectedDevice.deviceId }
    });

    video.srcObject = stream;
    await video.play();

    btnStart.disabled = true;
    btnStop.disabled  = false;
    btnAdd.disabled   = false;

    loop();

  } catch (e) {
    alert('Could not access camera: ' + e.message);
  }
});

btnStop.addEventListener('click', () => {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  cancelAnimationFrame(animId);

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  btnStart.disabled = false;
  btnStop.disabled  = true;
  btnAdd.disabled   = true;

  lastLandmarks = null;
  currentLetter = null;

  predLetter.textContent = '?';
  predConf.textContent   = '—';
  noHand.style.display   = 'none';

  clearTop3();
});

// ── Render loop ───────────────────────────────────────
function loop() {
  if (!stream) return;

  const rect = canvas.getBoundingClientRect();
  canvas.width  = rect.width;
  canvas.height = rect.height;

  if (lastLandmarks) drawLandmarks(lastLandmarks);

  if (!busy) predict();

  animId = requestAnimationFrame(loop);
}

// ── Send frame to backend ─────────────────────────────
async function predict() {
  busy = true;

  try {
    const tmp = document.createElement('canvas');
    tmp.width = 224;
    tmp.height = 224;

    tmp.getContext('2d').drawImage(video, 0, 0, 224, 224);
    const b64 = tmp.toDataURL('image/jpeg', 0.8);

    const res = await fetch(BACKEND, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ image: b64 })
    });

    const data = await res.json();

    if (data.error) {
      noHand.style.display = 'block';
      predLetter.textContent = '?';
      predConf.textContent   = 'No hand';

      lastLandmarks = null;
      currentLetter = null;

      clearTop3();
    } else {
      noHand.style.display = 'none';

      currentLetter = data.letter;
      predLetter.textContent = data.letter;
      predConf.textContent   = data.confidence + '%';

      updateTop3(data.top3);

      if (data.landmarks) lastLandmarks = data.landmarks;
    }

  } catch (e) {
    console.log("Backend error:", e);
  }

  busy = false;
}

// ── Draw landmarks ────────────────────────────────────
function drawLandmarks(landmarks) {
  const W = canvas.width;
  const H = canvas.height;

  const pts = landmarks.map(lm => ({
    x: lm.x * W,
    y: lm.y * H
  }));

  ctx.clearRect(0, 0, W, H);

  ctx.lineWidth = 2;
  ctx.strokeStyle = '#00aaff';

  CONNECTIONS.forEach(([a, b]) => {
    ctx.beginPath();
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
    ctx.stroke();
  });

  pts.forEach((pt, i) => {
    const isTip = [4, 8, 12, 16, 20].includes(i);
    const radius = isTip ? 7 : 5;

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);

    ctx.fillStyle = isTip ? '#ff4444' : '#ffffff';
    ctx.fill();

    ctx.strokeStyle = '#00aaff';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#000';
    ctx.font = `bold ${radius + 1}px Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(i, pt.x, pt.y);
  });
}

// ── Top-3 display ─────────────────────────────────────
function updateTop3(top3) {
  [1,2,3].forEach((n,i) => {
    const item = top3[i] || { letter: '—', confidence: 0 };

    document.getElementById(`t${n}-l`).textContent = item.letter;
    document.getElementById(`t${n}-c`).textContent =
      item.letter !== '—' ? item.confidence + '%' : '0%';
  });
}

function clearTop3() {
  [1,2,3].forEach(n => {
    document.getElementById(`t${n}-l`).textContent = '—';
    document.getElementById(`t${n}-c`).textContent = '0%';
  });
}

// ── Sentence builder ──────────────────────────────────
btnAdd.addEventListener('click', () => {
  if (currentLetter) {
    text += currentLetter;
    sentence.textContent = text || '_';
  }
});

btnClear.addEventListener('click', () => {
  text = '';
  sentence.textContent = '_';
});

document.addEventListener('keydown', e => {
  if (e.code === 'Space' && !btnAdd.disabled) {
    e.preventDefault();
    btnAdd.click();
  }

  if (e.code === 'Backspace') {
    text = text.slice(0, -1);
    sentence.textContent = text || '_';
  }
});