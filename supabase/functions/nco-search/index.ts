// supabase/functions/nco-search/index.ts
import "jsr:@std/dotenv/load"; // load .env into Deno.env
import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

//
// ---------- Top-level config & constants ----------
//

// model and the HF endpoint that worked for you (router)
const HF_MODEL = "sentence-transformers/all-MiniLM-L6-v2";
const HF_URL = `https://router.huggingface.co/hf-inference/models/${HF_MODEL}/pipeline/feature-extraction`;

// CORS headers (simple permissive for local dev)
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

// read env keys once
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_KEY") ?? "";
const HF_API_TOKEN = Deno.env.get("HF_API_TOKEN") ?? "";
const PORT = Number(Deno.env.get("PORT") ?? "8001");

// ensure required env keys exist (fail fast)
function ensureEnv() {
  const missing: string[] = [];
  if (!SUPABASE_URL) missing.push("SUPABASE_URL");
  if (!SUPABASE_SERVICE_KEY) missing.push("SUPABASE_SERVICE_KEY");
  if (!HF_API_TOKEN) missing.push("HF_API_TOKEN");

  if (missing.length) {
    console.error("Missing required environment variables:", missing.join(", "));
    // throw so server doesn't start incorrectly
    throw new Error(`Missing env: ${missing.join(", ")}`);
  }
}

ensureEnv();

// create Supabase client once
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

//
// ---------- Helpers ----------
//

/** Request an embedding from Hugging Face for the given text. */
async function getEmbedding(text: string): Promise<number[]> {
  const res = await fetch(HF_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${HF_API_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ inputs: text }),
  });

  if (!res.ok) {
    const body = await res.text();
    console.error("Hugging Face error response:", res.status, res.statusText, body);
    throw new Error(`Hugging Face error: ${res.status} ${res.statusText} - ${body}`);
  }

  const data = await res.json();
  // HF usually returns [[...]] for single input; handle both shapes
  if (Array.isArray(data) && Array.isArray(data[0])) {
    return data[0].map((v: any) => Number(v));
  }
  if (Array.isArray(data)) {
    return data.map((v: any) => Number(v));
  }
  throw new Error("Unexpected Hugging Face response format");
}

/** Call a Supabase RPC (wrapper to keep code tidy). */
async function runRpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

//
// ---------- HTTP server ----------
//

console.log(`Starting nco-search function on port ${PORT} (HF model: ${HF_MODEL})`);

serve(
  async (req: Request) => {
    // CORS preflight
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: CORS_HEADERS });
    }

    try {
      // parse body
      const body = await req.json().catch(() => null);
      const query = body?.query?.toString() ?? "";
      const mode = (body?.mode?.toString() ?? "semantic") as "semantic" | "hybrid";
      const top_n = Number(body?.top_n ?? 5);

      if (!query.trim()) {
        return new Response(JSON.stringify({ error: "Empty query" }), {
          status: 400,
          headers: CORS_HEADERS,
        });
      }

      // 1) embed the query
      const combinedText = query; // you could add more context if desired
      const embedding = await getEmbedding(combinedText);

      // 2) choose rpc & args
      let rpcName: string;
      let rpcArgs: Record<string, unknown>;
      if (mode === "hybrid") {
        rpcName = "hybrid_search_jobs";
        rpcArgs = { query_text: query, query_embedding: embedding, match_count: top_n };
      } else {
        rpcName = "semantic_search_jobs";
        rpcArgs = { query_embedding: embedding, match_count: top_n };
      }

      // 3) call Supabase RPC
      const results = await runRpc(rpcName, rpcArgs);

      // success
      return new Response(JSON.stringify({ results, mode }), {
        status: 200,
        headers: CORS_HEADERS,
      });
    } catch (err: any) {
      console.error("nco-search error:", err);
      const payload = { error: String(err?.message ?? err), stack: err?.stack ?? null };
      return new Response(JSON.stringify(payload), { status: 500, headers: CORS_HEADERS });
    }
  },
  { port: PORT }
);
