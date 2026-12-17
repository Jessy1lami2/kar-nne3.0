const STORAGE_KEYS = {
  apiKey: "eva_gemini_api_key",
  model: "eva_gemini_model",
  memory: "eva_memory_history_v1"
};

const ALLOWED_MODELS = [
  "gemini-2.5-flash",
  "gemini-flash-latest",
  "gemini-3-flash-preview"
];

const TEXT_MIME_TYPES = [
  "text/plain",
  "text/markdown",
  "text/csv",
  "text/html",
  "text/css",
  "application/json",
  "application/javascript"
];

const TEXT_EXTENSIONS = /\.(txt|md|json|js|css|html|csv|log|py|xml|yaml|yml)$/i;

const dom = {
  connDot: document.getElementById("conn-dot"),
  btnCamera: document.getElementById("btn-camera"),
  btnMic: document.getElementById("btn-mic"),
  btnMemory: document.getElementById("btn-memory"),
  btnSettings: document.getElementById("btn-settings"),
  cameraPip: document.getElementById("camera-pip"),
  cameraVideo: document.getElementById("camera-video"),
  visionCanvas: document.getElementById("vision-canvas"),
  faceReticle: document.getElementById("face-reticle"),
  faceLabel: document.getElementById("face-label"),
  faceContainer: document.getElementById("face-container"),
  eyes: Array.from(document.querySelectorAll(".eye")),
  pupils: Array.from(document.querySelectorAll(".pupil")),
  micHint: document.getElementById("mic-hint"),
  dialogueBox: document.getElementById("dialogue-box"),
  statusBar: document.getElementById("status-bar"),
  filePreviewBar: document.getElementById("file-preview-bar"),
  filePreviewName: document.getElementById("file-preview-name"),
  clearFileBtn: document.getElementById("clear-file-btn"),
  fileInput: document.getElementById("file-input"),
  btnAttach: document.getElementById("btn-attach"),
  textInputBar: document.getElementById("text-input-bar"),
  chatTextInput: document.getElementById("chat-text-input"),
  settingsModal: document.getElementById("settings-modal"),
  closeSettings: document.getElementById("close-settings"),
  apiKeyInput: document.getElementById("api-key-input"),
  modelSelect: document.getElementById("model-select"),
  saveSettingsBtn: document.getElementById("save-settings-btn"),
  memoryModal: document.getElementById("memory-modal"),
  closeMemory: document.getElementById("close-memory"),
  memoryList: document.getElementById("memory-list"),
  clearMemoryBtn: document.getElementById("clear-memory-btn")
};

let state = {
  apiKey: localStorage.getItem(STORAGE_KEYS.apiKey) || "",
  model: ALLOWED_MODELS.includes(localStorage.getItem(STORAGE_KEYS.model))
    ? localStorage.getItem(STORAGE_KEYS.model)
    : "gemini-2.5-flash",
  memory: loadMemory(),
  cameraStream: null,
  visionTimer: null,
  faceDetector: null,
  prevFrameGray: null,
  faceDetected: false,
  lastGreetTime: 0,
  recognition: null,
  listening: false,
  attachedFile: null,
  busy: false
};

function loadMemory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.memory);
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.slice(-12) : [];
  } catch {
    return [];
  }
}

function saveMemory() {
  localStorage.setItem(STORAGE_KEYS.memory, JSON.stringify(state.memory.slice(-12)));
}

function setStatus(text) {
  if (dom.statusBar) {
    dom.statusBar.textContent = text;
  }
}

function updateConnectionBadge() {
  const ready = Boolean(state.apiKey && state.apiKey.trim().length > 10);
  if (dom.connDot) {
    dom.connDot.classList.toggle("online", ready);
    dom.connDot.classList.toggle("offline", !ready);
    dom.connDot.title = ready ? `Prêt (${state.model})` : "Clé API manquante";
  }
  if (!state.busy) {
    setStatus(
      ready
        ? `KEEMIX-BOT PRÊT • ${state.model.toUpperCase()}`
        : "CLÉ API REQUISE • CLIQUE SUR CLÉ API"
    );
  }
}

function setEmotion(emotion) {
  if (!dom.faceContainer) return;
  dom.faceContainer.classList.remove(
    "emotion-neutral",
    "emotion-happy",
    "emotion-angry",
    "emotion-surprised"
  );
  dom.faceContainer.classList.add(`emotion-${emotion || "neutral"}`);
}

function movePupilsNormalized(nx, ny) {
  const clampedX = Math.max(-1, Math.min(1, nx));
  const clampedY = Math.max(-1, Math.min(1, ny));
  dom.pupils.forEach((pupil) => {
    pupil.style.transform = `translate(${(clampedX * 9).toFixed(1)}px, ${(clampedY * 9).toFixed(1)}px)`;
  });
}

function appendBubble(role, text) {
  if (!dom.dialogueBox || !text) return;
  const div = document.createElement("div");
  div.className = `bubble ${role === "user" ? "user" : "eva"}`;
  div.textContent = text;
  dom.dialogueBox.appendChild(div);
  dom.dialogueBox.scrollTop = dom.dialogueBox.scrollHeight;
}

function speakText(text) {
  if (!("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "fr-FR";
  utter.onstart = () => dom.faceContainer && dom.faceContainer.classList.add("speaking");
  utter.onend = () => dom.faceContainer && dom.faceContainer.classList.remove("speaking");
  utter.onerror = () => dom.faceContainer && dom.faceContainer.classList.remove("speaking");
  window.speechSynthesis.speak(utter);
}

function clearAttachedFile() {
  state.attachedFile = null;
  if (dom.fileInput) dom.fileInput.value = "";
  if (dom.filePreviewName) dom.filePreviewName.textContent = "";
  if (dom.filePreviewBar) dom.filePreviewBar.classList.add("hidden");
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.split(",")[1] || "");
    };
    reader.onerror = () => reject(new Error("Lecture du fichier impossible."));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Lecture texte impossible."));
    reader.readAsText(file);
  });
}

async function buildFileParts(file) {
  if (!file) return [];
  const maxBytes = 8 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error("Fichier trop volumineux (limite 8 Mo).");
  }

  const isText =
    TEXT_MIME_TYPES.includes(file.type) ||
    file.type.startsWith("text/") ||
    TEXT_EXTENSIONS.test(file.name);

  if (isText) {
    const rawText = await readFileAsText(file);
    const snippet = rawText.slice(0, 25000);
    return [{ text: `[Fichier joint : ${file.name}]\n\`\`\`\n${snippet}\n\`\`\`` }];
  }

  const mimeType = file.type || "application/octet-stream";
  const base64Data = await readFileAsBase64(file);
  return [{ inlineData: { mimeType, data: base64Data } }];
}

function captureCameraFrameBase64() {
  if (!state.cameraStream || !dom.cameraVideo || dom.cameraVideo.readyState < 2) {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 240;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(dom.cameraVideo, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
  return dataUrl.split(",")[1] || null;
}

function initFaceDetectorIfAvailable() {
  if ("FaceDetector" in window && !state.faceDetector) {
    try {
      state.faceDetector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
    } catch {
      state.faceDetector = null;
    }
  }
}

function updateReticle(box, labelText) {
  if (!dom.faceReticle || !dom.cameraPip) return;
  if (!box) {
    dom.faceReticle.classList.add("hidden");
    return;
  }
  const pipW = dom.cameraPip.clientWidth || 176;
  const pipH = dom.cameraPip.clientHeight || 132;
  const mirroredLeftPct = (1 - (box.x + box.w)) * 100;
  dom.faceReticle.style.left = `${Math.max(2, Math.min(65, mirroredLeftPct))}%`;
  dom.faceReticle.style.top = `${Math.max(6, Math.min(68, box.y * 100))}%`;
  dom.faceReticle.style.width = `${Math.max(24, Math.min(70, box.w * 100))}%`;
  dom.faceReticle.style.height = `${Math.max(24, Math.min(72, box.h * 100))}%`;
  if (dom.faceLabel && labelText) {
    dom.faceLabel.textContent = labelText;
  }
  dom.faceReticle.classList.remove("hidden");
}

function onTargetAcquired(normX, normY, modeLabel) {
  movePupilsNormalized(normX, normY);
  if (!state.faceDetected) {
    state.faceDetected = true;
    setEmotion("happy");
    setTimeout(() => {
      if (!state.busy) setEmotion("neutral");
    }, 1200);
    const now = Date.now();
    if (now - state.lastGreetTime > 25000) {
      state.lastGreetTime = now;
      appendBubble("eva", `Cible détectée (${modeLabel}). Je te vois !`);
    }
  }
}

async function processVisionFrame() {
  if (!state.cameraStream || !dom.cameraVideo || dom.cameraVideo.readyState < 2) return;

  const vw = dom.cameraVideo.videoWidth || 320;
  const vh = dom.cameraVideo.videoHeight || 240;

  if (state.faceDetector) {
    try {
      const faces = await state.faceDetector.detect(dom.cameraVideo);
      if (faces && faces.length > 0) {
        const f = faces[0].boundingBox;
        const centerX = (f.x + f.width / 2) / vw;
        const centerY = (f.y + f.height / 2) / vh;
        const mirroredNormX = (0.5 - centerX) * 2;
        const normY = (centerY - 0.5) * 2;
        updateReticle(
          { x: f.x / vw, y: f.y / vh, w: f.width / vw, h: f.height / vh },
          "VISAGE VERROUILLÉ"
        );
        onTargetAcquired(mirroredNormX, normY, "FaceID");
        return;
      }
    } catch {
      // Repli automatique sur l'analyse optique locale
    }
  }

  if (!dom.visionCanvas) return;
  const sw = 64;
  const sh = 48;
  dom.visionCanvas.width = sw;
  dom.visionCanvas.height = sh;
  const ctx = dom.visionCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  ctx.clearRect(0, 0, sw, sh);
  ctx.drawImage(dom.cameraVideo, 0, 0, sw, sh);
  const frame = ctx.getImageData(0, 0, sw, sh).data;
  const currentGray = new Uint8Array(sw * sh);

  let sumX = 0;
  let sumY = 0;
  let motionCount = 0;
  let minX = sw;
  let minY = sh;
  let maxX = 0;
  let maxY = 0;

  for (let i = 0, p = 0; i < frame.length; i += 4, p++) {
    const gray = (frame[i] * 0.299 + frame[i + 1] * 0.587 + frame[i + 2] * 0.114) | 0;
    currentGray[p] = gray;
    if (state.prevFrameGray) {
      const diff = Math.abs(gray - state.prevFrameGray[p]);
      if (diff > 22) {
        const x = p % sw;
        const y = (p / sw) | 0;
        sumX += x;
        sumY += y;
        motionCount++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  state.prevFrameGray = currentGray;

  if (motionCount >= 18) {
    const avgX = sumX / motionCount / sw;
    const avgY = sumY / motionCount / sh;
    const boxW = Math.max(0.2, (maxX - minX) / sw);
    const boxH = Math.max(0.24, (maxY - minY) / sh);
    updateReticle(
      {
        x: Math.max(0, avgX - boxW / 2),
        y: Math.max(0, avgY - boxH / 2),
        w: boxW,
        h: boxH
      },
      "SUIVI OPTIQUE"
    );
    onTargetAcquired((0.5 - avgX) * 2, (avgY - 0.5) * 2, "Capteur Optique");
  } else {
    state.faceDetected = false;
    updateReticle(null);
  }
}

async function toggleCamera() {
  if (state.cameraStream) {
    if (state.visionTimer) {
      clearInterval(state.visionTimer);
      state.visionTimer = null;
    }
    state.cameraStream.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
    state.prevFrameGray = null;
    state.faceDetected = false;
    updateReticle(null);
    if (dom.cameraVideo) dom.cameraVideo.srcObject = null;
    if (dom.cameraPip) dom.cameraPip.classList.add("hidden");
    if (dom.btnCamera) dom.btnCamera.classList.remove("active");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 320 }, height: { ideal: 240 } },
      audio: false
    });
    state.cameraStream = stream;
    initFaceDetectorIfAvailable();
    if (dom.cameraVideo) dom.cameraVideo.srcObject = stream;
    if (dom.cameraPip) dom.cameraPip.classList.remove("hidden");
    if (dom.btnCamera) dom.btnCamera.classList.add("active");
    state.visionTimer = setInterval(processVisionFrame, 180);
  } catch {
    appendBubble("eva", "Accès caméra refusé ou indisponible sur cet appareil.");
  }
}

function stopVoiceInput() {
  if (state.recognition) {
    try {
      state.recognition.stop();
    } catch {
      // Ignore stop errors
    }
  }
  state.listening = false;
  if (dom.faceContainer) dom.faceContainer.classList.remove("listening");
  if (dom.btnMic) dom.btnMic.classList.remove("active");
  if (dom.micHint) dom.micHint.textContent = "Clique sur le visage ou sur Micro pour parler";
}

function toggleVoiceInput() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    appendBubble("eva", "Micro non supporté sur ce navigateur. Utilise le champ texte en bas.");
    return;
  }

  if (state.listening) {
    stopVoiceInput();
    return;
  }

  const recognition = new SpeechRecognition();
  recognition.lang = "fr-FR";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  state.recognition = recognition;

  state.listening = true;
  if (dom.faceContainer) dom.faceContainer.classList.add("listening");
  if (dom.btnMic) dom.btnMic.classList.add("active");
  if (dom.micHint) dom.micHint.textContent = "Micro actif — parle maintenant...";

  recognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || "";
    if (transcript) {
      sendToGemini(transcript);
    }
  };

  recognition.onerror = () => {
    appendBubble("eva", "Erreur micro : vérifie l'autorisation microphone du navigateur.");
    stopVoiceInput();
  };

  recognition.onend = () => {
    stopVoiceInput();
  };

  try {
    recognition.start();
  } catch {
    stopVoiceInput();
  }
}

async function requestGeminiWithRetry(initialModel, bodyPayload) {
  const orderedModels = [
    initialModel,
    ...ALLOWED_MODELS.filter((m) => m !== initialModel)
  ];
  const delaysMs = [1500, 3000, 6000];
  let lastError =
    "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.";

  for (const currentModel of orderedModels) {
    for (let attempt = 0; attempt <= delaysMs.length; attempt++) {
      setStatus(
        attempt === 0
          ? `RÉFLEXION • ${currentModel.toUpperCase()}...`
          : `RELANCE ${attempt}/${delaysMs.length} • ${currentModel.toUpperCase()}...`
      );

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        currentModel
      )}:generateContent?key=${encodeURIComponent(state.apiKey)}`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload)
      });

      const data = await response.json().catch(() => ({}));
      const rawMessage = data.error?.message || `Erreur HTTP ${response.status}`;
      const isOverloaded =
        response.status === 503 ||
        response.status === 429 ||
        /high demand|overloaded|unavailable/i.test(rawMessage);

      if (response.ok) {
        return { data, usedModel: currentModel };
      }

      lastError = `[HTTP ${response.status} • ${currentModel}] ${rawMessage}`;

      if (!isOverloaded) {
        throw new Error(lastError);
      }

      if (attempt < delaysMs.length) {
        await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt]));
      }
    }
  }

  throw new Error(lastError);
}

async function sendToGemini(userText) {
  const cleanText = (userText || "").trim();
  const pendingFile = state.attachedFile;
  if ((!cleanText && !pendingFile) || state.busy) return;

  if (!state.apiKey) {
    appendBubble("eva", "Ajoute d'abord ta clé API Gemini dans le menu Clé API.");
    openModal(dom.settingsModal);
    return;
  }

  state.busy = true;
  const displayUserMsg = pendingFile
    ? `${cleanText || "Analyse ce fichier"} [📎 ${pendingFile.name}]`
    : cleanText;
  appendBubble("user", displayUserMsg);

  const contents = state.memory.slice(-8).map((item) => ({
    role: item.role === "user" ? "user" : "model",
    parts: [{ text: item.text }]
  }));

  const currentParts = [{ text: cleanText || "Analyse ce fichier et résume-le en français." }];

  try {
    if (pendingFile) {
      const fileParts = await buildFileParts(pendingFile);
      currentParts.push(...fileParts);
      clearAttachedFile();
    }

    const frameBase64 = captureCameraFrameBase64();
    if (frameBase64) {
      currentParts.push({
        inlineData: {
          mimeType: "image/jpeg",
          data: frameBase64
        }
      });
    }
    contents.push({ role: "user", parts: currentParts });

    const { data, usedModel } = await requestGeminiWithRetry(state.model, {
      systemInstruction: {
        parts: [
          {
            text: "Tu es Éva, une assistante robotique inspirée de l'univers Kéemix, réactive, dynamique et concise en français. Garde des réponses claires et naturelles."
          }
        ]
      },
      contents
    });

    const replyText =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "Je n'ai pas pu générer de réponse.";

    state.memory.push({ role: "user", text: displayUserMsg });
    state.memory.push({ role: "model", text: replyText });
    saveMemory();

    setEmotion("happy");
    appendBubble("eva", `${replyText} (${usedModel})`);
    speakText(replyText);
    setTimeout(() => setEmotion("neutral"), 2200);
  } catch (err) {
    setEmotion("angry");
    appendBubble("eva", `Erreur : ${err.message}`);
    setTimeout(() => setEmotion("neutral"), 2500);
  } finally {
    state.busy = false;
    updateConnectionBadge();
  }
}

function openModal(modalEl) {
  if (!modalEl) return;
  if (modalEl === dom.settingsModal) {
    dom.apiKeyInput.value = state.apiKey;
    dom.modelSelect.value = state.model;
  } else if (modalEl === dom.memoryModal) {
    renderMemoryModal();
  }
  modalEl.classList.remove("hidden");
}

function closeModal(modalEl) {
  if (modalEl) modalEl.classList.add("hidden");
}

function renderMemoryModal() {
  if (!dom.memoryList) return;
  if (!state.memory.length) {
    dom.memoryList.textContent = "Aucun souvenir enregistré pour le moment.";
    return;
  }
  dom.memoryList.innerHTML = "";
  state.memory.forEach((entry) => {
    const line = document.createElement("p");
    line.textContent = `${entry.role === "user" ? "Toi" : "Éva"} : ${entry.text}`;
    dom.memoryList.appendChild(line);
  });
}

function bindEvents() {
  if (dom.textInputBar) {
    dom.textInputBar.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = dom.chatTextInput ? dom.chatTextInput.value : "";
      if (!val.trim() && !state.attachedFile) return;
      if (dom.chatTextInput) dom.chatTextInput.value = "";
      sendToGemini(val);
    });
  }

  if (dom.btnAttach && dom.fileInput) {
    dom.btnAttach.addEventListener("click", () => dom.fileInput.click());
    dom.fileInput.addEventListener("change", () => {
      const file = dom.fileInput.files?.[0] || null;
      if (!file) return;
      state.attachedFile = file;
      if (dom.filePreviewName) {
        dom.filePreviewName.textContent = `📎 ${file.name} (${Math.max(1, Math.round(file.size / 1024))} Ko)`;
      }
      if (dom.filePreviewBar) dom.filePreviewBar.classList.remove("hidden");
    });
  }

  if (dom.clearFileBtn) {
    dom.clearFileBtn.addEventListener("click", clearAttachedFile);
  }

  if (dom.faceContainer) {
    dom.faceContainer.addEventListener("click", toggleVoiceInput);
    dom.faceContainer.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        toggleVoiceInput();
      }
    });
  }

  if (dom.btnMic) dom.btnMic.addEventListener("click", toggleVoiceInput);
  if (dom.btnCamera) dom.btnCamera.addEventListener("click", toggleCamera);
  if (dom.btnSettings) dom.btnSettings.addEventListener("click", () => openModal(dom.settingsModal));
  if (dom.closeSettings) dom.closeSettings.addEventListener("click", () => closeModal(dom.settingsModal));

  if (dom.saveSettingsBtn) {
    dom.saveSettingsBtn.addEventListener("click", () => {
      state.apiKey = (dom.apiKeyInput?.value || "").trim();
      const chosenModel = dom.modelSelect?.value;
      state.model = ALLOWED_MODELS.includes(chosenModel) ? chosenModel : "gemini-2.5-flash";
      localStorage.setItem(STORAGE_KEYS.apiKey, state.apiKey);
      localStorage.setItem(STORAGE_KEYS.model, state.model);
      closeModal(dom.settingsModal);
      updateConnectionBadge();
      if (state.apiKey) {
        appendBubble("eva", `Configuration enregistrée (${state.model}).`);
      }
    });
  }

  if (dom.btnMemory) dom.btnMemory.addEventListener("click", () => openModal(dom.memoryModal));
  if (dom.closeMemory) dom.closeMemory.addEventListener("click", () => closeModal(dom.memoryModal));

  if (dom.clearMemoryBtn) {
    dom.clearMemoryBtn.addEventListener("click", () => {
      state.memory = [];
      saveMemory();
      renderMemoryModal();
    });
  }

  document.addEventListener("mousemove", (e) => {
    if (state.faceDetected) return;
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    movePupilsNormalized((e.clientX - cx) / cx, (e.clientY - cy) / cy);
  });

  setInterval(() => {
    dom.eyes.forEach((eye) => eye.classList.add("blink"));
    setTimeout(() => {
      dom.eyes.forEach((eye) => eye.classList.remove("blink"));
    }, 130);
  }, 4200);
}

bindEvents();
updateConnectionBadge();