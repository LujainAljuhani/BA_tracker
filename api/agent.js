// Proxies one round of the assistant to the Claude API.
// The browser runs the tool loop itself, so every database change is made with the
// signed-in user's own permissions (Supabase row-level security), never with a server key.
import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY
const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";
const EFFORT = process.env.CLAUDE_EFFORT || "low";

async function roleFor(token) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key || !token) return null;
  const r = await fetch(`${url}/rest/v1/rpc/my_role`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
  });
  if (!r.ok) return null;
  const role = await r.json();
  return typeof role === "string" && role ? role : null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "method_not_allowed" }); return; }
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const role = await roleFor(token).catch(() => null);
  if (!role) { res.status(401).json({ error: "not_member" }); return; }

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const { system, messages, tools } = body;
  if (!Array.isArray(messages) || !messages.length || JSON.stringify(body).length > 400000) {
    res.status(400).json({ error: "bad_request" }); return;
  }

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: EFFORT },
      cache_control: { type: "ephemeral" },
      system: String(system || ""),
      messages,
      ...(Array.isArray(tools) && tools.length ? { tools, tool_choice: { type: "auto" } } : {}),
    });
    res.status(200).json({ content: response.content, stop_reason: response.stop_reason });
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) { res.status(429).json({ error: "rate_limited" }); return; }
    if (err instanceof Anthropic.AuthenticationError) { res.status(500).json({ error: "bad_api_key" }); return; }
    if (err instanceof Anthropic.APIError) { res.status(502).json({ error: "api_error", status: err.status, message: err.message }); return; }
    res.status(500).json({ error: "server_error", message: String(err && err.message || err) });
  }
}
