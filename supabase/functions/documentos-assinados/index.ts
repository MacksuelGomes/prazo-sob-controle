// Dux Jurídico — URL assinada de documento (Supabase Edge Function)
// POST { caminho } + Authorization: Bearer <Firebase ID token>
// Secrets: FIREBASE_API_KEY, FIREBASE_SERVICE_ACCOUNT_JSON,
//          SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Verifica o usuário no Firebase, confere usuarios/{uid}.empresaId
// contra o primeiro segmento do caminho e só então assina (5 min).
// Deploy e secrets são externos; sem eles responde 503 honesto.
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
function base64url(dados: Uint8Array | string): string {
  const bytes = typeof dados === 'string' ? new TextEncoder().encode(dados) : dados;
  let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
async function tokenGoogle(conta: {client_email:string;private_key:string}): Promise<string> {
  const agora = Math.floor(Date.now() / 1000);
  const jwtSemAssinatura = `${base64url(JSON.stringify({alg:'RS256',typ:'JWT'}))}.${base64url(JSON.stringify({iss:conta.client_email,scope:'https://www.googleapis.com/auth/datastore',aud:'https://oauth2.googleapis.com/token',iat:agora,exp:agora+3600}))}`;
  const pem = conta.private_key.replace('-----BEGIN PRIVATE KEY-----','').replace('-----END PRIVATE KEY-----','').replaceAll(/\s/g,'');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const chave = await crypto.subtle.importKey('pkcs8', der, {name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'}, false, ['sign']);
  const assinatura = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(jwtSemAssinatura));
  const resp = await fetch('https://oauth2.googleapis.com/token', { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${jwtSemAssinatura}.${base64url(new Uint8Array(assinatura))}`}) });
  if (!resp.ok) throw new Error('OAuth Google falhou');
  return (await resp.json()).access_token as string;
}
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405);
  const firebaseApiKey = Deno.env.get('FIREBASE_API_KEY');
  const contaJson = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRole = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!firebaseApiKey || !contaJson || !supabaseUrl || !serviceRole) return json({ erro: 'Função não configurada (secrets pendentes).' }, 503);
  const idToken = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!idToken) return json({ erro: 'Sem token.' }, 401);
  const { caminho } = await req.json().catch(() => ({}));
  if (!caminho || String(caminho).includes('..')) return json({ erro: 'Caminho inválido.' }, 400);
  const lookup = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseApiKey}`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({idToken}) });
  if (!lookup.ok) return json({ erro: 'Token inválido.' }, 401);
  const uid = (await lookup.json())?.users?.[0]?.localId;
  if (!uid) return json({ erro: 'Token inválido.' }, 401);
  const conta = JSON.parse(contaJson);
  const accessToken = await tokenGoogle(conta);
  const perfilResp = await fetch(`https://firestore.googleapis.com/v1/projects/${conta.project_id}/databases/(default)/documents/usuarios/${uid}`, { headers:{Authorization:`Bearer ${accessToken}`} });
  if (!perfilResp.ok) return json({ erro: 'Perfil não encontrado.' }, 403);
  const campos = (await perfilResp.json())?.fields || {};
  const empresaId = campos.empresaId?.stringValue;
  const ativo = campos.ativo?.booleanValue !== false;
  if (!ativo || !empresaId || String(caminho).split('/')[0] !== empresaId) return json({ erro: 'Sem acesso a este documento.' }, 403);
  const sign = await fetch(`${supabaseUrl}/storage/v1/object/sign/documentos/${String(caminho).split('/').map(encodeURIComponent).join('/')}`, { method:'POST', headers:{apikey:serviceRole,Authorization:`Bearer ${serviceRole}`,'Content-Type':'application/json'}, body:JSON.stringify({expiresIn:300}) });
  if (!sign.ok) return json({ erro: 'Não foi possível assinar o documento.' }, 502);
  const dados = await sign.json();
  return json({ url: `${supabaseUrl}/storage/v1${dados.signedURL || dados.signedUrl}`, expiraEmSegundos: 300 });
});
