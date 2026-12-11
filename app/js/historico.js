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

export function montarAlertas(container, ctx) {
  let prazos = [];
  let pautas = [];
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

  function renderizarResumo() {
    const abertos = prazos.filter((p) => p.status !== 'concluido');
    const vencidos = abertos.filter((p) => diasAte(p.dataFatal) < 0);
    const hoje = abertos.filter((p) => diasAte(p.dataFatal) === 0);
    const proximos = abertos.filter((p) => {
      const dias = diasAte(p.dataFatal);
      return dias > 0 && dias <= 7;
    });
    const semConferencia = abertos.filter((p) => (p.status || 'pendente') === 'pendente');
    const semResponsavel = abertos.filter((p) => !p.responsavelUid);
    const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const pautasHoje = pautas
      .filter((p) => String(p.dataHora || '').startsWith(hojeISO))
      .sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)));
    const publicacoesPendentes = publicacoes.filter(
      (p) => (p.triagem || 'pendente') === 'pendente'
    );
    const agora = new Date().toISOString().slice(0, 16);
    const pautasProximas = pautas
      .filter((p) => String(p.dataHora || '') >= agora)
      .sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)))
      .slice(0, 5);

    const linhaPrazo = (prazo) => `
      <li class="item ${diasAte(prazo.dataFatal) < 0 ? 'urgencia-vencido' : diasAte(prazo.dataFatal) <= 1 ? 'urgencia-proximo' : ''}">
        <div class="item-corpo">
          <p class="item-titulo">${esc(prazo.tipo || 'Prazo')}</p>
          <p class="item-meta">
            <span>Fatal: <strong>${fmtData(prazo.dataFatal)}</strong> (${esc(rotuloDiasRestantes(prazo.dataFatal))})</span>
            <span>Status: ${esc(prazo.status || 'pendente')}</span>
          </p>
        </div>
      </li>`;

    const secao = (titulo, itens, vazio) => `
      <h3 class="resumo-titulo">${esc(titulo)} ${badge(String(itens.length), itens.length ? 'badge-destaque' : 'badge-neutra')}</h3>
      ${itens.length ? `<ul class="lista">${itens.map(linhaPrazo).join('')}</ul>` : `<p class="apoio">${esc(vazio)}</p>`}`;

    resumoEl.innerHTML = `
      ${secao('Prazos vencidos', vencidos, 'Nenhum prazo vencido. Bom sinal.')}
      ${secao('Vencem hoje', hoje, 'Nada vence hoje.')}
      ${secao('Próximos 7 dias', proximos, 'Nada vencendo na próxima semana.')}
      <h3 class="resumo-titulo">Risco operacional</h3>
      <p class="apoio">Sem responsável: <strong>${semResponsavel.length}</strong> ·
        Sem conferência: <strong>${semConferencia.length}</strong>${
        semResponsavel.length || semConferencia.length
          ? ' — resolva no módulo Prazos antes que vire urgência.'
          : ' — tudo com dono e conferido.'}</p>
      <h3 class="resumo-titulo">Pautas de hoje ${badge(String(pautasHoje.length), pautasHoje.length ? 'badge-destaque' : 'badge-neutra')}</h3>
      ${pautasHoje.length
        ? `<ul class="lista">${pautasHoje
            .map(
              (pauta) => `
          <li class="item"><div class="item-corpo">
            <p class="item-titulo">${esc(TIPOS_PAUTA[pauta.tipo] || 'Compromisso')}</p>
            <p class="item-meta"><span><strong>${fmtDataHora(pauta.dataHora)}</strong></span>
            ${pauta.localOuLink ? `<span>${esc(pauta.localOuLink)}</span>` : ''}</p>
          </div></li>`
            )
            .join('')}</ul>`
        : '<p class="apoio">Nenhuma pauta hoje.</p>'}
      <h3 class="resumo-titulo">Publicações aguardando triagem ${badge(String(publicacoesPendentes.length), publicacoesPendentes.length ? 'badge-destaque' : 'badge-neutra')}</h3>
      <p class="apoio">${publicacoesPendentes.length
        ? 'Trie no módulo Publicações: cada uma vira prazo, pauta ou ciência.'
        : 'Nenhuma publicação sem triagem.'}</p>
      <h3 class="resumo-titulo">Próximas pautas</h3>
      ${pautasProximas.length
        ? `<ul class="lista">${pautasProximas
            .map(
              (pauta) => `
          <li class="item"><div class="item-corpo">
            <p class="item-titulo">${esc(TIPOS_PAUTA[pauta.tipo] || 'Compromisso')}</p>
            <p class="item-meta"><span><strong>${fmtDataHora(pauta.dataHora)}</strong></span>
            ${pauta.localOuLink ? `<span>${esc(pauta.localOuLink)}</span>` : ''}</p>
          </div></li>`
            )
            .join('')}</ul>`
        : '<p class="apoio">Nenhuma pauta futura marcada.</p>'}`;
  }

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
    cancelarPublicacoes();
  };
}
