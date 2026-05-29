const http = require("http");
const fs = require("fs");
const path = require("path");

loadEnvFile(path.join(__dirname, ".env"));

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const ENV_FILE = path.join(__dirname, ".env");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const separatorIndex = trimmed.indexOf("=");
    if (separatorIndex === -1) continue;

    const key = trimmed.slice(0, separatorIndex).trim();
    const rawValue = trimmed.slice(separatorIndex + 1).trim();
    const value = rawValue.replace(/^["']|["']$/g, "");

    if (key && !process.env[key]) {
      process.env[key] = value;
    }
  }
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function collectJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 16_000) {
        reject(new Error("Request is too large."));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON request."));
      }
    });

    req.on("error", reject);
  });
}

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
  loadEnvFile(ENV_FILE);

  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash-lite";

  if (!apiKey) {
    const error = new Error("Missing GEMINI_API_KEY. Add it to your environment or a local .env file.");
    error.statusCode = 500;
    throw error;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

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

    return { text, model };
  } finally {
    clearTimeout(timeout);
  }
}

async function handlePlan(req, res) {
  try {
    const input = await collectJson(req);
    const { data, errors } = validatePlannerRequest(input);

    if (errors.length) {
      sendJson(res, 400, { error: errors.join(" ") });
      return;
    }

    const result = await callGemini(buildTravelPrompt(data));
    sendJson(res, 200, { plan: result.text, model: result.model });
  } catch (error) {
    const statusCode = error.statusCode || (error.name === "AbortError" ? 504 : 500);
    const message = error.name === "AbortError" ? "Gemini took too long to respond. Please try again." : error.message;
    sendJson(res, statusCode, { error: message });
  }
}

function serveStatic(req, res) {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
  const normalized = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, normalized);

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/api/plan") {
    handlePlan(req, res);
    return;
  }

  if (req.method === "GET") {
    serveStatic(req, res);
    return;
  }

  sendJson(res, 405, { error: "Method not allowed." });
});

server.listen(PORT, () => {
  console.log(`AI Travel Planner running at http://localhost:${PORT}`);
  console.log(`Gemini model: ${process.env.GEMINI_MODEL || "gemini-2.5-flash-lite"}`);
});
