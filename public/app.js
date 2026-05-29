const form = document.querySelector("#planner-form");
const statusEl = document.querySelector("#status");
const resultEl = document.querySelector("#result");
const submitButton = document.querySelector("#submit-button");
const copyButton = document.querySelector("#copy-button");

let latestPlan = "";

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.classList.toggle("error", isError);
}

function escapeHtml(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderMarkdown(markdown) {
  const safe = escapeHtml(markdown);

  return safe
    .replace(/^### (.*)$/gm, "<h3>$1</h3>")
    .replace(/^## (.*)$/gm, "<h2>$1</h2>")
    .replace(/^# (.*)$/gm, "<h1>$1</h1>")
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/^- (.*)$/gm, "<li>$1</li>")
    .replace(/(<li>.*<\/li>)/gs, "<ul>$1</ul>")
    .replace(/\n{2,}/g, "</p><p>")
    .replace(/\n/g, "<br>");
}

function getPayload() {
  const formData = new FormData(form);
  return {
    destination: formData.get("destination"),
    days: Number(formData.get("days")),
    startDate: formData.get("startDate"),
    budget: formData.get("budget"),
    travelStyle: formData.get("travelStyle"),
    travelers: formData.get("travelers"),
    interests: formData.get("interests")
  };
}

async function readApiResponse(response) {
  const text = await response.text();
  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    try {
      return text ? JSON.parse(text) : {};
    } catch {
      throw new Error("The server returned invalid JSON. Please restart the backend and try again.");
    }
  }

  if (response.ok) {
    throw new Error("The server returned a non-JSON response. Please check that the backend is running correctly.");
  }

  const preview = text.replace(/\s+/g, " ").trim().slice(0, 180);
  throw new Error(preview || `Request failed with status ${response.status}.`);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  setStatus("Generating your itinerary...");
  submitButton.disabled = true;
  copyButton.disabled = true;
  resultEl.classList.remove("empty");
  resultEl.innerHTML = "<p>Planning routes, meals, pacing, and practical notes...</p>";

  try {
    const response = await fetch("/api/plan", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(getPayload())
    });

    const data = await readApiResponse(response);

    if (!response.ok) {
      throw new Error(data.error || "Could not generate a plan.");
    }

    latestPlan = data.plan;
    resultEl.innerHTML = `<p>${renderMarkdown(latestPlan)}</p>`;
    copyButton.disabled = false;
    setStatus(`Plan generated with ${data.model}.`);
  } catch (error) {
    latestPlan = "";
    resultEl.classList.add("empty");
    resultEl.textContent = "Something went wrong. Check the message below and try again.";
    setStatus(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});

copyButton.addEventListener("click", async () => {
  if (!latestPlan) return;

  try {
    await navigator.clipboard.writeText(latestPlan);
    setStatus("Copied itinerary to clipboard.");
  } catch {
    setStatus("Copy failed. Select the itinerary text manually.", true);
  }
});
