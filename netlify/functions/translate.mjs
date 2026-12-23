export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method not allowed" }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const { text, sourceLang, targetLangs } = await req.json();

    if (!text || !Array.isArray(targetLangs) || targetLangs.length === 0) {
      return new Response(JSON.stringify({ error: "invalid request" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    const baseUrl = "https://generativelanguage.googleapis.com";

    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error:
            "GEMINI_API_KEY is not configured yet. add it in netlify site configuration > environment variables or activate netlify ai gateway.",
        }),
        {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    const targetsList = targetLangs
      .map((l) => `${l.label} (id: "${l.id}", code: "${l.code}")`)
      .join(", ");

    const prompt = `Translate the following text from ${sourceLang} into these target languages/dialects: ${targetsList}.
Text to translate: "${text}"

Return a JSON array with exactly one object per target language, preserving the same order.
Each object must follow this structure:
{
  "id": "the target id",
  "language": "lowercase language name",
  "code": "the BCP-47 speech code",
  "native": "most natural, accurate translation in native script",
  "romanized": "romanization if non-Latin script, otherwise empty string",
  "pronunciation": "simple phonetic guide in English syllables",
  "usage_note": "concise note on nuance, formality, and when to use it",
  "variations": [
    {
      "label": "casual / polite / formal / regional",
      "text": "native script variation",
      "romanized": "romanization or empty string",
      "meaning": "short nuance explanation",
      "sample": "short natural example sentence in native script",
      "sample_en": "english translation of the example"
    }
  ]
}
Include 2 to 3 useful variations per language. Respond with ONLY valid JSON.`;

    const url = `${baseUrl}/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;
    const payload = JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    });

    let geminiRes;
    const retryable = [429, 500, 502, 503, 504];
    for (let attempt = 0; attempt < 3; attempt++) {
      geminiRes = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
      });

      if (geminiRes.ok || !retryable.includes(geminiRes.status) || attempt === 2) {
        break;
      }
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return new Response(
        JSON.stringify({ error: `upstream error: ${geminiRes.status}`, detail: errText }),
        {
          status: 502,
          headers: { "Content-Type": "application/json" },
        }
      );
    }

    const data = await geminiRes.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
    const parsed = JSON.parse(raw);

    return new Response(JSON.stringify({ results: parsed }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err?.message || "translation failed" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      }
    );
  }
};
