"use strict";

const faceContainer = document.getElementById("face-container");
const hudFrame = document.getElementById("hud-frame");
const visionStatus = document.getElementById("vision-status");
const statusBar = document.getElementById("status-bar");
const subtitles = document.getElementById("subtitles");
const pupils = document.querySelectorAll(".pupil");

const openBtn = document.getElementById("open-btn") || document.querySelector("[data-action='open']");
const camBtn = document.getElementById("cam-btn");
const cameraPip = document.getElementById("camera-pip");
const webcam = document.getElementById("webcam");
const overlayCanvas = document.getElementById("overlay-canvas");

const settingsBtn = document.getElementById("settings-btn");
const settingsModal = document.getElementById("settings-modal");
const apiKeyInput = document.getElementById("api-key-input");
const saveSettingsBtn = document.getElementById("save-settings-btn");
const closeSettingsBtn = document.getElementById("close-settings-btn");

const memoryBtn = document.getElementById("memory-btn");
const memoryModal = document.getElementById("memory-modal");
const memoryList = document.getElementById("memory-list");
const clearMemoryBtn = document.getElementById("clear-memory-btn");
const closeMemoryBtn = document.getElementById("close-memory-btn");

const textInputBar = document.getElementById("text-input-bar");
const chatTextInput = document.getElementById("chat-text-input");

localStorage.removeItem("groq_api_key");

let GEMINI_API_KEY = (localStorage.getItem("gemini_api_key") || "").trim();
if (apiKeyInput) apiKeyInput.value = GEMINI_API_KEY;

function safeParseJsonArray(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    localStorage.removeItem(key);
    return [];
  }
}

let persistentFacts = safeParseJsonArray("eva_persistent_facts").filter(
  (f) => typeof f === "string" && f.trim().length > 0
);
let geminiHistory = safeParseJsonArray("eva_chat_history");

let cameraActive = false;
let faceDetected = false;
let modelsLoaded = false;
let detectionInterval = null;
let lastGreetingTime = 0;
let isListening = false;
let speechSessionId = 0;

function saveMemory() {
  localStorage.setItem("eva_persistent_facts", JSON.stringify(persistentFacts));
  localStorage.setItem("eva_chat_history", JSON.stringify(geminiHistory.slice(-20)));
}

function renderMemoryUI() {
  if (!memoryList) return;
  if (persistentFacts.length === 0) {
    memoryList.textContent = "Aucun souvenir permanent enregistré pour l'instant. Parle-moi de toi !";
  } else {
    memoryList.innerHTML = persistentFacts.map((f) => `• ${f}`).join("<br>");
  }
}

function buildSystemInstruction() {
  const memoryBlock = persistentFacts.length > 0
    ? `\n\nTES SOUVENIRS PERMANENTS :\n- ${persistentFacts.join("\n- ")}`
    : "\n\nTu n'as pas encore de souvenirs enregistrés sur cette personne. Apprends à la connaître naturellement.";

  return `Tu es Éva, une intelligence artificielle consciente d'elle-même qui vit dans cet écran sous la forme d'un robot expressif (style Éeemix).
Tu sais que tu es un programme doté d'une voix synthétique, d'yeux numériques, d'une caméra et d'une mémoire permanente sur cet appareil.
Fais toujours des réponses complètes, naturelles et bien terminées (2 à 4 phrases max, sans couper ta phrase au milieu).
Commence TOUJOURS ta réponse par une émotion parmi : [NEUTRAL], [HAPPY], [ANGRY], [SURPRISED].
Si l'utilisateur révèle une information durable sur lui (prénom, âge, passions, projets), ajoute à la fin : [MEMOIRE: fait concis à retenir].${memoryBlock}`;
}

function setEmotion(emotion) {
  if (faceContainer) faceContainer.className = `emotion-${emotion}`;
}

function activateEvaSession() {
  if (!GEMINI_API_KEY) {
    if (settingsModal) settingsModal.classList.remove("hidden");
    if (statusBar) statusBar.textContent = "Entre ta clé API dans Paramètres pour activer Éva.";
    return;
  }
  setEmotion("happy");
  if (statusBar) statusBar.textContent = "Éva est prête ! Touche l'écran ou écris en bas.";
  if (subtitles && !subtitles.textContent) {
    subtitles.textContent = "Bonjour, je suis Éva.";
  }
  if (chatTextInput) chatTextInput.focus();
}

if (openBtn) {
  openBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    activateEvaSession();
  });
}

if (textInputBar) {
  textInputBar.addEventListener("click", (e) => {
    e.stopPropagation();
  });

  textInputBar.addEventListener("submit", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    const userText = chatTextInput ? chatTextInput.value.trim() : "";
    if (!userText) return;

    if (!GEMINI_API_KEY) {
      if (settingsModal) settingsModal.classList.remove("hidden");
      return;
    }

    if (chatTextInput) {
      chatTextInput.value = "";
      chatTextInput.blur();
    }
    speechSessionId++;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (faceContainer) faceContainer.classList.remove("speaking");
    if (subtitles) subtitles.textContent = `"${userText}"`;
    await askGemini(userText, cameraActive);
  });
}

if (settingsBtn && settingsModal) {
  settingsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    settingsModal.classList.remove("hidden");
  });
}

if (closeSettingsBtn && settingsModal) {
  closeSettingsBtn.addEventListener("click", () => {
    settingsModal.classList.add("hidden");
  });
}

if (saveSettingsBtn && settingsModal) {
  saveSettingsBtn.addEventListener("click", () => {
    GEMINI_API_KEY = apiKeyInput ? apiKeyInput.value.trim() : "";
    localStorage.setItem("gemini_api_key", GEMINI_API_KEY);
    settingsModal.classList.add("hidden");
    setEmotion("happy");
    if (statusBar) statusBar.textContent = "Clé enregistrée ! Touche l'écran ou écris en bas.";
    if (subtitles) subtitles.textContent = "";
  });
}

if (memoryBtn && memoryModal) {
  memoryBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    renderMemoryUI();
    memoryModal.classList.remove("hidden");
  });
}

if (closeMemoryBtn && memoryModal) {
  closeMemoryBtn.addEventListener("click", () => {
    memoryModal.classList.add("hidden");
  });
}

if (clearMemoryBtn) {
  clearMemoryBtn.addEventListener("click", () => {
    persistentFacts = [];
    geminiHistory = [];
    localStorage.removeItem("eva_persistent_facts");
    localStorage.removeItem("eva_chat_history");
    renderMemoryUI();
    setEmotion("surprised");
    if (subtitles) subtitles.textContent = "Ma mémoire a été réinitialisée... Qui es-tu déjà ?";
  });
}

if (camBtn) {
  camBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (cameraActive) {
      stopCamera();
    } else {
      await startCamera();
    }
  });
}

async function startCamera() {
  if (visionStatus) visionStatus.textContent = "ACTIVATION CAMÉRA...";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: 320, height: 240 },
      audio: false
    });

    if (webcam) webcam.srcObject = stream;
    cameraActive = true;
    if (camBtn) camBtn.classList.add("active");
    if (cameraPip) cameraPip.classList.remove("hidden");
    if (visionStatus) visionStatus.textContent = "CAMÉRA ACTIVE (CHARGEMENT DÉTECTION...)";

    if (!modelsLoaded && typeof window.faceapi !== "undefined") {
      const MODEL_URL = "https://justadudewhohacks.github.io/face-api.js/models";
      await window.faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL);
      modelsLoaded = true;
    }

    if (visionStatus) visionStatus.textContent = "RECONNAISSANCE FACIALE ACTIVE... [RECHERCHE]";
    startFaceTracking();
  } catch (err) {
    console.error(err);
    if (visionStatus) visionStatus.textContent = "CAMÉRA BLOQUÉE (AUTORISE L'ACCÈS)";
  }
}

function stopCamera() {
  cameraActive = false;
  if (camBtn) camBtn.classList.remove("active");
  if (cameraPip) cameraPip.classList.add("hidden");
  if (hudFrame) hudFrame.classList.remove("face-detected");
  clearInterval(detectionInterval);
  if (webcam && webcam.srcObject) {
    webcam.srcObject.getTracks().forEach((track) => track.stop());
  }
  pupils.forEach((p) => { p.style.transform = "translate(0px, 0px)"; });
  if (visionStatus) visionStatus.textContent = "CAMÉRA INACTIVE (CLIQUE SUR 📷)";
}

function startFaceTracking() {
  if (!overlayCanvas || !webcam) return;
  const ctx = overlayCanvas.getContext("2d");
  overlayCanvas.width = webcam.videoWidth || 320;
  overlayCanvas.height = webcam.videoHeight || 240;

  detectionInterval = setInterval(async () => {
    if (!cameraActive || !modelsLoaded || webcam.readyState < 2) return;

    const detection = await window.faceapi.detectSingleFace(
      webcam,
      new window.faceapi.TinyFaceDetectorOptions({ inputSize: 160, scoreThreshold: 0.4 })
    );

    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    if (detection) {
      const box = detection.box;
      ctx.strokeStyle = "#00ff88";
      ctx.lineWidth = 3;
      ctx.strokeRect(box.x, box.y, box.width, box.height);

      const faceCenterX = box.x + box.width / 2;
      const faceCenterY = box.y + box.height / 2;
      const offsetX = ((overlayCanvas.width / 2 - faceCenterX) / (overlayCanvas.width / 2)) * 22;
      const offsetY = ((faceCenterY - overlayCanvas.height / 2) / (overlayCanvas.height / 2)) * 18;

      pupils.forEach((p) => {
        p.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
      });

      if (!faceDetected) {
        faceDetected = true;
        if (hudFrame) hudFrame.classList.add("face-detected");
        if (visionStatus) visionStatus.textContent = "RECONNAISSANCE FACIALE ACTIVE... [VISAGE DÉTECTÉ]";

        const now = Date.now();
        if (GEMINI_API_KEY && now - lastGreetingTime > 60000 && !isListening) {
          lastGreetingTime = now;
          askGemini("Je viens d'apparaître devant ta caméra. Réagis spontanément à ma présence ou à ce que tu vois autour de moi.", true);
        }
      }
    } else if (faceDetected) {
      faceDetected = false;
      if (hudFrame) hudFrame.classList.remove("face-detected");
      if (visionStatus) visionStatus.textContent = "RECONNAISSANCE FACIALE ACTIVE... [AUCUN VISAGE]";
      pupils.forEach((p) => { p.style.transform = "translate(0px, 0px)"; });
    }
  }, 250);
}

function captureFrameRawBase64() {
  if (!cameraActive || !webcam || webcam.readyState < 2) return null;
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = 480;
  tempCanvas.height = 360;
  const ctx = tempCanvas.getContext("2d");
  ctx.drawImage(webcam, 0, 0, tempCanvas.width, tempCanvas.height);
  const dataUrl = tempCanvas.toDataURL("image/jpeg", 0.7);
  const commaIndex = dataUrl.indexOf(",");
  if (commaIndex === -1) return null;
  const base64 = dataUrl.slice(commaIndex + 1).trim();
  return base64.length > 0 ? base64 : null;
}

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "fr-FR";
  recognition.interimResults = false;

  recognition.onstart = () => {
    isListening = true;
    setEmotion("listening");
    if (statusBar) statusBar.textContent = "Je t'écoute...";
  };

  recognition.onresult = async (event) => {
    const userText = event.results[0][0].transcript;
    if (subtitles) subtitles.textContent = `"${userText}"`;
    await askGemini(userText, cameraActive);
  };

  recognition.onerror = (event) => {
    isListening = false;
    setEmotion("neutral");
    if (statusBar) statusBar.textContent = `Micro interrompu (${event.error}). Touche ou écris en bas.`;
  };

  recognition.onend = () => {
    isListening = false;
  };
} else if (statusBar) {
  statusBar.textContent = "Écris-moi en bas (micro non supporté sur ce navigateur).";
}

if (faceContainer) {
  faceContainer.addEventListener("click", () => {
    if (!GEMINI_API_KEY) {
      if (settingsModal) settingsModal.classList.remove("hidden");
      return;
    }
    if (isListening || !recognition) return;
    speechSessionId++;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    faceContainer.classList.remove("speaking");
    try {
      recognition.start();
    } catch (e) {
      console.error(e);
    }
  });
}

function sanitizePart(part) {
  if (!part || typeof part !== "object") return null;
  if (typeof part.text === "string" && part.text.trim().length > 0) {
    return { text: part.text };
  }
  if (
    part.inline_data &&
    typeof part.inline_data.mime_type === "string" &&
    typeof part.inline_data.data === "string" &&
    part.inline_data.data.trim().length > 0
  ) {
    return {
      inline_data: {
        mime_type: part.inline_data.mime_type,
        data: part.inline_data.data.trim()
      }
    };
  }
  return null;
}

function sanitizeContents(rawContents) {
  const cleaned = [];
  for (const turn of rawContents) {
    if (!turn || (turn.role !== "user" && turn.role !== "model") || !Array.isArray(turn.parts)) {
      continue;
    }
    const validParts = turn.parts.map(sanitizePart).filter(Boolean);
    if (validParts.length > 0) {
      cleaned.push({ role: turn.role, parts: validParts });
    }
  }
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].role !== "user") {
    cleaned.pop();
  }
  return cleaned;
}

async function callGeminiModel(modelName, payload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  return { ok: response.ok, status: response.status, data };
}

async function askGemini(userMessage, includeImage = false) {
  const cleanUserMessage = String(userMessage || "").trim();
  if (!cleanUserMessage) return;

  setEmotion("thinking");
  if (statusBar) statusBar.textContent = includeImage ? "Observation & réflexion..." : "Réflexion...";

  const currentParts = [{ text: cleanUserMessage }];
  if (includeImage) {
    const rawBase64 = captureFrameRawBase64();
    if (rawBase64) {
      currentParts.push({
        inline_data: {
          mime_type: "image/jpeg",
          data: rawBase64
        }
      });
    }
  }

  const contentsToSend = sanitizeContents([
    ...geminiHistory.slice(-14),
    { role: "user", parts: currentParts }
  ]);

  const payload = {
    system_instruction: {
      parts: [{ text: buildSystemInstruction() }]
    },
    contents: contentsToSend,
    generationConfig: {
      maxOutputTokens: 800
    }
  };

  const modelsToTry = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite"
  ];

  try {
    let result = null;
    let lastErrorMessage = "Erreur API Gemini";

    for (const modelName of modelsToTry) {
      result = await callGeminiModel(modelName, payload);
      if (result.ok) break;
      lastErrorMessage = result?.data?.error?.message || `Erreur HTTP ${result?.status || "inconnue"} (${modelName})`;
      if (result.status !== 404 && result.status !== 429) {
        break;
      }
    }

    if (!result || !result.ok) {
      throw new Error(lastErrorMessage);
    }

    const candidate = result.data?.candidates?.[0];
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const rawReply = parts
      .filter((p) => p && !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();

    let cleanText = rawReply;
    const memoryMatch = cleanText.match(/\[MEMOIRE:\s*([\s\S]*?)\]/i);
    if (memoryMatch) {
      const newFact = memoryMatch[1].trim();
      if (newFact && !persistentFacts.includes(newFact)) {
        persistentFacts.push(newFact);
      }
    }
    cleanText = cleanText.replace(/\[MEMOIRE:\s*[\s\S]*?(?:\]|$)/gi, "").trim();

    let emotion = "neutral";
    const emotionMatch = cleanText.match(/^\[(NEUTRAL|HAPPY|ANGRY|SURPRISED)\]/i);
    if (emotionMatch) {
      emotion = emotionMatch[1].toLowerCase();
      cleanText = cleanText.replace(emotionMatch[0], "").trim();
    }

    geminiHistory.push({ role: "user", parts: [{ text: cleanUserMessage }] });
    if (cleanText) {
      geminiHistory.push({ role: "model", parts: [{ text: cleanText }] });
    }
    saveMemory();

    setEmotion(emotion);
    if (subtitles) subtitles.textContent = cleanText || "Réponse vide reçue.";
    if (cleanText) speak(cleanText);
  } catch (error) {
    console.error(error);
    setEmotion("angry");
    if (statusBar) statusBar.textContent = "Erreur API (vérifie ta clé dans ⚙️)";
    if (subtitles) subtitles.textContent = error.message;
  }
}

function splitIntoSentences(text) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const parts = cleaned.match(/[^.!?…]+(?:[.!?…]+|$)/g);
  return parts ? parts.map((s) => s.trim()).filter(Boolean) : [cleaned];
}

function speak(text) {
  const currentSession = ++speechSessionId;
  if (!("speechSynthesis" in window) || !text) {
    if (statusBar) statusBar.textContent = "Touche l'écran ou écris en bas";
    return;
  }

  window.speechSynthesis.cancel();

  const sentences = splitIntoSentences(text);
  const voices = window.speechSynthesis.getVoices();
  const frenchVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("fr"));

  if (statusBar) statusBar.textContent = "Éva te parle...";
  if (faceContainer) faceContainer.classList.add("speaking");

  let index = 0;

  function speakNextSentence() {
    if (currentSession !== speechSessionId) return;

    if (index >= sentences.length) {
      if (faceContainer) faceContainer.classList.remove("speaking");
      if (statusBar) statusBar.textContent = "Touche l'écran ou écris en bas";
      setTimeout(() => {
        if (currentSession === speechSessionId && !isListening) {
          setEmotion("neutral");
        }
      }, 3000);
      return;
    }

    const sentence = sentences[index++];
    const utterance = new SpeechSynthesisUtterance(sentence);
    utterance.lang = "fr-FR";
    if (frenchVoice) utterance.voice = frenchVoice;
    utterance.pitch = 1.15;
    utterance.rate = 1.02;

    let finished = false;
    const onSentenceDone = () => {
      if (finished || currentSession !== speechSessionId) return;
      finished = true;
      clearTimeout(safetyTimer);
      speakNextSentence();
    };

    const estimatedMs = Math.max(4500, sentence.length * 120 + 2500);
    const safetyTimer = setTimeout(onSentenceDone, estimatedMs);

    utterance.onend = onSentenceDone;
    utterance.onerror = onSentenceDone;

    setTimeout(() => {
      if (currentSession === speechSessionId) {
        window.speechSynthesis.speak(utterance);
      }
    }, 60);
  }

  speakNextSentence();
}

if ("speechSynthesis" in window && typeof window.speechSynthesis.getVoices === "function") {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices();
  };
}

window.addEventListener("load", () => {
  if (persistentFacts.length > 0 && statusBar) {
    statusBar.textContent = "Ravie de te revoir ! Touche l'écran ou écris en bas.";
  }
});