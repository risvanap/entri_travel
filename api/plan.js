const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";

function cleanText(value, maxLength) {
  return String(value || "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function validatePlannerRequest(input) {
  const data = {
    destination: cleanText(input.destination, 80),
    days: Number(input.days),
    budget: cleanText(input.budget, 40),
    travelStyle: cleanText(input.travelStyle, 50),
    interests: cleanText(input.interests, 220),
    travelers: cleanText(input.travelers, 60),
    startDate: cleanText(input.startDate, 20)
  };

  const errors = [];

  if (!data.destination) errors.push("Destination is required.");
  if (!Number.isInteger(data.days) || data.days < 1 || data.days > 21) {
    errors.push("Trip length must be between 1 and 21 days.");
  }
  if (!data.budget) errors.push("Budget is required.");
  if (!data.travelStyle) errors.push("Travel style is required.");

  return { data, errors };
}

function buildTravelPrompt(data) {
  return `Create a practical travel itinerary using only the details below.

Return clear, concise Markdown with:
- A short trip overview
- Day-by-day plan with morning, afternoon, and evening
- Food ideas
- Local transport tips
- Budget-saving notes
- Safety and cultural etiquette tips
- A short packing checklist

Important safety rules:
- Do not invent bookings, exact prices, emergency numbers, visa rules, or official restrictions.
- If current facts may change, tell the traveler to verify them with official sources before booking.
- Keep recommendations family-safe and legal.

Trip details:
Destination: ${data.destination}
Trip length: ${data.days} days
Start date: ${data.startDate || "not specified"}
Budget: ${data.budget}
Travel style: ${data.travelStyle}
Travelers: ${data.travelers || "not specified"}
Interests: ${data.interests || "general sightseeing, food, and culture"}`;
}

async function callGemini(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    const error = new Error("Missing GEMINI_API_KEY. Add it in your Vercel environment variables.");
    error.statusCode = 500;
    throw error;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [{ text: prompt }]
          }
        ],
        generationConfig: {
          temperature: 0.7,
          topP: 0.9,
          maxOutputTokens: 1800
        },
        safetySettings: [
          { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
          { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
          { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
          { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" }
        ]
      }),
      signal: controller.signal
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const message = result.error?.message || "Gemini API request failed.";
      const error = new Error(message);
      error.statusCode = response.status;
      throw error;
    }

    const text = result.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || "")
      .join("")
      .trim();

    if (!text) {
      const error = new Error("Gemini returned an empty response. Try a different destination or more trip details.");
      error.statusCode = 502;
      throw error;
    }

    return text;
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  try {
    const input = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const { data, errors } = validatePlannerRequest(input);

    if (errors.length) {
      res.status(400).json({ error: errors.join(" ") });
      return;
    }

    const plan = await callGemini(buildTravelPrompt(data));
    res.status(200).json({ plan, model: GEMINI_MODEL });
  } catch (error) {
    const statusCode = error.statusCode || (error.name === "AbortError" ? 504 : 500);
    const message = error.name === "AbortError" ? "Gemini took too long to respond. Please try again." : error.message;
    res.status(statusCode).json({ error: message });
  }
};
