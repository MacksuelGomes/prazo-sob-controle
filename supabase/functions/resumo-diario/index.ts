// ============================================================
// Dux Jurídico — resumo diário por e-mail (Supabase Edge Function)
// ------------------------------------------------------------
// Roda no Supabase (plano gratuito) e envia pelo Resend (gratuito).
// NENHUMA chave secreta fica no front: tudo vem de secrets do
// Supabase (Edge Functions → Secrets). Ver 12-notificacoes-email.md.
//
// Secrets necessários:
//   RESEND_API_KEY               chave da conta Resend
//   FIREBASE_SERVICE_ACCOUNT_JSON JSON da conta de serviço do
//                                Firebase (leitura do Firestore)
//   FIREBASE_API_KEY             apiKey pública do app web
//                                (valida o token do botão de teste)
//   CRON_SECRET                  segredo do agendamento (pg_cron)
// Opcionais:
//   EMAIL_FROM  padrão "Dux Jurídico <resumo@duxjuridico.com.br>"
//   APP_URL     padrão "https://duxjuridico.com.br/app/"
//
// Modos:
//   POST {acao:"teste", empresaId} + Authorization: Bearer
//        <Firebase ID token>  → envia só para o próprio usuário.
//   POST {acao:"cron"} + header x-cron-secret → varre empresas e
//        envia para quem ligou o resumo e cujo horário (fuso
//        America/Sao_Paulo) é a hora atual. Sem secret configurado,
//        responde 503 honesto — nunca finge que enviou.
// ============================================================

const FUSO = 'America/Sao_Paulo';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function esc(valor: unknown): string {
  return String(valor ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// Data/hora atuais no fuso de São Paulo: { data: 'AAAA-MM-DD', hora: 8 }
function agoraSP(): { data: string; hora: number } {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const p = Object.fromEntries(partes.map((x) => [x.type, x.value]));
  return { data: `${p.year}-${p.month}-${p.day}`, hora: parseInt(p.hour, 10) % 24 };
}

function somarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function fmtData(iso: string): string {
  if (!iso) return '—';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

// ---------- Firestore via REST com conta de serviço ----------

interface ContaServico { client_email: string; private_key: string; project_id: string }

function base64url(dados: Uint8Array | string): string {
  const bytes = typeof dados === 'string' ? new TextEncoder().encode(dados) : dados;
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function tokenGoogle(conta: ContaServico): Promise<string> {
  const agora = Math.floor(Date.now() / 1000);
  const cabecalho = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const corpo = base64url(JSON.stringify({
    iss: conta.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: agora, exp: agora + 3600,
  }));
  const pem = conta.private_key
    .replace('-----BEGIN PRIVATE KEY-----', '')
    .replace('-----END PRIVATE KEY-----', '')
    .replaceAll(/\s/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const chave = await crypto.subtle.importKey(
    'pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'],
  );
  const assinatura = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5', chave, new TextEncoder().encode(`${cabecalho}.${corpo}`),
  );
  const jwt = `${cabecalho}.${corpo}.${base64url(new Uint8Array(assinatura))}`;
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt,
    }),
  });
  if (!resp.ok) throw new Error(`OAuth Google falhou (${resp.status})`);
  return (await resp.json()).access_token as string;
}

// Converte valor REST do Firestore para JS simples.
function valorFirestore(v: Record<string, unknown>): unknown {
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: Record<string, unknown>[] }).values ?? [];
    return arr.map(valorFirestore);
  }
  if ('mapValue' in v) return camposFirestore((v.mapValue as { fields?: object }).fields ?? {});
  return null;
}

function camposFirestore(fields: Record<string, Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, valorFirestore(v)]));
}

class Firestore {
  constructor(private projeto: string, private token: string) {}
  private base() {
    return `https://firestore.googleapis.com/v1/projects/${this.projeto}/databases/(default)/documents`;
  }
  private async pedir(url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
    const resp = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
    });
    if (resp.status === 404) return {};
    if (!resp.ok) throw new Error(`Firestore ${resp.status}: ${await resp.text()}`);
    return await resp.json();
  }
  async listar(caminho: string): Promise<Record<string, unknown>[]> {
    const docs: Record<string, unknown>[] = [];
    let pagina = '';
    do {
      const url = `${this.base()}/${caminho}?pageSize=300${pagina ? `&pageToken=${pagina}` : ''}`;
      const r = await this.pedir(url);
      for (const d of (r.documents as Record<string, unknown>[] ?? [])) {
        const nome = String(d.name);
        docs.push({ id: nome.split('/').pop(), ...camposFirestore((d.fields ?? {}) as never) });
      }
      pagina = String(r.nextPageToken ?? '');
    } while (pagina);
    return docs;
  }
  async obter(caminho: string): Promise<Record<string, unknown> | null> {
    const r = await this.pedir(`${this.base()}/${caminho}`);
    if (!r.fields) return null;
    return camposFirestore(r.fields as never);
  }
  async gravar(caminho: string, campos: Record<string, string>): Promise<void> {
    const fields = Object.fromEntries(
      Object.entries(campos).map(([k, v]) => [k, { stringValue: v }]),
    );
    await this.pedir(`${this.base()}/${caminho}`, {
      method: 'PATCH', body: JSON.stringify({ fields }),
    });
  }
}

// ---------- Montagem do resumo ----------

interface Resumo {
  vencidos: Record<string, unknown>[];
  hoje: Record<string, unknown>[];
  proximos: Record<string, unknown>[];
  pautasHoje: Record<string, unknown>[];
  publicacoesPendentes: Record<string, unknown>[];
  semResponsavel: number;
  semConferencia: number;
  total: number;
}

function montarResumo(
  prazos: Record<string, unknown>[], pautas: Record<string, unknown>[],
  publicacoes: Record<string, unknown>[], hoje: string,
): Resumo {
  const abertos = prazos.filter((p) => p.status !== 'concluido');
  const porData = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    String(a.dataFatal ?? '').localeCompare(String(b.dataFatal ?? ''));
  const vencidos = abertos.filter((p) => String(p.dataFatal ?? '') < hoje).sort(porData);
  const deHoje = abertos.filter((p) => p.dataFatal === hoje).sort(porData);
  const limite = somarDias(hoje, 7);
  const proximos = abertos
    .filter((p) => String(p.dataFatal ?? '') > hoje && String(p.dataFatal ?? '') <= limite)
    .sort(porData);
  const pautasHoje = pautas
    .filter((p) => String(p.dataHora ?? '').startsWith(hoje))
    .sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)));
  const publicacoesPendentes = publicacoes.filter((p) => (p.triagem ?? 'pendente') === 'pendente');
  const semResponsavel = abertos.filter((p) => !p.responsavelUid).length;
  const semConferencia = abertos.filter((p) => (p.status ?? 'pendente') === 'pendente').length;
  return {
    vencidos, hoje: deHoje, proximos, pautasHoje, publicacoesPendentes,
    semResponsavel, semConferencia,
    total: vencidos.length + deHoje.length + proximos.length + pautasHoje.length +
      publicacoesPendentes.length,
  };
}

const TIPOS_PAUTA: Record<string, string> = {
  audiencia: 'Audiência', reuniao: 'Reunião', pericia: 'Perícia',
  diligencia: 'Diligência', compromisso: 'Compromisso', outro: 'Compromisso',
};

function templateEmail(opts: {
  nomeUsuario: string; nomeEmpresa: string; resumo: Resumo;
  nomes: Map<string, string>; hoje: string; appUrl: string; teste: boolean;
}): { assunto: string; html: string; texto: string } {
  const { resumo: r, nomes, hoje, appUrl } = opts;
  const assunto = `${opts.teste ? '[Teste] ' : ''}Resumo do dia — ${r.vencidos.length} vencido(s), ` +
    `${r.hoje.length} para hoje · Dux Jurídico`;

  const linhaPrazo = (p: Record<string, unknown>) =>
    `<li style="margin:0 0 8px"><strong>${esc(p.tipo || 'Prazo')}</strong> — fatal ${fmtData(String(p.dataFatal ?? ''))}` +
    ` · responsável: ${esc(nomes.get(String(p.responsavelUid ?? '')) || 'sem responsável')}` +
    ` · ${esc(p.status ?? 'pendente')}</li>`;
  const secao = (titulo: string, itens: string[], vazio: string) => `
    <h2 style="font-size:15px;color:#0a1f44;border-bottom:2px solid #c9a227;padding-bottom:4px;margin:22px 0 10px">${esc(titulo)} (${itens.length})</h2>
    ${itens.length ? `<ul style="margin:0;padding-left:18px">${itens.join('')}</ul>` : `<p style="margin:0;color:#555">${esc(vazio)}</p>`}`;

  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;color:#1c1c1c">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px">
    <div style="background:#0a1f44;color:#fff;padding:20px 24px;border-radius:8px 8px 0 0">
      <p style="margin:0;font-size:20px;font-weight:bold">Dux Jurídico</p>
      <p style="margin:4px 0 0;color:#c9a227;font-size:13px">Prazo sob controle, sem depender da memória</p>
    </div>
    <div style="background:#fff;padding:24px;border-radius:0 0 8px 8px;font-size:14px;line-height:1.55">
      <p style="margin:0">Bom dia, ${esc(opts.nomeUsuario || 'equipe')}. Resumo de ${fmtData(hoje)}` +
      `${opts.nomeEmpresa ? ` — ${esc(opts.nomeEmpresa)}` : ''}.</p>
      ${secao('Prazos vencidos', r.vencidos.map(linhaPrazo), 'Nenhum prazo vencido.')}
      ${secao('Vencem hoje', r.hoje.map(linhaPrazo), 'Nada vence hoje.')}
      ${secao('Próximos 7 dias', r.proximos.map(linhaPrazo), 'Nada vencendo na próxima semana.')}
      ${secao('Pautas de hoje', r.pautasHoje.map((p) =>
        `<li style="margin:0 0 8px"><strong>${esc(TIPOS_PAUTA[String(p.tipo)] || 'Compromisso')}</strong>` +
        ` às ${esc(String(p.dataHora ?? '').slice(11, 16))}` +
        `${p.localOuLink ? ` · ${esc(p.localOuLink)}` : ''}</li>`), 'Nenhuma pauta hoje.')}
      ${secao('Publicações aguardando triagem', r.publicacoesPendentes.slice(0, 10).map((p) =>
        `<li style="margin:0 0 8px">Disponibilizada em ${fmtData(String(p.dataDisponibilizacao ?? ''))}` +
        `${p.processo ? ` · ${esc(p.processo)}` : ''}</li>`), 'Nenhuma publicação sem triagem.')}
      <h2 style="font-size:15px;color:#0a1f44;border-bottom:2px solid #c9a227;padding-bottom:4px;margin:22px 0 10px">Risco operacional</h2>
      <p style="margin:0">Sem responsável: <strong>${r.semResponsavel}</strong> · ` +
      `Sem conferência: <strong>${r.semConferencia}</strong></p>
      <p style="margin:24px 0 0"><a href="${esc(appUrl)}" style="background:#0a1f44;color:#fff;` +
      `text-decoration:none;padding:10px 18px;border-radius:6px;display:inline-block">Abrir o Dux Jurídico</a></p>
      <p style="margin:16px 0 0;color:#555;font-size:12px">Confira sempre a data fatal no processo: ` +
      `este resumo organiza, quem decide é gente. Para desligar, abra Alertas no sistema.</p>
    </div>
    <p style="text-align:center;color:#777;font-size:12px;margin:16px 0 0">© 2026 Ascensão Empreendedora. ` +
    `Todos os direitos reservados. Dux Jurídico é um produto Ascensão Empreendedora.</p>
  </div></body></html>`;

  const texto = [
    `Resumo do dia ${fmtData(hoje)} — Dux Jurídico`,
    `Vencidos: ${r.vencidos.length} · Hoje: ${r.hoje.length} · Próximos 7 dias: ${r.proximos.length}`,
    `Pautas de hoje: ${r.pautasHoje.length} · Publicações sem triagem: ${r.publicacoesPendentes.length}`,
    `Sem responsável: ${r.semResponsavel} · Sem conferência: ${r.semConferencia}`,
    `Abrir: ${appUrl}`,
  ].join('\n');
  return { assunto, html, texto };
}

async function enviarResend(
  chave: string, de: string, para: string,
  msg: { assunto: string; html: string; texto: string },
): Promise<void> {
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: de, to: [para], subject: msg.assunto, html: msg.html, text: msg.texto }),
  });
  if (!resp.ok) throw new Error(`Resend ${resp.status}: ${await resp.text()}`);
}

// ---------- Fluxo principal ----------

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return json({ erro: 'metodo_nao_suportado' }, 405);

  const resendKey = Deno.env.get('RESEND_API_KEY');
  const contaJson = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
  const faltando = [
    ...(!resendKey ? ['RESEND_API_KEY'] : []),
    ...(!contaJson ? ['FIREBASE_SERVICE_ACCOUNT_JSON'] : []),
  ];
  if (faltando.length) {
    return json({
      erro: 'nao_configurado', faltando,
      mensagem: 'O envio por e-mail ainda não foi ativado (faltam credenciais no servidor).',
    }, 503);
  }

  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { /* corpo vazio = cron */ }
  const acao = String(corpo.acao ?? 'cron');
  const de = Deno.env.get('EMAIL_FROM') ?? 'Dux Jurídico <resumo@duxjuridico.com.br>';
  const appUrl = Deno.env.get('APP_URL') ?? 'https://duxjuridico.com.br/app/';
  const { data: hoje, hora } = agoraSP();

  try {
    const conta = JSON.parse(contaJson!) as ContaServico;
    const fs = new Firestore(conta.project_id, await tokenGoogle(conta));
    const usuarios = await fs.listar('usuarios');
    const porUid = new Map(usuarios.map((u) => [String(u.id), u]));

    async function resumoDaEmpresa(empresaId: string) {
      const [prazos, pautas, publicacoes, empresa] = await Promise.all([
        fs.listar(`empresas/${empresaId}/prazos`),
        fs.listar(`empresas/${empresaId}/pautas`),
        fs.listar(`empresas/${empresaId}/publicacoes`),
        fs.obter(`empresas/${empresaId}`),
      ]);
      const membros = usuarios.filter((u) => u.empresaId === empresaId);
      const nomes = new Map(membros.map((m) => [String(m.id), String(m.nome || m.email || '')]));
      return { resumo: montarResumo(prazos, pautas, publicacoes, hoje), empresa, membros, nomes };
    }

    if (acao === 'teste') {
      const apiKey = Deno.env.get('FIREBASE_API_KEY');
      const idToken = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
      if (!apiKey || !idToken) return json({ erro: 'sem_autenticacao' }, 401);
      const lookup = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) },
      );
      if (!lookup.ok) return json({ erro: 'token_invalido' }, 401);
      const uid = (await lookup.json()).users?.[0]?.localId as string | undefined;
      const perfil = uid ? porUid.get(uid) : undefined;
      if (!perfil?.email || !perfil.empresaId) return json({ erro: 'perfil_nao_encontrado' }, 403);
      const { resumo, empresa, nomes } = await resumoDaEmpresa(String(perfil.empresaId));
      const msg = templateEmail({
        nomeUsuario: String(perfil.nome ?? ''), nomeEmpresa: String(empresa?.nome ?? ''),
        resumo, nomes, hoje, appUrl, teste: true,
      });
      await enviarResend(resendKey!, de, String(perfil.email), msg);
      return json({ ok: true, enviadoPara: perfil.email });
    }

    // Cron: exige segredo próprio, nunca aceita chamada anônima.
    const segredo = Deno.env.get('CRON_SECRET');
    if (!segredo || req.headers.get('x-cron-secret') !== segredo) {
      return json({ erro: 'cron_nao_autorizado' }, 401);
    }

    const empresas = await fs.listar('empresas');
    let enviados = 0; let pulados = 0; const erros: string[] = [];
    for (const empresa of empresas) {
      const empresaId = String(empresa.id);
      const { resumo, membros, nomes } = await resumoDaEmpresa(empresaId);
      for (const membro of membros) {
        if (membro.ativo === false || !membro.email) { pulados++; continue; }
        const prefs = await fs.obter(`empresas/${empresaId}/configuracoes/alertas-${membro.id}`);
        if (prefs?.resumoDiario === false) { pulados++; continue; }
        const horaPref = parseInt(String(prefs?.horario ?? '08:00').slice(0, 2), 10);
        if (horaPref !== hora) { pulados++; continue; }
        if (resumo.total === 0 && prefs?.enviarMesmoVazio !== true) { pulados++; continue; }
        const marca = await fs.obter(`empresas/${empresaId}/configuracoes/resumo-enviado-${membro.id}`);
        if (marca?.data === hoje) { pulados++; continue; }
        try {
          const msg = templateEmail({
            nomeUsuario: String(membro.nome ?? ''), nomeEmpresa: String(empresa.nome ?? ''),
            resumo, nomes, hoje, appUrl, teste: false,
          });
          await enviarResend(resendKey!, de, String(membro.email), msg);
          await fs.gravar(`empresas/${empresaId}/configuracoes/resumo-enviado-${membro.id}`,
            { data: hoje });
          enviados++;
        } catch (e) {
          erros.push(`${empresaId}/${membro.id}: ${e instanceof Error ? e.message : e}`);
        }
      }
    }
    return json({ ok: true, enviados, pulados, erros });
  } catch (e) {
    console.error(e);
    return json({ erro: 'falha_interna', mensagem: e instanceof Error ? e.message : String(e) }, 500);
  }
});
