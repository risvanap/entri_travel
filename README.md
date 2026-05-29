# AI Travel Planner with Gemini Flash-Lite

A simple full-stack travel planner. The frontend collects trip details, and the backend calls Gemini so your API key never appears in browser code.

## Setup

1. Copy `.env.example` to `.env`.
2. Add your Gemini API key:

```env
GEMINI_API_KEY=your_google_ai_studio_key_here
GEMINI_MODEL=gemini-2.5-flash-lite
PORT=3000
```

3. Start the app:

```bash
npm start
```

4. Open `http://localhost:3000`.

## Safety Notes

- The Gemini API key is read only from server-side environment variables.
- The browser sends trip preferences to `/api/plan`; it never calls Gemini directly.
- Inputs are length-limited and normalized before they are included in the prompt.
- The Gemini request has a timeout and safety settings.
- `.env` is ignored by Git so secrets are not committed.

The default model is `gemini-2.5-flash-lite`, which is listed in the official Gemini API model docs as a Flash-Lite model code.
