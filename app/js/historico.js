// Módulos Histórico e Alertas — Dux Jurídico
// Histórico: empresas/{empresaId}/historico (últimos registros).
// Alertas: preferências em empresas/{empresaId}/configuracoes/alertas-{uid}
// e "Resumo do dia" gerado dos dados atuais. O envio por e-mail roda no
// backend (Supabase Edge Function resumo-diario + Resend); o botão de
// teste chama esse endpoint com o token do usuário e mostra o erro real
// enquanto a ativação (conta Resend + secrets) não for concluída.

import {
  doc,
  getDoc,
  setDoc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { auth, db } from './firebase-config.js';
import { supabaseConfig } from './supabase-config.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  fmtDataHora,
  diasAte,
  rotuloDiasRestantes,
  toast,
  estadoVazio,
  badge,
  cabecalhoModulo,
  cabecalhoEmbutido,
  fmtMomento,
  nomeMembro,
  registrarHistorico,
} from './ui.js';
import { TIPOS_PAUTA } from './pautas.js';

// ---------- Histórico e auditoria ----------

export function montarHistorico(container, ctx, params = {}) {
  const embutido = Boolean(params.cadastroId);
  container.innerHTML = `
    ${embutido
      ? cabecalhoEmbutido({ titulo: 'Histórico', podeEscrever: false })
      : cabecalhoModulo({
          titulo: 'Histórico e auditoria',
          apoio: 'Quem fez o quê no ambiente da empresa: criações, edições, exclusões e conferências.',
          podeEscrever: false,
        })}
    <div id="historico-lista"><p class="carregando">Carregando…</p></div>`;

  const listaEl = container.querySelector('#historico-lista');
  const consulta = query(
    colecaoEmpresa(ctx.empresaId, 'historico'),
    orderBy('criadoEm', 'desc'),
    limit(embutido ? 300 : 100)
  );

  const cancelar = onSnapshot(
    consulta,
    (snap) => {
      const todos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const registros = embutido
        ? todos.filter((r) => r.cadastroId === params.cadastroId || r.entidadeId === params.cadastroId)
        : todos;
      if (registros.length === 0) {
        listaEl.innerHTML = estadoVazio(
          'Nenhum registro ainda.',
          embutido ? 'Movimentações deste cadastro e dos itens ligados a ele aparecem aqui.' : 'Assim que a equipe criar, editar ou conferir algo, aparece aqui.'
        );
        return;
      }
      listaEl.innerHTML = `<ul class="lista">${registros
        .map(
          (registro) => `
        <li class="item">
          <div class="item-corpo">
            <p class="item-titulo">${esc(registro.nome || 'Membro')} ${esc(registro.acao || '')}
              ${esc(registro.entidade || '')}</p>
            <p class="item-meta">
              <span>${fmtMomento(registro.criadoEm)}</span>
              ${registro.descricao ? `<span>${esc(registro.descricao)}</span>` : ''}
            </p>
          </div>
        </li>`
        )
        .join('')}</ul>`;
    },
    (erro) => {
      console.error(erro);
      listaEl.innerHTML = estadoVazio('Não foi possível carregar.', 'Recarregue a página e tente de novo.');
    }
  );

  return cancelar;
}

// ---------- Alertas e resumo do dia ----------

// Escalonamento dos alertas. Cada item cai em UMA faixa, da mais
// urgente para a menos: vencido -> hoje -> próximas 24h -> próximos
// 7 dias. Datas sem hora (prazo/documento): amanhã conta como 24h.
// Pautas têm hora: hoje (ainda por vir) manda sobre 24h; pauta já
// passada só entra como vencida nos últimos 7 dias, para o histórico
// antigo não inundar o resumo.
export const FAIXAS_ALERTA = [
  { chave: 'vencido', rotulo: 'Vencidos' },
  { chave: 'hoje', rotulo: 'Hoje' },
  { chave: '24h', rotulo: 'Próximas 24 horas' },
  { chave: '7dias', rotulo: 'Próximos 7 dias' },
];

function faixaData(iso) {
  const dias = diasAte(iso);
  if (dias === null) return null;
  if (dias < 0) return 'vencido';
  if (dias === 0) return 'hoje';
  if (dias === 1) return '24h';
  if (dias <= 7) return '7dias';
  return null;
}

function faixaDataHora(valor, agora = new Date()) {
  const inicio = valor ? new Date(valor) : null;
  if (!inicio || Number.isNaN(inicio.getTime())) return null;
  const diffMs = inicio.getTime() - agora.getTime();
  if (diffMs < 0) return diffMs >= -7 * 86400000 ? 'vencido' : null;
  const mesmoDia =
    inicio.getFullYear() === agora.getFullYear() &&
    inicio.getMonth() === agora.getMonth() &&
    inicio.getDate() === agora.getDate();
  if (mesmoDia) return 'hoje';
  if (diffMs <= 24 * 3600000) return '24h';
  if (diffMs <= 7 * 86400000) return '7dias';
  return null;
}

export function montarAlertas(container, ctx) {
  let prazos = [];
  let pautas = [];
  let documentos = [];
  let publicacoes = [];

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Alertas',
      apoio: 'Resumo diário por e-mail e a prévia do resumo de hoje, gerada dos dados atuais.',
      podeEscrever: false,
    })}
    <div class="aviso aviso-ia">
      <strong>Resumo diário por e-mail</strong> para
      ${esc(ctx.perfil.email || 'o seu e-mail de login')}, no horário escolhido
      (fuso de Brasília). Se o envio ainda não estiver ativado no servidor,
      o botão de teste avisa na hora — nada é fingido.
    </div>
    <form id="form-alertas" class="bloco-form">
      <label class="checklist-item">
        <input type="checkbox" id="alertas-resumo-diario" checked>
        <span>Receber o resumo diário por e-mail</span>
      </label>
      <label for="alertas-horario">Horário do envio</label>
      <select id="alertas-horario">
        ${['06:00', '07:00', '08:00', '09:00', '10:00']
          .map((h) => `<option value="${h}" ${h === '08:00' ? 'selected' : ''}>${h}</option>`)
          .join('')}
      </select>
      <label for="alertas-antecedencia">Avisar prazos com quantos dias de antecedência?</label>
      <input type="number" id="alertas-antecedencia" min="0" max="30" step="1" value="3">
      <label class="checklist-item">
        <input type="checkbox" id="alertas-pautas" checked>
        <span>Incluir pautas do dia</span>
      </label>
      <label class="checklist-item">
        <input type="checkbox" id="alertas-mesmo-vazio">
        <span>Enviar mesmo sem urgências</span>
      </label>
      <button type="submit" class="botao botao-primario" ${ctx.podeEscrever ? '' : 'disabled'}>
        Salvar preferências
      </button>
      <button type="button" id="alertas-teste" class="botao botao-secundario">
        Enviar resumo de teste para o meu e-mail
      </button>
      <p class="dica" id="alertas-teste-status" role="status"></p>
      ${ctx.podeEscrever ? '' : '<p class="dica">Seu papel é de leitura: preferências ficam como estão.</p>'}
    </form>
    <h2 class="subtitulo">Prévia do resumo de hoje</h2>
    <p class="apoio">Alertas escalonados — vencidos, hoje, próximas 24 horas e
      próximos 7 dias — juntando prazos, documentos e pautas.</p>
    <div class="painel-atalhos">
      <button type="button" class="botao botao-secundario" id="alertas-copiar">Copiar resumo</button>
      <a class="botao botao-secundario" id="alertas-mailto" href="mailto:">Enviar resumo por e-mail</a>
    </div>
    <p class="dica" id="alertas-copiar-status" role="status"></p>
    <div id="alertas-resumo"><p class="carregando">Carregando…</p></div>`;

  const resumoEl = container.querySelector('#alertas-resumo');
  const prefsRef = doc(
    db, 'empresas', ctx.empresaId, 'configuracoes', `alertas-${ctx.perfil.uid}`
  );

  getDoc(prefsRef)
    .then((snap) => {
      if (!snap.exists()) return;
      const prefs = snap.data();
      container.querySelector('#alertas-resumo-diario').checked = prefs.resumoDiario !== false;
      container.querySelector('#alertas-horario').value = prefs.horario || '08:00';
      container.querySelector('#alertas-antecedencia').value = prefs.antecedenciaDias ?? 3;
      container.querySelector('#alertas-pautas').checked = prefs.avisarPautas !== false;
      container.querySelector('#alertas-mesmo-vazio').checked = prefs.enviarMesmoVazio === true;
    })
    .catch((erro) => console.error(erro));

  container.querySelector('#form-alertas').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!ctx.podeEscrever) return;
    const prefs = {
      resumoDiario: container.querySelector('#alertas-resumo-diario').checked,
      horario: container.querySelector('#alertas-horario').value,
      antecedenciaDias: Math.min(
        30,
        Math.max(0, parseInt(container.querySelector('#alertas-antecedencia').value, 10) || 0)
      ),
      avisarPautas: container.querySelector('#alertas-pautas').checked,
      enviarMesmoVazio: container.querySelector('#alertas-mesmo-vazio').checked,
      atualizadoEm: serverTimestamp(),
    };
    try {
      await setDoc(prefsRef, prefs, { merge: true });
      registrarHistorico(ctx, {
        acao: 'atualizou',
        entidade: 'alertas',
        descricao: `resumo diário ${prefs.resumoDiario ? `ligado às ${prefs.horario}` : 'desligado'} · antecedência ${prefs.antecedenciaDias} dias`,
      });
      toast('Preferências de alerta salvas.');
    } catch (erro) {
      console.error(erro);
      toast('Não foi possível salvar. Tente de novo.', 'erro');
    }
  });

  // Teste real: chama a Edge Function com o token do usuário. Se o
  // servidor ainda não tiver as credenciais, ele responde 503 e a
  // mensagem abaixo mostra isso sem rodeio.
  container.querySelector('#alertas-teste').addEventListener('click', async (evento) => {
    const botao = evento.currentTarget;
    const statusEl = container.querySelector('#alertas-teste-status');
    botao.disabled = true;
    statusEl.textContent = 'Enviando…';
    try {
      const usuario = auth?.currentUser;
      if (!usuario) throw new Error('Sessão expirada. Entre de novo e tente outra vez.');
      const token = await usuario.getIdToken();
      const resp = await fetch(`${supabaseConfig.url}/functions/v1/resumo-diario`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: supabaseConfig.anonKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ acao: 'teste', empresaId: ctx.empresaId }),
      });
      const dados = await resp.json().catch(() => ({}));
      if (resp.ok && dados.ok) {
        statusEl.textContent = `Resumo de teste enviado para ${dados.enviadoPara}. Confira a caixa de entrada (e o spam, na primeira vez).`;
        toast('Resumo de teste enviado.');
      } else if (dados.erro === 'nao_configurado') {
        statusEl.textContent = 'O envio por e-mail ainda não foi ativado no servidor. Suas preferências já estão salvas e valem assim que a ativação for concluída.';
      } else {
        statusEl.textContent = `Não foi possível enviar agora (${dados.mensagem || dados.erro || resp.status}). Tente de novo em instantes.`;
      }
    } catch (erro) {
      console.error(erro);
      statusEl.textContent = 'Não foi possível falar com o servidor de e-mail agora. Tente de novo em instantes.';
    } finally {
      botao.disabled = false;
    }
  });

  // Junta prazos abertos, documentos (validade) e pautas nas faixas
  // escalonadas. Cada item: { faixa, tipo, titulo, quando, detalhe,
  // responsavelUid, ordem } — ordem é a chave de ordenação temporal.
  function coletarAlertas() {
    const agora = new Date();
    const itens = [];
    const abertos = prazos.filter((p) => p.status !== 'concluido');
    for (const prazo of abertos) {
      const faixa = faixaData(prazo.dataFatal);
      if (!faixa) continue;
      itens.push({
        faixa,
        tipo: 'Prazo',
        titulo: prazo.tipo || 'Prazo',
        quando: `Fatal ${fmtData(prazo.dataFatal)} (${rotuloDiasRestantes(prazo.dataFatal)})`,
        detalhe: `Status: ${prazo.status || 'pendente'}`,
        responsavelUid: prazo.responsavelUid || '',
        ordem: String(prazo.dataFatal || ''),
      });
    }
    for (const documento of documentos) {
      const faixa = faixaData(documento.validade);
      if (!faixa) continue;
      itens.push({
        faixa,
        tipo: 'Documento',
        titulo: documento.nome || 'Documento',
        quando: `Validade ${fmtData(documento.validade)} (${rotuloDiasRestantes(documento.validade)})`,
        detalhe: '',
        responsavelUid: documento.responsavelUid || '',
        ordem: String(documento.validade || ''),
      });
    }
    for (const pauta of pautas) {
      const faixa = faixaDataHora(pauta.dataHora, agora);
      if (!faixa) continue;
      itens.push({
        faixa,
        tipo: 'Pauta',
        titulo: TIPOS_PAUTA[pauta.tipo] || pauta.tipo || 'Compromisso',
        quando: fmtDataHora(pauta.dataHora),
        detalhe: pauta.localOuLink || '',
        responsavelUid: pauta.responsavelUid || '',
        ordem: String(pauta.dataHora || ''),
      });
    }
    const ordemFaixa = Object.fromEntries(FAIXAS_ALERTA.map((f, i) => [f.chave, i]));
    itens.sort((a, b) =>
      ordemFaixa[a.faixa] - ordemFaixa[b.faixa] || a.ordem.localeCompare(b.ordem));
    return {
      itens,
      semResponsavel: abertos.filter((p) => !p.responsavelUid).length,
      semConferencia: abertos.filter((p) => (p.status || 'pendente') === 'pendente').length,
      publicacoesPendentes: publicacoes.filter(
        (p) => (p.triagem || 'pendente') === 'pendente'
      ).length,
    };
  }

  function gerarTextoResumo(dados = coletarAlertas()) {
    const empresa = ctx.empresa?.nome || 'Dux Jurídico';
    const linhas = [
      `Resumo do dia — ${empresa} — ${new Date().toLocaleDateString('pt-BR')}`,
      '',
    ];
    for (const faixa of FAIXAS_ALERTA) {
      const daFaixa = dados.itens.filter((i) => i.faixa === faixa.chave);
      linhas.push(`${faixa.rotulo} (${daFaixa.length})`);
      if (!daFaixa.length) linhas.push('- Nada aqui.');
      for (const item of daFaixa) {
        linhas.push(
          `- [${item.tipo}] ${item.titulo} — ${item.quando}` +
          `${item.detalhe ? ` — ${item.detalhe}` : ''}` +
          ` — Responsável: ${nomeMembro(ctx.membros, item.responsavelUid)}`
        );
      }
      linhas.push('');
    }
    linhas.push(
      `Risco operacional: ${dados.semResponsavel} prazo(s) sem responsável · ` +
      `${dados.semConferencia} aguardando conferência.`
    );
    linhas.push(`Publicações aguardando triagem: ${dados.publicacoesPendentes}.`);
    return linhas.join('\n');
  }

  let resumoTextoAtual = '';

  function renderizarResumo() {
    const dados = coletarAlertas();
    resumoTextoAtual = gerarTextoResumo(dados);

    // mailto com o resumo no corpo. Corpo longo é cortado (limite
    // prático dos clientes de e-mail); o texto completo vai pelo
    // botão Copiar resumo.
    const mailtoEl = container.querySelector('#alertas-mailto');
    if (mailtoEl) {
      const assunto = `Resumo do dia — ${ctx.empresa?.nome || 'Dux Jurídico'} — ${new Date().toLocaleDateString('pt-BR')}`;
      const corpo = resumoTextoAtual.length > 1800
        ? `${resumoTextoAtual.slice(0, 1800)}\n… (resumo cortado: use "Copiar resumo" no Dux para o texto completo)`
        : resumoTextoAtual;
      const destino = ctx.perfil.email ? encodeURIComponent(ctx.perfil.email) : '';
      mailtoEl.href =
        `mailto:${destino}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`;
    }

    const classeFaixa = {
      vencido: 'urgencia-vencido',
      hoje: 'urgencia-proximo',
      '24h': 'urgencia-proximo',
      '7dias': 'urgencia-ok',
    };
    const vazios = {
      vencido: 'Nada vencido. Bom sinal.',
      hoje: 'Nada para hoje.',
      '24h': 'Nada nas próximas 24 horas.',
      '7dias': 'Nada nos próximos 7 dias.',
    };

    resumoEl.innerHTML = `
      ${FAIXAS_ALERTA.map((faixa) => {
        const daFaixa = dados.itens.filter((i) => i.faixa === faixa.chave);
        return `
      <h3 class="resumo-titulo">${esc(faixa.rotulo)} ${badge(String(daFaixa.length), daFaixa.length ? 'badge-destaque' : 'badge-neutra')}</h3>
      ${daFaixa.length
        ? `<ul class="lista">${daFaixa.map((item) => `
          <li class="item ${classeFaixa[faixa.chave]}">
            <div class="item-corpo">
              <p class="item-titulo">${esc(item.titulo)} ${badge(item.tipo, 'badge-neutra')}</p>
              <p class="item-meta">
                <span><strong>${esc(item.quando)}</strong></span>
                ${item.detalhe ? `<span>${esc(item.detalhe)}</span>` : ''}
                <span>Responsável: ${esc(nomeMembro(ctx.membros, item.responsavelUid))}</span>
              </p>
            </div>
          </li>`).join('')}</ul>`
        : `<p class="apoio">${esc(vazios[faixa.chave])}</p>`}`;
      }).join('')}
      <h3 class="resumo-titulo">Risco operacional</h3>
      <p class="apoio">Sem responsável: <strong>${dados.semResponsavel}</strong> ·
        Sem conferência: <strong>${dados.semConferencia}</strong>${
        dados.semResponsavel || dados.semConferencia
          ? ' — resolva no módulo Prazos antes que vire urgência.'
          : ' — tudo com dono e conferido.'}</p>
      <h3 class="resumo-titulo">Publicações aguardando triagem ${badge(String(dados.publicacoesPendentes), dados.publicacoesPendentes ? 'badge-destaque' : 'badge-neutra')}</h3>
      <p class="apoio">${dados.publicacoesPendentes
        ? 'Trie no módulo Publicações: cada uma vira prazo, pauta ou ciência.'
        : 'Nenhuma publicação sem triagem.'}</p>`;
  }

  container.querySelector('#alertas-copiar')?.addEventListener('click', async () => {
    const statusEl = container.querySelector('#alertas-copiar-status');
    const texto = resumoTextoAtual || gerarTextoResumo();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto);
      } else {
        // Fallback para navegador sem Clipboard API (contexto inseguro).
        const area = document.createElement('textarea');
        area.value = texto;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        const copiou = document.execCommand('copy');
        area.remove();
        if (!copiou) throw new Error('copy recusado');
      }
      if (statusEl) statusEl.textContent = 'Resumo copiado. Cole onde quiser (WhatsApp, e-mail, ata).';
      toast('Resumo copiado.');
    } catch (erro) {
      console.error(erro);
      if (statusEl) {
        statusEl.textContent = 'Não foi possível copiar automaticamente. Use "Enviar resumo por e-mail" ou copie da prévia.';
      }
      toast('Não foi possível copiar o resumo.', 'erro');
    }
  });

  const cancelarPrazos = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'prazos'),
    (snap) => {
      prazos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizarResumo();
    },
    (erro) => console.error(erro)
  );
  const cancelarPautas = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'pautas'),
    (snap) => {
      pautas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizarResumo();
    },
    (erro) => console.error(erro)
  );
  const cancelarDocumentos = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'documentos'),
    (snap) => {
      documentos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizarResumo();
    },
    (erro) => console.error(erro)
  );
  const cancelarPublicacoes = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'publicacoes'),
    (snap) => {
      publicacoes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizarResumo();
    },
    (erro) => console.error(erro)
  );

  return () => {
    cancelarPrazos();
    cancelarPautas();
    cancelarDocumentos();
    cancelarPublicacoes();
  };
}
