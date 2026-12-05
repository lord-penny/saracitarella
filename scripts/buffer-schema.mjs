// Stampa le parti dello schema GraphQL di Buffer che servono a modificare le bozze (solo lettura).
const KEY = process.env.BUFFER_API_KEY;
const r = await fetch('https://api.buffer.com', {
  method: 'POST',
  headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: `{ __schema { queryType { fields { name args { name type { name kind ofType { name kind ofType { name } } } } } }
    mutationType { fields { name args { name type { name kind ofType { name } } } } } } }` }),
});
const j = await r.json();
const s = j.data?.__schema;
if (!s) { console.log(JSON.stringify(j).slice(0, 2000)); process.exit(1); }
console.log('QUERY:', s.queryType.fields.map((f) => `${f.name}(${f.args.map((a) => a.name + ':' + (a.type.name || a.type.ofType?.name || a.type.ofType?.ofType?.name)).join(',')})`).join(' | '));
console.log('MUTATION:', s.mutationType.fields.map((f) => `${f.name}(${f.args.map((a) => a.name + ':' + (a.type.name || a.type.ofType?.name)).join(',')})`).join(' | '));
for (const t of ['EditPostInput', 'DeletePostInput', 'PostsInput', 'PostsFiltersInput', 'Post', 'UpdatePostInput']) {
  const q = await fetch('https://api.buffer.com', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: `{ __type(name: "${t}") { inputFields { name type { name kind ofType { name } } } fields { name } } }` }),
  });
  const tj = await q.json();
  const ty = tj.data?.__type;
  if (ty) console.log(t + ':', (ty.inputFields || ty.fields || []).map((f) => f.name + (f.type ? ':' + (f.type.name || f.type.ofType?.name) : '')).join(', '));
}
