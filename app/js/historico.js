// Módulos Histórico e Alertas — Prazo sob Controle
// Histórico: empresas/{empresaId}/historico (últimos registros).
// Alertas: preferências em empresas/{empresaId}/configuracoes/alertas-{uid}
// e "Resumo do dia" gerado dos dados atuais. Envio de e-mail NÃO é feito
// aqui: depende de backend (Cloud Functions/Make), próxima etapa.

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
import { db } from './firebase-config.js';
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

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Alertas',
      apoio: 'Suas preferências de alerta e o resumo do dia gerado dos dados atuais.',
      podeEscrever: false,
    })}
    <div class="aviso aviso-ia">
      <strong>O envio por e-mail entra na próxima etapa</strong> (backend de
      automações). Suas preferências já ficam salvas e valem assim que o
      envio for ativado. Por enquanto, o resumo do dia fica aqui na tela.
    </div>
    <form id="form-alertas" class="bloco-form">
      <label class="checklist-item">
        <input type="checkbox" id="alertas-resumo-diario">
        <span>Receber o resumo diário de urgências</span>
      </label>
      <label for="alertas-antecedencia">Avisar prazos com quantos dias de antecedência?</label>
      <input type="number" id="alertas-antecedencia" min="0" max="30" step="1" value="3">
      <label class="checklist-item">
        <input type="checkbox" id="alertas-pautas">
        <span>Avisar pautas do dia seguinte</span>
      </label>
      <button type="submit" class="botao botao-primario" ${ctx.podeEscrever ? '' : 'disabled'}>
        Salvar preferências
      </button>
      ${ctx.podeEscrever ? '' : '<p class="dica">Seu papel é de leitura: preferências ficam como estão.</p>'}
    </form>
    <h2 class="subtitulo">Resumo do dia</h2>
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
      container.querySelector('#alertas-antecedencia').value = prefs.antecedenciaDias ?? 3;
      container.querySelector('#alertas-pautas').checked = prefs.avisarPautas !== false;
    })
    .catch((erro) => console.error(erro));

  container.querySelector('#form-alertas').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!ctx.podeEscrever) return;
    const prefs = {
      resumoDiario: container.querySelector('#alertas-resumo-diario').checked,
      antecedenciaDias: Math.min(
        30,
        Math.max(0, parseInt(container.querySelector('#alertas-antecedencia').value, 10) || 0)
      ),
      avisarPautas: container.querySelector('#alertas-pautas').checked,
      atualizadoEm: serverTimestamp(),
    };
    try {
      await setDoc(prefsRef, prefs, { merge: true });
      registrarHistorico(ctx, {
        acao: 'atualizou',
        entidade: 'alertas',
        descricao: `resumo diário ${prefs.resumoDiario ? 'ligado' : 'desligado'} · antecedência ${prefs.antecedenciaDias} dias`,
      });
      toast('Preferências de alerta salvas.');
    } catch (erro) {
      console.error(erro);
      toast('Não foi possível salvar. Tente de novo.', 'erro');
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
      <h3 class="resumo-titulo">Aguardando conferência ${badge(String(semConferencia.length), semConferencia.length ? 'badge-destaque' : 'badge-neutra')}</h3>
      <p class="apoio">${semConferencia.length
        ? 'Prazos pendentes ainda sem conferência registrada. Confira no módulo Prazos.'
        : 'Todos os prazos abertos já foram conferidos.'}</p>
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

  return () => {
    cancelarPrazos();
    cancelarPautas();
  };
}
