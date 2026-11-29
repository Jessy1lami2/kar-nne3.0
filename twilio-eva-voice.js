"use strict";

exports.handler = async function (context, event, callback) {
  const twiml = new Twilio.twiml.VoiceResponse();
  const speech = (event.SpeechResult || "").trim();

  if (!speech) {
    const gather = twiml.gather({
      input: "speech",
      language: "fr-FR",
      speechTimeout: "auto",
      action: "/eva"
    });
    gather.say(
      { language: "fr-FR", voice: "Polly.Lea-Neural" },
      "Bonjour, je suis Éva. Je t'écoute."
    );
    return callback(null, twiml);
  }

  const systemPrompt =
    "Tu es Éva, une IA expressive et directe. Réponds en français en 2 phrases courtes maximum, sans balises ni crochets.";
  const apiKey = (context.GEMINI_API_KEY || "").trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;

  let replyText = "Désolée, j'ai eu un petit souci de connexion.";

  if (apiKey) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: speech }] }],
          generationConfig: { maxOutputTokens: 250 }
        })
      });
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof text === "string" && text.trim().length > 0) {
        replyText = text.trim();
      }
    } catch (err) {
      console.error("Erreur appel Gemini :", err);
    }
  }

  const gather = twiml.gather({
    input: "speech",
    language: "fr-FR",
    speechTimeout: "auto",
    action: "/eva"
  });
  gather.say({ language: "fr-FR", voice: "Polly.Lea-Neural" }, replyText);
  return callback(null, twiml);
};
