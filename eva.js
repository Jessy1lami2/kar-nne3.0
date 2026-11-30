"use strict";

const ALLOWED_MODELS = [
  "gemini-3-flash-preview",
  "gemini-flash-latest"
];

const statusDot = document.getElementById("status-dot");
const statusBar = document.getElementById("status-bar");
const faceContainer = document.getElementById("face-container");
const micHint = document.getElementById("mic-hint");
const userBubble = document.getElementById("user-bubble");
const evaBubble = document.getElementById("eva-bubble");
const pupils = document.querySelectorAll(".pupil");
const eyes = document.querySelectorAll(".eye");

const camToggleBtn = document.getElementById("cam-toggle-btn");
const cameraPip = document.getElementById("camera-pip");
const webcam = document.getElementById("webcam");

const settingsBtn = document.getElementById("settings-btn");
const settingsModal = document.getElementById("settings-modal");
const apiKeyInput = document.getElementById("api-key-input");
const modelSelect = document.getElementById("model-select");
const saveSettingsBtn = document.getElementById("save-settings-btn");
const closeSettingsBtn = document.getElementById("close-settings-btn");

const memoryBtn = document.getElementById("memory-btn");
const memoryModal = document.getElementById("memory-modal");
const memoryList = document.getElementById("memory-list");
const clearMemoryBtn = document.getElementById("clear-memory-btn");
const closeMemoryBtn = document.getElementById("close-memory-btn");

const textInputBar = document.getElementById("text-input-bar");
const chatTextInput = document.getElementById("chat-text-input");

let apiKey = (localStorage.getItem("gemini_3_api_key") || "").trim();
let activeModel = (localStorage.getItem("gemini_3_model") || "gemini-3-flash-preview").trim();
if (!ALLOWED_MODELS.includes(activeModel)) {
  activeModel = "gemini-3-flash-preview";
  localStorage.setItem("gemini_3_model", activeModel);
}

function readArray(key) {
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

let facts = readArray("eva_g3_facts").filter((x) => typeof x === "string" && x.trim().length > 0);
let history = readArray("eva_g3_history");

let cameraActive = false;
let isListening = false;
let isBusy = false;
let speechToken = 0;

function updateConnectionBadge() {
  if (apiKey) {
    statusDot.classList.remove("offline");
    statusDot.classList.add("online");
    statusBar.textContent = `Connecté • Modèle ${activeModel}`;
  } else {
    statusDot.classList.remove("online");
    statusDot.classList.add("offline");
    statusBar.textContent = "Clé API requise • Clique sur ⚙️ Clé API";
  }
}

function persistMemory() {
  localStorage.setItem("eva_g3_facts", JSON.stringify(facts));
  localStorage.setItem("eva_g3_history", JSON.stringify(history.slice(-20)));
}

function renderMemory() {
  if (facts.length === 0) {
    memoryList.textContent = "Aucun souvenir enregistré pour le moment.";
  } else {
    memoryList.innerHTML = facts.map((f) => `• ${f}`).join("<br>");
  }
}

function setEmotion(emotion) {
  faceContainer.classList.remove("emotion-neutral", "emotion-happy", "emotion-angry", "emotion-surprised");
  faceContainer.classList.add(`emotion-${emotion}`);
}

function getSystemPrompt() {
  const mem = facts.length > 0 ? `\n\nSOUVENIRS SUR L'UTILISATEUR :\n- ${facts.join("\n- ")}` : "";
  return `Tu es Éva, une intelligence artificielle expressive, vive et directe.
Réponds toujours en français, de manière fluide et naturelle, en 2 ou 3 phrases courtes maximum.
Commence TOUJOURS ta réponse par une balise d'émotion parmi : [NEUTRAL], [HAPPY], [ANGRY], [SURPRISED].
Si l'utilisateur révèle une information importante sur lui (prénom, passion, projet), ajoute à la fin : [MEMOIRE: fait court].${mem}`;
}

function cleanPart(part) {
  if (!part || typeof part !== "object") return null;
  if (typeof part.text === "string" && part.text.trim()) {
    return { text: part.text };
  }
  if (
    part.inline_data &&
    typeof part.inline_data.mime_type === "string" &&
    typeof part.inline_data.data === "string" &&
    part.inline_data.data.trim()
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

function buildValidContents(rawTurns) {
  const valid = [];
  for (const t of rawTurns) {
    if (!t || (t.role !== "user" && t.role !== "model") || !Array.isArray(t.parts)) continue;
    const parts = t.parts.map(cleanPart).filter(Boolean);
    if (parts.length > 0) valid.push({ role: t.role, parts });
  }
  while (valid.length > 0 && valid[valid.length - 1].role !== "user") {
    valid.pop();
  }
  return valid;
}

function grabCameraFrame() {
  if (!cameraActive || !webcam || webcam.readyState < 2) return null;
  const c = document.createElement("canvas");
  c.width = 480;
  c.height = 360;
  c.getContext("2d").drawImage(webcam, 0, 0, c.width, c.height);
  const url = c.toDataURL("image/jpeg", 0.72);
  const idx = url.indexOf(",");
  return idx !== -1 ? url.slice(idx + 1).trim() : null;
}

async function queryModel(model, payload) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}

async function sendToEva(userText, withVision = false) {
  const text = String(userText || "").trim();
  if (!text || isBusy) return;

  if (!apiKey) {
    settingsModal.classList.remove("hidden");
    return;
  }

  isBusy = true;
  userBubble.textContent = text;
  userBubble.classList.remove("hidden");
  evaBubble.textContent = "...";
  statusBar.textContent = withVision ? "Analyse visuelle et réflexion..." : "Éva réfléchit...";

  const currentParts = [{ text }];
  if (withVision) {
    const img = grabCameraFrame();
    if (img) {
      currentParts.push({ inline_data: { mime_type: "image/jpeg", data: img } });
    }
  }

  const payload = {
    system_instruction: { parts: [{ text: getSystemPrompt() }] },
    contents: buildValidContents([...history.slice(-14), { role: "user", parts: currentParts }]),
    generationConfig: { maxOutputTokens: 600 }
  };

  const candidatesOrder = [activeModel, ...ALLOWED_MODELS.filter((m) => m !== activeModel)];

  try {
    let result = null;
    let errMsg = "Erreur API Gemini 3";

    for (const model of candidatesOrder) {
      result = await queryModel(model, payload);
      if (result.ok) {
        activeModel = model;
        localStorage.setItem("gemini_3_model", activeModel);
        break;
      }
      errMsg = result?.json?.error?.message || `Erreur HTTP ${result?.status || "?"}`;
      if (result.status !== 404 && result.status !== 429) break;
    }

    if (!result || !result.ok) {
      throw new Error(errMsg);
    }

    const parts = result.json?.candidates?.[0]?.content?.parts || [];
    let reply = parts
      .filter((p) => p && !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();

    const memMatch = reply.match(/\[MEMOIRE:\s*([\s\S]*?)\]/i);
    if (memMatch) {
      const newFact = memMatch[1].trim();
      if (newFact && !facts.includes(newFact)) facts.push(newFact);
    }
    reply = reply.replace(/\[MEMOIRE:\s*[\s\S]*?(?:\]|$)/gi, "").trim();

    let emotion = "neutral";
    const emoMatch = reply.match(/^\[(NEUTRAL|HAPPY|ANGRY|SURPRISED)\]/i);
    if (emoMatch) {
      emotion = emoMatch[1].toLowerCase();
      reply = reply.replace(emoMatch[0], "").trim();
    }

    history.push({ role: "user", parts: [{ text }] });
    if (reply) history.push({ role: "model", parts: [{ text: reply }] });
    persistMemory();

    setEmotion(emotion);
    evaBubble.textContent = reply || "Réponse reçue.";
    updateConnectionBadge();
    if (reply) speak(reply);
  } catch (err) {
    setEmotion("angry");
    evaBubble.textContent = `Erreur : ${err.message}`;
    statusBar.textContent = "Échec de requête • Vérifie ta clé dans ⚙️";
  } finally {
    isBusy = false;
  }
}

function speak(text) {
  const token = ++speechToken;
  if (!("speechSynthesis" in window) || !text) return;

  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "fr-FR";

  const voices = window.speechSynthesis.getVoices();
  const frVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("fr"));
  if (frVoice) utter.voice = frVoice;

  faceContainer.classList.add("speaking");
  utter.onend = () => {
    if (token === speechToken) faceContainer.classList.remove("speaking");
  };
  utter.onerror = () => {
    if (token === speechToken) faceContainer.classList.remove("speaking");
  };

  window.speechSynthesis.speak(utter);
}

/* Formulaire texte */
textInputBar.addEventListener("submit", async (e) => {
  e.preventDefault();
  const val = chatTextInput.value.trim();
  if (!val) return;
  chatTextInput.value = "";
  await sendToEva(val, cameraActive);
});

/* Reconnaissance vocale au clic sur le visage */
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "fr-FR";
  recognition.interimResults = false;

  recognition.onstart = () => {
    isListening = true;
    faceContainer.classList.add("listening");
    micHint.textContent = "Je t'écoute...";
  };

  recognition.onresult = async (e) => {
    const transcript = e.results[0][0].transcript;
    await sendToEva(transcript, cameraActive);
  };

  recognition.onerror = () => {
    isListening = false;
    faceContainer.classList.remove("listening");
    micHint.textContent = "Micro interrompu • Appuie pour réessayer";
  };

  recognition.onend = () => {
    isListening = false;
    faceContainer.classList.remove("listening");
    micHint.textContent = "Appuie sur le visage pour parler";
  };
} else {
  micHint.textContent = "Utilise la barre de texte ci-dessous";
}

faceContainer.addEventListener("click", () => {
  if (!apiKey) {
    settingsModal.classList.remove("hidden");
    return;
  }
  if (recognition && !isListening && !isBusy) {
    window.speechSynthesis.cancel();
    faceContainer.classList.remove("speaking");
    try {
      recognition.start();
    } catch {}
  }
});

/* Caméra */
camToggleBtn.addEventListener("click", async () => {
  if (cameraActive) {
    cameraActive = false;
    cameraPip.classList.add("hidden");
    camToggleBtn.classList.remove("active");
    if (webcam.srcObject) webcam.srcObject.getTracks().forEach((t) => t.stop());
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: 320, height: 240 },
      audio: false
    });
    webcam.srcObject = stream;
    cameraActive = true;
    cameraPip.classList.remove("hidden");
    camToggleBtn.classList.add("active");
  } catch {
    statusBar.textContent = "Accès caméra refusé par le navigateur.";
  }
});

/* Modales */
settingsBtn.addEventListener("click", () => {
  apiKeyInput.value = apiKey;
  modelSelect.value = activeModel;
  settingsModal.classList.remove("hidden");
});

closeSettingsBtn.addEventListener("click", () => settingsModal.classList.add("hidden"));

saveSettingsBtn.addEventListener("click", () => {
  apiKey = apiKeyInput.value.trim();
  const chosen = modelSelect.value.trim();
  activeModel = ALLOWED_MODELS.includes(chosen) ? chosen : "gemini-3-flash-preview";

  localStorage.setItem("gemini_3_api_key", apiKey);
  localStorage.setItem("gemini_3_model", activeModel);
  settingsModal.classList.add("hidden");
  updateConnectionBadge();

  if (apiKey) {
    setEmotion("happy");
    evaBubble.textContent = "Clé enregistrée ! Je suis prête à discuter.";
  }
});

memoryBtn.addEventListener("click", () => {
  renderMemory();
  memoryModal.classList.remove("hidden");
});

closeMemoryBtn.addEventListener("click", () => memoryModal.classList.add("hidden"));

clearMemoryBtn.addEventListener("click", () => {
  facts = [];
  history = [];
  localStorage.removeItem("eva_g3_facts");
  localStorage.removeItem("eva_g3_history");
  renderMemory();
  evaBubble.textContent = "Ma mémoire a été remise à zéro.";
});

/* Suivi du regard et clignement naturel */
document.addEventListener("mousemove", (e) => {
  const rect = faceContainer.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = Math.max(-13, Math.min(13, (e.clientX - cx) / 24));
  const dy = Math.max(-10, Math.min(10, (e.clientY - cy) / 24));
  pupils.forEach((p) => {
    p.style.transform = `translate(${dx}px, ${dy}px)`;
  });
});

setInterval(() => {
  eyes.forEach((eye) => eye.classList.add("blink"));
  setTimeout(() => {
    eyes.forEach((eye) => eye.classList.remove("blink"));
  }, 130);
}, 4200);

updateConnectionBadge();