// Confere as respostas. O Google responde 200 mesmo quando parte das conversões falha
// (partialFailureError), então a falha é transformada em erro de execução aqui,
// para aparecer no histórico do n8n e disparar o seu Error Workflow.
const { errorMessage } = require('../lib/normalize');

const read = (name) => {
  try {
    return $(name).all().map((i) => i.json);
  } catch (e) {
    return null; // node não executou (nada a enviar para essa plataforma)
  }
};

const google = read('Google Ads: enviar conversões');
const meta = read('Meta: enviar eventos');
const problems = [];
for (const r of google || []) {
  if (r.error) problems.push(`Google Ads: ${errorMessage(r.error)}`);
  else if (r.partialFailureError) problems.push(`Google Ads recusou parte das conversões: ${errorMessage(r.partialFailureError)}`);
}
for (const r of meta || []) {
  if (r.error) problems.push(`Meta: ${errorMessage(r.error)}`);
}
if (problems.length) throw new Error(problems.join(' | '));
return [{ json: { ok: true, google: google ? google[0] : 'não enviado', meta: meta ? meta[0] : 'não enviado' } }];
