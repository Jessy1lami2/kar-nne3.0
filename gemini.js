const faceContainer = document.getElementById('face-container');
const hudFrame = document.getElementById('hud-frame');
const visionStatus = document.getElementById('vision-status');
const statusBar = document.getElementById('status-bar');
const subtitles = document.getElementById('subtitles');
const pupils = document.querySelectorAll('.pupil');

const camBtn = document.getElementById('cam-btn');
const cameraPip = document.getElementById('camera-pip');
const webcam = document.getElementById('webcam');
const overlayCanvas = document.getElementById('overlay-canvas');

const settingsBtn = document.getElementById('settings-btn');
const settingsModal = document.getElementById('settings-modal');
const apiKeyInput = document.getElementById('api-key-input');
const saveSettingsBtn = document.getElementById('save-settings-btn');

// Nettoyage de l'ancienne clé Groq si présente
localStorage.removeItem('groq_api_key');

let GEMINI_API_KEY = localStorage.getItem('gemini_api_key') || '';
apiKeyInput.value = GEMINI_API_KEY;

let cameraActive = false;
let faceDetected = false;
let modelsLoaded = false;
let detectionInterval = null;
let lastGreetingTime = 0;

let geminiHistory = [];

const SYSTEM_INSTRUCTION = `Tu es un petit robot compagnon expressif, drôle et un peu sarcastique (style Éeemix) équipé d'une caméra.
Commence TOUJOURS ta réponse par une balise parmi : [NEUTRAL], [HAPPY], [ANGRY], [SURPRISED].
Si une image de la caméra est fournie, réagis naturellement à ce que tu vois en 1 à 2 phrases courtes adaptées à l'oral.`;

// --- PARAMÈTRES API ---
settingsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  settingsModal.classList.remove('hidden');
});

saveSettingsBtn.addEventListener('click', () => {
  GEMINI_API_KEY = apiKeyInput.value.trim();
  localStorage.setItem('gemini_api_key', GEMINI_API_KEY);
  settingsModal.classList.add('hidden');
  setEmotion('happy');
  statusBar.textContent = "Clé Gemini enregistrée ! Touche l'écran pour parler.";
  subtitles.textContent = "";
});

// --- CAMÉRA & SUIVI FACIAL ---
camBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  if (cameraActive) {
    stopCamera();
  } else {
    await startCamera();
  }
});

async function startCamera() {
  visionStatus.textContent = "ACTIVATION CAMÉRA...";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: 320, height: 240 },
      audio: false
    });

    webcam.srcObject = stream;
    cameraActive = true;
    camBtn.classList.add('active');
    cameraPip.classList.remove('hidden');
    visionStatus.textContent = "CAMÉRA ACTIVE (CHARGEMENT DÉTECTION...)";

    if (!modelsLoaded && typeof faceapi !== 'undefined') {
      const MODEL_URL = 'https://justadudewhohacks.github.io/face-api.js/models';
      await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      modelsLoaded = true;
    }

    visionStatus.textContent = "RECONNAISSANCE FACIALE ACTIVE... [RECHERCHE]";
    startFaceTracking();
  } catch (err) {
    console.error(err);
    visionStatus.textContent = "CAMÉRA BLOQUÉE (AUTORISE L'ACCÈS)";
  }
}

function stopCamera() {
  cameraActive = false;
  camBtn.classList.remove('active');
  cameraPip.classList.add('hidden');
  hudFrame.classList.remove('face-detected');
  clearInterval(detectionInterval);
  if (webcam.srcObject) {
    webcam.srcObject.getTracks().forEach(track => track.stop());
  }
  pupils.forEach(p => p.style.transform = 'translate(0px, 0px)');
  visionStatus.textContent = "CAMÉRA INACTIVE (CLIQUE SUR 📷)";
}

function startFaceTracking() {
  const ctx = overlayCanvas.getContext('2d');
  overlayCanvas.width = webcam.videoWidth || 320;
  overlayCanvas.height = webcam.videoHeight || 240;

  detectionInterval = setInterval(async () => {
    if (!cameraActive || !modelsLoaded || webcam.readyState < 2) return;

    const detection = await faceapi.detectSingleFace(
      webcam,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 160, scoreThreshold: 0.4 })
    );

    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    if (detection) {
      const box = detection.box;
      ctx.strokeStyle = '#00ff88';
      ctx.lineWidth = 3;
      ctx.strokeRect(box.x, box.y, box.width, box.height);

      const faceCenterX = box.x + box.width / 2;
      const faceCenterY = box.y + box.height / 2;
      const offsetX = ((overlayCanvas.width / 2 - faceCenterX) / (overlayCanvas.width / 2)) * 22;
      const offsetY = ((faceCenterY - overlayCanvas.height / 2) / (overlayCanvas.height / 2)) * 18;

      pupils.forEach(p => {
        p.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
      });

      if (!faceDetected) {
        faceDetected = true;
        hudFrame.classList.add('face-detected');
        visionStatus.textContent = "RECONNAISSANCE FACIALE ACTIVE... [VISAGE DÉTECTÉ]";

        const now = Date.now();
        if (GEMINI_API_KEY && now - lastGreetingTime > 45000 && !isListening) {
          lastGreetingTime = now;
          askGemini("Tu viens de me voir apparaître devant ta caméra ! Fais-moi une remarque courte et drôle sur ce que tu vois.", true);
        }
      }
    } else if (faceDetected) {
      faceDetected = false;
      hudFrame.classList.remove('face-detected');
      visionStatus.textContent = "RECONNAISSANCE FACIALE ACTIVE... [AUCUN VISAGE]";
      pupils.forEach(p => p.style.transform = 'translate(0px, 0px)');
    }
  }, 250);
}

function captureFrameRawBase64() {
  if (!cameraActive || webcam.readyState < 2) return null;
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = 480;
  tempCanvas.height = 360;
  const ctx = tempCanvas.getContext('2d');
  ctx.drawImage(webcam, 0, 0, tempCanvas.width, tempCanvas.height);
  const dataUrl = tempCanvas.toDataURL('image/jpeg', 0.7);
  return dataUrl.split(',')[1];
}

// --- EXPRESSIONS ---
function setEmotion(emotion) {
  faceContainer.className = `emotion-${emotion}`;
}

// --- MICROPHONE ---
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition;
let isListening = false;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = 'fr-FR';
  recognition.interimResults = false;

  recognition.onstart = () => {
    isListening = true;
    setEmotion('listening');
    statusBar.textContent = "Je t'écoute...";
  };

  recognition.onresult = async (event) => {
    const userText = event.results[0][0].transcript;
    subtitles.textContent = `"${userText}"`;
    await askGemini(userText, cameraActive);
  };

  recognition.onerror = (event) => {
    isListening = false;
    setEmotion('neutral');
    statusBar.textContent = "Erreur micro (" + event.error + "). Touche pour réessayer.";
  };

  recognition.onend = () => { isListening = false; };
} else {
  statusBar.textContent = "Micro non supporté (utilise Chrome sur PC ou Safari sur iPhone).";
}

faceContainer.addEventListener('click', () => {
  if (!GEMINI_API_KEY) {
    settingsModal.classList.remove('hidden');
    return;
  }
  if (isListening) return;
  window.speechSynthesis.cancel();
  faceContainer.classList.remove('speaking');
  try { recognition.start(); } catch (e) { console.error(e); }
});

// --- APPEL API GOOGLE GEMINI (AVEC BASCULE AUTOMATIQUE DE MODÈLE) ---
async function callGeminiModel(modelName, payload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${GEMINI_API_KEY}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  return { ok: response.ok, status: response.status, data };
}

async function askGemini(userMessage, includeImage = false) {
  setEmotion('thinking');
  statusBar.textContent = includeImage ? "Analyse visuelle Gemini..." : "Réflexion...";

  const rawBase64 = includeImage ? captureFrameRawBase64() : null;

  const currentParts = [{ text: userMessage }];
  if (rawBase64) {
    currentParts.push({
      inline_data: {
        mime_type: "image/jpeg",
        data: rawBase64
      }
    });
  }

  const contentsToSend = [
    ...geminiHistory.slice(-10),
    { role: "user", parts: currentParts }
  ];

  const payload = {
    system_instruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
    contents: contentsToSend,
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 150
    }
  };

  try {
    let result = await callGeminiModel("gemini-2.5-flash", payload);

    // Si 2.5-flash n'est pas trouvé sur cette clé, bascule automatique sur 2.0-flash
    if (!result.ok && result.status === 404) {
      result = await callGeminiModel("gemini-2.0-flash", payload);
    }

    if (!result.ok) {
      throw new Error(result.data.error?.message || "Erreur API Gemini");
    }

    const rawReply = result.data.candidates[0].content.parts[0].text;

    geminiHistory.push({ role: "user", parts: [{ text: userMessage }] });
    geminiHistory.push({ role: "model", parts: [{ text: rawReply }] });

    let emotion = "neutral";
    let cleanText = rawReply;
    const match = rawReply.match(/^\[(NEUTRAL|HAPPY|ANGRY|SURPRISED)\]/i);
    if (match) {
      emotion = match[1].toLowerCase();
      cleanText = rawReply.replace(match[0], '').trim();
    }

    setEmotion(emotion);
    subtitles.textContent = cleanText;
    speak(cleanText);
  } catch (error) {
    console.error(error);
    setEmotion('angry');
    statusBar.textContent = "Erreur Gemini (vérifie ta clé dans ⚙️)";
    subtitles.textContent = error.message;
  }
}

// --- VOIX ---
function speak(text) {
  statusBar.textContent = "En train de parler...";
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'fr-FR';
  utterance.pitch = 1.15;
  utterance.rate = 1.05;

  utterance.onstart = () => faceContainer.classList.add('speaking');
  utterance.onend = () => {
    faceContainer.classList.remove('speaking');
    statusBar.textContent = "Touche l'écran pour parler";
    setTimeout(() => { if (!isListening) setEmotion('neutral'); }, 3000);
  };
  window.speechSynthesis.speak(utterance);
}