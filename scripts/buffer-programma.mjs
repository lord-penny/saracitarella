// Passa le bozze di Buffer (Instagram di Sara) a pubblicazione programmata, con le date dei file in social/.
// Le bozze si riconoscono dall'orario con cui sono state create ("prima" nel file, oppure "quando" se manca).
//   node scripts/buffer-programma.mjs prova     -> mostra cosa farebbe, senza cambiare nulla
//   node scripts/buffer-programma.mjs programma -> programma le bozze in ordine di data
import { readFile, readdir } from 'node:fs/promises';

const KEY = process.env.BUFFER_API_KEY;
const [azione = 'prova'] = process.argv.slice(2);
if (!KEY) throw new Error('Manca il segreto BUFFER_API_KEY');
async function gql(query) {
  const r = await fetch('https://api.buffer.com', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`Buffer ${r.status}: ${JSON.stringify(j.errors ?? j)}`);
  return j.data;
}

const { account } = await gql('query { account { organizations { id } } }');
const org = account.organizations[0].id;
const { channels } = await gql(`query { channels(input: { organizationId: ${JSON.stringify(org)} }) { id name service } }`);
const ig = channels.find((c) => c.service === 'instagram');
if (!ig) throw new Error('Nessun canale Instagram');

// Tutti i file .json della cartella social/ (post, storie e reel di ogni mese).
const voci = [];
for (const f of (await readdir('social')).filter((n) => n.endsWith('.json'))) {
  voci.push(...JSON.parse(await readFile(`social/${f}`, 'utf8')));
}
const { posts } = await gql(`query { posts(first: 100, input: { organizationId: ${JSON.stringify(org)},
  filter: { channelIds: [${JSON.stringify(ig.id)}], status: [draft] } }) { edges { node { id dueAt status } } } }`);
const bozze = posts.edges.map((e) => e.node);
console.log(`Bozze su ${ig.name}: ${bozze.length}`);

const t = (s) => new Date(s).getTime();
const piano = [];
for (const v of voci) {
  if (v.bozza === true) continue; // ancora da controllare: resta in bozza
  const b =bozze.find((x) => t(x.dueAt) === t(v.prima ?? v.quando));
  if (!b) { console.log(`- ${v.id}: bozza non trovata, la salto`); continue; }
  piano.push({ ...v, postId: b.id });
}
piano.sort((a, b) => t(a.quando) - t(b.quando));
for (const p of piano) console.log(`${p.id}: ${p.prima ?? p.quando} -> ${p.quando}`);
if (azione !== 'programma') { console.log('Prova: nessuna modifica.'); process.exit(0); }

let fatti = 0;
for (const p of piano) {
  const { editPost } = await gql(`mutation { editPost(input: { id: ${JSON.stringify(p.postId)}, dueAt: ${JSON.stringify(p.quando)},
    mode: customScheduled, schedulingType: ${p.notifica ? 'notification' : 'automatic'}, saveToDraft: false }) {
    ... on PostActionSuccess { post { id dueAt status } }
    ... on MutationError { message } } }`);
  if (editPost.message) {
    console.error(`✗ ${p.id}: ${editPost.message}`);
    console.error(`Programmati ${fatti}; gli altri restano in bozza.`);
    // Limite del piano gratuito (10 programmati): non è un errore, il resto si programma nei giorni seguenti.
    process.exit(/limit reached/i.test(editPost.message) ? 0 : 1);
  }
  fatti++;
  console.log(`✓ ${p.id} programmato per ${editPost.post.dueAt} (${editPost.post.status})`);
}
console.log(`Programmati ${fatti} su ${piano.length}.`);
