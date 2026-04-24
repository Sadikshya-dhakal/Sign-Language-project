from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import mediapipe as mp
import cv2, numpy as np, joblib, base64

# ── App setup ──────────────────────────────────────────
# static_folder='frontend' tells Flask where your HTML/CSS/JS files are
app = Flask(__name__, static_folder='statics')
CORS(app)

# ── Load your trained model and scaler ────────────────
model  = joblib.load("mlp_model.pkl")
scaler = joblib.load("scaler.pkl")

# ── Load MediaPipe Hands ──────────────────────────────
hands = mp.solutions.hands.Hands(
    static_image_mode=True,
    max_num_hands=1,
    min_detection_confidence=0.5
)

# ── Serve frontend files ───────────────────────────────

# This serves index.html when you go to http://localhost:5000
@app.route('/')
def index():
    return send_from_directory('statics', 'index.html')

# This serves style.css and script.js when the browser requests them
@app.route('/<path:path>')
def static_files(path):
    return send_from_directory('statics', path)

# ── Predict route ──────────────────────────────────────

@app.route('/predict', methods=['POST'])
def predict():
    data = request.json['image']  # base64 image from frontend

    # Decode base64 image
    img_bytes = base64.b64decode(data.split(',')[1])
    img_array = np.frombuffer(img_bytes, np.uint8)
    img = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
    img = cv2.resize(img, (224, 224))
    rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)

    # Extract 21 hand landmarks (63 features: x, y, z per point)
    result = hands.process(rgb)

    if not result.multi_hand_landmarks:
        return jsonify({'error': 'no hand detected'})

    landmarks = [v for p in result.multi_hand_landmarks[0].landmark
                 for v in (p.x, p.y, p.z)]  # 63 values

    # Scale features and predict
    X = scaler.transform([landmarks])
    proba = model.predict_proba(X)[0]

    # Get top 3 predictions
    top3_idx = proba.argsort()[-3:][::-1]
    top3 = [
        {
            'letter':     model.classes_[i],
            'confidence': round(float(proba[i]) * 100, 1)
        }
        for i in top3_idx
    ]

    return jsonify({
        'letter':     top3[0]['letter'],
        'confidence': top3[0]['confidence'],
        'top3':       top3
    })

# ── Run ───────────────────────────────────────────────
if __name__ == '__main__':
    print("Starting server...")
    print("Open Chrome and go to: http://localhost:5000")
    app.run(port=5000, debug=False)