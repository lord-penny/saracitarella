// Mette su Buffer (Instagram di Sara) i post e le storie di un file della cartella social/.
// Usato dal workflow .github/workflows/social.yml con il segreto BUFFER_API_KEY.
//   node scripts/buffer-coda.mjs <file.json> prova            -> controlla chiave, canale e immagini, non crea nulla
//   node scripts/buffer-coda.mjs <file.json> pubblica [id,id] -> crea i post (solo quelli indicati, se ci sono)
// Un post con "bozza": true resta tra le bozze di Buffer, da controllare prima della pubblicazione.
import { readFile } from 'node:fs/promises';

const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads/url';
const SITO = 'https://saracitarella.it';
const KEY = process.env.BUFFER_API_KEY;
const [file, azione = 'prova', solo = ''] = process.argv.slice(2);

if (!KEY) throw new Error('Manca il segreto BUFFER_API_KEY');
const auth = { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };

async function gql(query, variables = {}) {
  const r = await fetch(API, { method: 'POST', headers: auth, body: JSON.stringify({ query, variables }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`Buffer ${r.status}: ${JSON.stringify(j.errors ?? j)}`);
  return j.data;
}

const { account } = await gql('query { account { organizations { id name } } }');
const orgs = account.organizations;
console.log('Organizzazioni:', orgs.map((o) => o.name).join(', '));
const canali = [];
for (const o of orgs) {
  const { channels } = await gql(
    `query { channels(input: { organizationId: ${JSON.stringify(o.id)} }) { id name service } }`,
  );
  canali.push(...channels.map((c) => ({ ...c, org: o.id })));
}
console.log('Canali:', canali.map((c) => `${c.service}:${c.name}`).join(', '));
const ig = canali.find((c) => c.service === 'instagram');
if (!ig) throw new Error('Nessun canale Instagram collegato a questo account Buffer');
console.log(`Uso il canale Instagram: ${ig.name}`);

const ora = Date.now();
const scelti = solo.split(',').map((s) => s.trim()).filter(Boolean);
const coda = JSON.parse(await readFile(file, 'utf8')).filter(
  (p) => (scelti.length ? scelti.includes(p.id) : true) && new Date(p.quando).getTime() > ora + 10 * 60e3,
);
console.log(`Da creare: ${coda.map((p) => `${p.id} (${p.quando})`).join(', ') || 'nessuno'}`);

for (const p of coda) {
  for (const img of p.immagini) {
    const head = await fetch(SITO + img, { method: 'HEAD' });
    if (!head.ok) throw new Error(`Immagine non raggiungibile: ${SITO + img} (${head.status})`);
  }
}
if (azione !== 'pubblica') {
  console.log('Prova completata: chiave, canale e immagini ok. Nessun post creato.');
  process.exit(0);
}

// Buffer scarica l'immagine dal sito: a volte la richiesta fallisce, quindi riprova fino a 4 volte.
async function carica(img, org) {
  const nome = img.split('/').pop();
  let ultimo = '';
  for (let tentativo = 1; tentativo <= 4; tentativo++) {
    const r = await fetch(UPLOADS, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ url: SITO + img, metadata: { name: nome, organizationId: org } }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.id) {
      if (j.status && j.status !== 'ready') await new Promise((ok) => setTimeout(ok, 15000));
      return j.id;
    }
    ultimo = `${r.status} ${JSON.stringify(j)}`;
    await new Promise((ok) => setTimeout(ok, 10000 * tentativo));
  }
  throw new Error(`Caricamento immagine ${nome} fallito: ${ultimo}`);
}

// Scrive l'input come letterale GraphQL (i valori di questi campi sono enum, senza virgolette).
const ENUM = new Set(['schedulingType', 'mode', 'type']);
const lett = (v, k) =>
  Array.isArray(v) ? `[${v.map((x) => lett(x)).join(', ')}]`
  : v && typeof v === 'object' ? `{ ${Object.entries(v).map(([kk, vv]) => `${kk}: ${lett(vv, kk)}`).join(', ')} }`
  : ENUM.has(k) ? v
  : JSON.stringify(v);
const CREA = (input) => `mutation {
  createPost(input: ${lett(input)}) {
    ... on PostActionSuccess { post { id dueAt } }
    ... on MutationError { message }
  }
}`;

let errori = 0;
for (const p of coda) {
  const storia = p.tipo === 'storia';
  const instagram = storia
    ? { type: 'story', shouldShareToFeed: false, ...(p.link ? { link: p.link } : {}) }
    : { type: 'post', shouldShareToFeed: true };
  try {
    const assets = [];
    for (const img of p.immagini) assets.push({ image: { id: await carica(img, ig.org), metadata: { altText: p.alt } } });
    const { createPost } = await gql(CREA({
      channelId: ig.id,
      text: p.instagram,
      schedulingType: 'automatic',
      mode: 'customScheduled',
      dueAt: p.quando,
      assets,
      metadata: { instagram },
      ...(p.bozza ? { saveToDraft: true } : {}),
    }));
    if (createPost.message) throw new Error(createPost.message);
    console.log(`✓ ${p.id} ${p.bozza ? 'salvato tra le bozze' : 'programmato'} per ${createPost.post.dueAt}`);
  } catch (e) {
    errori++;
    console.error(`✗ ${p.id}: ${e.message}`);
  }
}
if (errori) process.exit(1);
