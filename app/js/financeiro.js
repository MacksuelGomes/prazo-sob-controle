// Módulo Financeiro — contas a receber e a pagar ligadas aos cadastros.
// Coleção: empresas/{empresaId}/financeiro
// { descricao, cadastroId, tipo: receita|despesa, valor, vencimento,
//   status: pendente|pago, pagoEm, responsavelUid }
// Módulo do plano Completo, liberado no beta.

import {
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { rotuloCadastro } from './empresa.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  fmtMoeda,
  hojeISO,
  diasAte,
  rotuloDiasRestantes,
  abrirFormulario,
  confirmar,
  toast,
  estadoVazio,
  badge,
  opcoesResponsavel,
  nomeMembro,
  cabecalhoModulo,
  registrarHistorico,
} from './ui.js';

const TIPOS = { receita: 'A receber', despesa: 'A pagar' };

function classeUrgencia(lancamento) {
  if (lancamento.status === 'pago') return 'urgencia-ok';
  const dias = diasAte(lancamento.vencimento);
  if (dias === null) return '';
  if (dias < 0) return 'urgencia-vencido';
  if (dias <= 3) return 'urgencia-proximo';
  return 'urgencia-ok';
}

export function montarFinanceiro(container, ctx) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  let lancamentos = [];
  let cadastros = [];
  let filtroTipo = 'todos';
  let filtroStatus = 'pendentes';
  let busca = '';

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Financeiro',
      apoio: 'Honorários, mensalidades e contas da operação, ligados aos cadastros. Liberado no beta para todos os planos.',
      rotuloNovo: 'Novo lançamento',
      podeEscrever: ctx.podeEscrever,
    })}
    <p>${badge('Plano Completo', 'badge-destaque')} ${badge('liberado no beta', 'badge-neutra')}</p>
    <dl class="contadores" id="financeiro-totais"></dl>
    <div class="toolbar">
      <input type="search" id="financeiro-busca" placeholder="Buscar por descrição…" aria-label="Buscar">
      <label class="toolbar-rotulo" for="financeiro-tipo">Tipo</label>
      <select id="financeiro-tipo">
        <option value="todos">Todos</option>
        <option value="receita">A receber</option>
        <option value="despesa">A pagar</option>
      </select>
      <label class="toolbar-rotulo" for="financeiro-status">Situação</label>
      <select id="financeiro-status">
        <option value="pendentes">Pendentes</option>
        <option value="vencidos">Vencidos</option>
        <option value="pagos">Pagos</option>
        <option value="todos">Todos</option>
      </select>
    </div>
    <div id="financeiro-lista"><p class="carregando">Carregando…</p></div>`;

  const listaEl = container.querySelector('#financeiro-lista');
  const totaisEl = container.querySelector('#financeiro-totais');

  function tituloCadastro(cadastroId) {
    if (!cadastroId) return '';
    return cadastros.find((c) => c.id === cadastroId)?.titulo || '(cadastro excluído)';
  }

  function somar(lista) {
    return lista.reduce((total, item) => total + (Number(item.valor) || 0), 0);
  }

  function renderizarTotais() {
    const hoje = hojeISO();
    const mesAtual = hoje.slice(0, 7);
    const pendentes = lancamentos.filter((l) => l.status !== 'pago');
    const aReceber = somar(pendentes.filter((l) => l.tipo === 'receita'));
    const aPagar = somar(pendentes.filter((l) => l.tipo === 'despesa'));
    const vencidos = somar(pendentes.filter((l) => l.vencimento && l.vencimento < hoje));
    const recebidoMes = somar(
      lancamentos.filter(
        (l) => l.tipo === 'receita' && l.status === 'pago' &&
          String(l.pagoEm || '').slice(0, 7) === mesAtual
      )
    );
    const pagoMes = somar(
      lancamentos.filter(
        (l) => l.tipo === 'despesa' && l.status === 'pago' &&
          String(l.pagoEm || '').slice(0, 7) === mesAtual
      )
    );
    totaisEl.innerHTML = `
      <div class="contador"><dt>A receber</dt><dd>${esc(fmtMoeda(aReceber))}</dd></div>
      <div class="contador"><dt>A pagar</dt><dd>${esc(fmtMoeda(aPagar))}</dd></div>
      <div class="contador ${vencidos > 0 ? 'contador-alerta' : ''}"><dt>Vencidos</dt><dd>${esc(fmtMoeda(vencidos))}</dd></div>
      <div class="contador"><dt>Recebido no mês</dt><dd>${esc(fmtMoeda(recebidoMes))}</dd></div>
      <div class="contador"><dt>Pago no mês</dt><dd>${esc(fmtMoeda(pagoMes))}</dd></div>`;
  }

  function renderizar() {
    renderizarTotais();
    const hoje = hojeISO();
    const termo = busca.trim().toLowerCase();
    const visiveis = lancamentos
      .filter((l) => filtroTipo === 'todos' || l.tipo === filtroTipo)
      .filter((l) => {
        if (filtroStatus === 'pendentes') return l.status !== 'pago';
        if (filtroStatus === 'pagos') return l.status === 'pago';
        if (filtroStatus === 'vencidos') return l.status !== 'pago' && l.vencimento && l.vencimento < hoje;
        return true;
      })
      .filter((l) => !termo ||
        `${l.descricao || ''} ${tituloCadastro(l.cadastroId)}`.toLowerCase().includes(termo))
      .sort((a, b) => String(a.vencimento || '').localeCompare(String(b.vencimento || '')));

    if (lancamentos.length === 0) {
      listaEl.innerHTML = estadoVazio(
        'Nenhum lançamento ainda.',
        ctx.podeEscrever
          ? 'Lance o primeiro honorário, mensalidade ou conta para acompanhar vencimento e baixa.'
          : 'Quando a equipe lançar valores, eles aparecem aqui.'
      );
      return;
    }
    if (visiveis.length === 0) {
      listaEl.innerHTML = estadoVazio('Nada neste filtro.', 'Troque tipo ou situação para ver os outros lançamentos.');
      return;
    }

    listaEl.innerHTML = `<ul class="lista">${visiveis
      .map((lancamento) => {
        const pago = lancamento.status === 'pago';
        const dias = diasAte(lancamento.vencimento);
        const selo = pago
          ? badge('pago', 'badge-status-concluido')
          : dias !== null && dias < 0
            ? badge('vencido', 'badge-status-pendente')
            : badge('pendente', 'badge-status-conferido');
        return `
        <li class="item ${classeUrgencia(lancamento)}" data-id="${esc(lancamento.id)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(lancamento.descricao || 'Lançamento')}
              ${badge(TIPOS[lancamento.tipo] || lancamento.tipo, 'badge-neutra')} ${selo}
            </p>
            <p class="item-meta">
              <span><strong>${esc(fmtMoeda(lancamento.valor))}</strong></span>
              <span>Vencimento: <strong>${fmtData(lancamento.vencimento)}</strong>${!pago && lancamento.vencimento ? ` (${esc(rotuloDiasRestantes(lancamento.vencimento))})` : ''}</span>
              ${pago && lancamento.pagoEm ? `<span>Baixa em ${fmtData(lancamento.pagoEm)}</span>` : ''}
            </p>
            <p class="item-meta">
              ${lancamento.cadastroId ? `<span>${esc(rotulos.singular)}: ${esc(tituloCadastro(lancamento.cadastroId))}</span>` : ''}
              <span>Responsável: ${esc(nomeMembro(ctx.membros, lancamento.responsavelUid))}</span>
            </p>
          </div>
          ${ctx.podeEscrever ? `
          <div class="item-acoes">
            ${pago
              ? '<button type="button" class="botao-mini" data-acao="reabrir">Reabrir</button>'
              : '<button type="button" class="botao-mini botao-mini-destaque" data-acao="baixar">Dar baixa</button>'}
            <button type="button" class="botao-mini" data-acao="editar">Editar</button>
            <button type="button" class="botao-mini botao-mini-perigo" data-acao="excluir">Excluir</button>
          </div>` : ''}
        </li>`;
      })
      .join('')}</ul>`;
  }

  function abrirForm(lancamento = null) {
    abrirFormulario({
      titulo: lancamento ? 'Editar lançamento' : 'Novo lançamento',
      textoSalvar: lancamento ? 'Salvar alterações' : 'Lançar',
      campos: [
        { nome: 'descricao', rotulo: 'Descrição', valor: lancamento?.descricao,
          obrigatorio: true, placeholder: 'Ex.: honorários — parcela 2/6, aluguel do escritório' },
        { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', valor: lancamento?.tipo || 'receita',
          opcoes: Object.entries(TIPOS).map(([valor, rotulo]) => ({ valor, rotulo })) },
        { nome: 'valor', rotulo: 'Valor (R$)', tipo: 'number', valor: lancamento?.valor ?? '',
          obrigatorio: true, min: 0, passo: '0.01', placeholder: '0,00' },
        { nome: 'vencimento', rotulo: 'Vencimento', tipo: 'date',
          valor: lancamento?.vencimento || hojeISO(), obrigatorio: true },
        { nome: 'cadastroId', rotulo: `Ligado a qual ${rotulos.singular}? (opcional)`,
          tipo: 'select', valor: lancamento?.cadastroId || '',
          opcoes: [
            { valor: '', rotulo: `Sem ${rotulos.singular} ligado` },
            ...cadastros.map((c) => ({ valor: c.id, rotulo: c.titulo || c.identificador || c.id })),
          ] },
        { nome: 'responsavelUid', rotulo: 'Responsável', tipo: 'select',
          valor: lancamento?.responsavelUid || ctx.perfil.uid,
          opcoes: opcoesResponsavel(ctx.membros) },
        { nome: 'status', rotulo: 'Situação', tipo: 'select',
          valor: lancamento?.status || 'pendente',
          opcoes: [
            { valor: 'pendente', rotulo: 'Pendente' },
            { valor: 'pago', rotulo: 'Pago / recebido' },
          ] },
      ],
      aoSalvar: async (valores) => {
        const valor = Number(String(valores.valor).replace(',', '.'));
        if (!Number.isFinite(valor) || valor < 0) throw new Error('Informe um valor válido.');
        const dados = {
          ...valores,
          valor,
          pagoEm: valores.status === 'pago'
            ? (lancamento?.pagoEm || hojeISO())
            : '',
          atualizadoEm: serverTimestamp(),
        };
        if (lancamento) {
          await updateDoc(doc(db, 'empresas', ctx.empresaId, 'financeiro', lancamento.id), dados);
          registrarHistorico(ctx, { acao: 'atualizou', entidade: 'financeiro', entidadeId: lancamento.id, descricao: `${dados.descricao} · ${fmtMoeda(valor)}`, cadastroId: dados.cadastroId || '' });
          toast('Lançamento atualizado.');
        } else {
          const ref = await addDoc(colecaoEmpresa(ctx.empresaId, 'financeiro'), {
            ...dados,
            criadoEm: serverTimestamp(),
            criadoPor: ctx.perfil.uid,
          });
          registrarHistorico(ctx, { acao: 'criou', entidade: 'financeiro', entidadeId: ref.id, descricao: `${dados.descricao} · ${fmtMoeda(valor)}`, cadastroId: dados.cadastroId || '' });
          toast('Lançamento registrado.');
        }
      },
    });
  }

  container.querySelector('#financeiro-busca').addEventListener('input', (evento) => {
    busca = evento.target.value;
    renderizar();
  });
  container.querySelector('#financeiro-tipo').addEventListener('change', (evento) => {
    filtroTipo = evento.target.value;
    renderizar();
  });
  container.querySelector('#financeiro-status').addEventListener('change', (evento) => {
    filtroStatus = evento.target.value;
    renderizar();
  });

  container.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    if (acao === 'novo') {
      abrirForm();
      return;
    }
    const id = botao.closest('.item')?.dataset.id;
    const lancamento = lancamentos.find((l) => l.id === id);
    if (!lancamento) return;
    const ref = doc(db, 'empresas', ctx.empresaId, 'financeiro', lancamento.id);
    if (acao === 'editar') abrirForm(lancamento);
    if (acao === 'baixar') {
      await updateDoc(ref, { status: 'pago', pagoEm: hojeISO(), atualizadoEm: serverTimestamp() });
      registrarHistorico(ctx, { acao: 'deu baixa', entidade: 'financeiro', entidadeId: lancamento.id, descricao: `${lancamento.descricao} · ${fmtMoeda(lancamento.valor)}`, cadastroId: lancamento.cadastroId || '' });
      toast('Baixa registrada.');
    }
    if (acao === 'reabrir') {
      await updateDoc(ref, { status: 'pendente', pagoEm: '', atualizadoEm: serverTimestamp() });
      registrarHistorico(ctx, { acao: 'reabriu', entidade: 'financeiro', entidadeId: lancamento.id, descricao: lancamento.descricao || '', cadastroId: lancamento.cadastroId || '' });
      toast('Lançamento reaberto.');
    }
    if (acao === 'excluir') {
      const ok = await confirmar({
        titulo: 'Excluir lançamento?',
        texto: `"${lancamento.descricao || 'Este lançamento'}" (${fmtMoeda(lancamento.valor)}) será excluído.`,
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      await deleteDoc(ref);
      registrarHistorico(ctx, { acao: 'excluiu', entidade: 'financeiro', entidadeId: lancamento.id, descricao: lancamento.descricao || '', cadastroId: lancamento.cadastroId || '' });
      toast('Lançamento excluído.');
    }
  });

  const cancelarFinanceiro = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'financeiro'),
    (snap) => {
      lancamentos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizar();
    },
    (erro) => {
      console.error(erro);
      listaEl.innerHTML = estadoVazio('Não foi possível carregar.', 'Recarregue a página e tente de novo.');
    }
  );
  const cancelarCadastros = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'cadastros'),
    (snap) => {
      cadastros = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizar();
    },
    (erro) => console.error(erro)
  );

  return () => {
    cancelarFinanceiro();
    cancelarCadastros();
  };
}
