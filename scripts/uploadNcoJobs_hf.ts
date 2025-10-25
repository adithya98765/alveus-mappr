import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { ncoJobs } from '../src/data/ncoJobs';

const HF_API_TOKEN = process.env.HF_API_TOKEN;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

if (!HF_API_TOKEN) {
  console.error('Missing HF_API_TOKEN in env. Create one at https://huggingface.co/settings/tokens');
  process.exit(1);
}
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in env.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

async function getEmbedding(text: string): Promise<number[]> {
  const model = "sentence-transformers/all-MiniLM-L6-v2";
  const url = "https://router.huggingface.co/hf-inference/models/" + model + "/pipeline/feature-extraction";

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${HF_API_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ inputs: text }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Hugging Face error: ${res.status} ${res.statusText} - ${body}`);
  }

  const data = await res.json();

  if (Array.isArray(data) && Array.isArray(data[0])) {
    return data[0].map((v: any) => Number(v));
  } else if (Array.isArray(data)) {
    return data.map((v: any) => Number(v));
  } else {
    throw new Error("Unexpected HF response format");
  }
}




async function upsertJob(job: any) {
  // Combine job name + description to form text for embeddings
  const text = [job.job_name, job.job_description].join('\n\n');
  const embedding = await getEmbedding(text);

  const payload = {
    code: job.job_id,                 // maps correctly to your DB column
    title: job.job_name,              // was job.title before
    description: job.job_description, // was job.description before
    category: null,
    location: null,
    company: null,
    embedding: embedding
  };

  const { error } = await supabase.from('jobs').upsert(payload, { onConflict: 'code' });
  if (error) console.error('Error inserting:', job.job_name, error);
  else console.log('Inserted:', job.job_name);
}


(async () => {
  console.log('Uploading', ncoJobs.length, 'jobs...');
  for (const job of ncoJobs) {
    try {
      await upsertJob(job);
      await new Promise(r => setTimeout(r, 300)); // avoid rate limit
    } catch (err) {
      console.error('Failed for', job.title, err);
    }
  }
  console.log('\nDone uploading!');
})();
