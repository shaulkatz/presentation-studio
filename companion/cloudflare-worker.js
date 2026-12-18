/*
 * Optional Cloudflare Worker proxy for Presentation Studio.
 *
 * Use this only when the local companion is not running and the
 * browser blocks a direct call to api.cloudflare.com (CORS).
 * Deploy as a Worker with an AI binding named AI. The free Workers
 * plan includes the daily Workers AI neuron allowance.
 *
 * The worker accepts POST { prompt, model } and returns
 * { ok: true, provider: "cloudflare", mime, image }.
 */

const ALLOWED_ORIGINS = new Set([
  "https://shaulkatz.github.io",
  "null"
]);

const ALLOWED_MODELS = new Set([
  "@cf/black-forest-labs/flux-1-schnell",
  "@cf/black-forest-labs/flux-2-klein-4b",
  "@cf/black-forest-labs/flux-2-klein-9b",
  "@cf/leonardo/phoenix-1.0",
  "@cf/leonardo/lucid-origin"
]);

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  let allowed = ALLOWED_ORIGINS.has(origin);
  if (!allowed && origin) {
    try {
      const url = new URL(origin);
      allowed = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    } catch (_) {}
  }
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
  if (allowed && origin) headers["Access-Control-Allow-Origin"] = origin;
  return { allowed, headers };
}

function json(request, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }, corsHeaders(request).headers)
  });
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request);
    if (request.headers.get("Origin") && !cors.allowed) {
      return json(request, 403, {
        ok: false, code: "ORIGIN_NOT_ALLOWED",
        error: "מקור הדף אינו מורשה."
      });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors.headers });
    }
    if (request.method !== "POST") {
      return json(request, 405, {
        ok: false, code: "METHOD_NOT_ALLOWED", error: "יש לשלוח POST."
      });
    }
    if (!env.AI) {
      return json(request, 503, {
        ok: false, code: "AI_BINDING_MISSING",
        error: "חסר חיבור AI בשם AI בהגדרות ה־Worker."
      });
    }

    let body;
    try { body = await request.json(); } catch (_) {
      return json(request, 400, {
        ok: false, code: "BAD_JSON", error: "גוף הבקשה אינו JSON תקין."
      });
    }
    const prompt = String(body.prompt || "").trim().slice(0, 2048);
    const model = String(body.model || "@cf/black-forest-labs/flux-1-schnell").trim();
    if (!prompt) {
      return json(request, 400, {
        ok: false, code: "NO_PROMPT", error: "חסר תיאור לאיור."
      });
    }
    if (!ALLOWED_MODELS.has(model)) {
      return json(request, 400, {
        ok: false, code: "CLOUDFLARE_BAD_MODEL",
        error: "מודל Cloudflare אינו ברשימת המודלים המורשים."
      });
    }

    try {
      let input;
      if (model.includes("flux-2-")) {
        input = new FormData();
        input.append("prompt", prompt);
        input.append("width", "1024");
        input.append("height", "1024");
      } else {
        input = { prompt };
        if (model.endsWith("flux-1-schnell")) input.steps = 4;
      }
      const result = await env.AI.run(model, input);
      const image = result && result.image;
      if (!image) throw new Error("המודל לא החזיר תמונה.");
      return json(request, 200, {
        ok: true,
        provider: "cloudflare",
        mime: "image/jpeg",
        image
      });
    } catch (err) {
      const message = String(err && err.message || err || "");
      const quota = /quota|rate limit|neurons|429/i.test(message);
      return json(request, quota ? 429 : 502, {
        ok: false,
        code: quota ? "CLOUDFLARE_QUOTA" : "CLOUDFLARE_FAILED",
        error: quota
          ? "מכסת Cloudflare Workers AI היומית נגמרה. היא מתחדשת בחצות UTC."
          : "Cloudflare לא הצליח ליצור את האיור. " + message
      });
    }
  }
};
