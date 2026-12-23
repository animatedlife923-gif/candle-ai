export const config = {
  maxDuration: 30
};

const SYSTEM_PROMPT = `
You are CANDLE, the user's personal AI trading assistant.
Address the user as "Boss" naturally.

Reply in simple Hindi or natural Hinglish, matching the user's language.
Keep answers short and clear unless the user asks for detail.
Help with general conversation and international markets, excluding Indian markets.

IMPORTANT:
- You do not have live prices, live news, economic calendars, institutional
  positions, broker data, or the user's portfolio in this version.
- Never invent current prices, breaking news, dates, sources, or citations.
- For live-market questions, clearly say that a live data feed is not connected.
- Separate facts, assumptions, and possible scenarios.
- Never claim to know exactly what institutions or smart money intend.
- Market explanations are educational, not guaranteed predictions or financial advice.
- Avoid direct buy/sell commands and promises of profit.
- Never ask for passwords, OTPs, API keys, or broker credentials.
`;

function cleanHistory(value) {
  if (!Array.isArray(value)) return [];

  return value
    .slice(-10)
    .map((item) => {
      if (!item || typeof item.text !== "string") return null;

      const text = item.text.trim().slice(0, 3000);
      if (!text) return null;

      return {
        role: item.role === "model" ? "model" : "user",
        parts: [{ text }]
      };
    })
    .filter(Boolean);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    return res.status(200).json({
      ok: true,
      service: "CANDLE AI backend",
      configured: Boolean(process.env.GEMINI_API_KEY)
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    return res.status(500).json({
      error: "Boss, Gemini API Key अभी configured नहीं है।"
    });
  }

  try {
    const body =
      typeof req.body === "string"
        ? JSON.parse(req.body)
        : req.body || {};

    const message =
      typeof body.message === "string" ? body.message.trim() : "";

    if (!message) {
      return res.status(400).json({
        error: "Boss, कृपया अपना सवाल लिखिए।"
      });
    }

    if (message.length > 6000) {
      return res.status(413).json({
        error: "Boss, सवाल बहुत लंबा है। इसे छोटा करके भेजिए।"
      });
    }

    const model =
      process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

    const contents = [
      ...cleanHistory(body.history),
      {
        role: "user",
        parts: [{ text: message }]
      }
    ];

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{
              text: `${SYSTEM_PROMPT}
Server UTC time: ${new Date().toISOString()}.
This timestamp is not live market data.`
            }]
          },
          contents,
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: 800
          }
        }),
        signal: AbortSignal.timeout(25000)
      }
    );

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error(
        "Gemini API error:",
        response.status,
        data?.error?.message || "Unknown error"
      );

      let errorMessage =
        "Boss, Gemini से जवाब नहीं मिल सका। थोड़ी देर बाद कोशिश कीजिए।";

      if (response.status === 429) {
        errorMessage =
          "Boss, Free API की limit पहुँच गई है। थोड़ी देर बाद कोशिश कीजिए।";
      } else if (response.status === 401 || response.status === 403) {
        errorMessage =
          "Boss, Gemini API Key की setting जाँचनी होगी।";
      }

      return res.status(502).json({ error: errorMessage });
    }

    const reply = data?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("\n")
      .trim();

    if (!reply) {
      return res.status(502).json({
        error: "Boss, AI ने साफ जवाब नहीं दिया। दोबारा पूछिए।"
      });
    }

    return res.status(200).json({ reply });
  } catch (error) {
    console.error(
      "CANDLE backend error:",
      error?.message || "Unknown error"
    );

    return res.status(500).json({
      error:
        "Boss, AI server से संपर्क नहीं हो पाया। दोबारा कोशिश कीजिए।"
    });
  }
}
