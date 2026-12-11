// Módulo Relatórios — números da operação, sem achismo.
// Lê cadastros e prazos da empresa; exporta CSV para reunião/prestação
// de contas. Módulo do plano Completo, liberado no beta.

import { onSnapshot } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { rotuloCadastro } from './empresa.js';
import { STATUS_PRAZO } from './prazos.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  hojeISO,
  somarDias,
  diasAte,
  rotuloDiasRestantes,
  estadoVazio,
  badge,
  nomeMembro,
  cabecalhoModulo,
  baixarCSV,
  toast,
} from './ui.js';

function instante(valor) {
  if (!valor) return null;
  const data = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

function diasSemMovimento(cadastro) {
  const base = instante(cadastro.atualizadoEm) || instante(cadastro.criadoEm);
  if (!base) return null;
  return Math.floor((Date.now() - base.getTime()) / 86400000);
}

export function montarRelatorios(container, ctx) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  let cadastros = [];
  let prazos = [];
  let carregou = { cadastros: false, prazos: false };

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Relatórios',
      apoio: 'Prazos por status e responsável, cadastros por fase, próximos 30 dias e o que está parado. Liberado no beta para todos os planos.',
      podeEscrever: false,
    })}
    <p>${badge('Plano Completo', 'badge-destaque')} ${badge('liberado no beta', 'badge-neutra')}</p>
    <div class="painel-atalhos">
      <button type="button" class="botao botao-secundario" data-acao="csv-prazos">Exportar prazos (CSV)</button>
      <button type="button" class="botao botao-secundario" data-acao="csv-cadastros">Exportar ${esc(rotulos.plural.toLowerCase())} (CSV)</button>
    </div>
    <div id="relatorios-conteudo"><p class="carregando">Carregando…</p></div>`;

  const conteudoEl = container.querySelector('#relatorios-conteudo');

  function tituloCadastro(cadastroId) {
    if (!cadastroId) return '';
    return cadastros.find((c) => c.id === cadastroId)?.titulo || '(cadastro excluído)';
  }

  function tabelaContagem(linhas, rotuloColuna) {
    if (linhas.length === 0) return estadoVazio('Sem dados ainda.', 'Cadastre para ver os números aqui.');
    return `
      <div class="tabela-rolavel">
        <table class="tabela-simples">
          <thead><tr><th>${esc(rotuloColuna)}</th><th class="num">Quantidade</th></tr></thead>
          <tbody>
            ${linhas.map(([rotulo, qtd]) => `
              <tr><td>${esc(rotulo)}</td><td class="num">${qtd}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  function renderizar() {
    if (!carregou.cadastros || !carregou.prazos) return;
    const hoje = hojeISO();
    const limite30 = somarDias(hoje, 30);

    // Prazos por status
    const porStatus = Object.entries(STATUS_PRAZO).map(([status, rotulo]) => [
      rotulo,
      prazos.filter((p) => (p.status || 'pendente') === status).length,
    ]);
    const vencidosAbertos = prazos.filter(
      (p) => p.status !== 'concluido' && p.dataFatal && p.dataFatal < hoje
    ).length;

    // Prazos abertos por responsável
    const abertos = prazos.filter((p) => p.status !== 'concluido');
    const porResponsavel = new Map();
    abertos.forEach((p) => {
      const nome = nomeMembro(ctx.membros, p.responsavelUid);
      const atual = porResponsavel.get(nome) || { total: 0, vencidos: 0, pendentes: 0 };
      atual.total += 1;
      if (p.dataFatal && p.dataFatal < hoje) atual.vencidos += 1;
      if ((p.status || 'pendente') === 'pendente') atual.pendentes += 1;
      porResponsavel.set(nome, atual);
    });
    const linhasResponsavel = [...porResponsavel.entries()]
      .sort((a, b) => b[1].total - a[1].total);

    // Cadastros por fase
    const porFase = new Map();
    cadastros.forEach((c) => {
      const fase = c.fase || 'Sem fase';
      porFase.set(fase, (porFase.get(fase) || 0) + 1);
    });
    const linhasFase = [...porFase.entries()].sort((a, b) => b[1] - a[1]);

    // Próximos 30 dias
    const proximos = abertos
      .filter((p) => p.dataFatal && p.dataFatal <= limite30)
      .sort((a, b) => String(a.dataFatal).localeCompare(String(b.dataFatal)));

    // Parados: sem próximo ato ou sem movimentação há 30+ dias
    // (arquivados ficam de fora).
    const parados = cadastros
      .filter((c) => String(c.fase || '').toLowerCase() !== 'arquivado')
      .map((c) => ({ cadastro: c, dias: diasSemMovimento(c) }))
      .filter(({ cadastro, dias }) =>
        !String(cadastro.proximoAto || '').trim() || (dias !== null && dias >= 30))
      .sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0));

    conteudoEl.innerHTML = `
      <dl class="contadores">
        <div class="contador"><dt>${esc(rotulos.plural)}</dt><dd>${cadastros.length}</dd></div>
        <div class="contador"><dt>Prazos abertos</dt><dd>${abertos.length}</dd></div>
        <div class="contador ${vencidosAbertos > 0 ? 'contador-alerta' : ''}"><dt>Vencidos abertos</dt><dd>${vencidosAbertos}</dd></div>
        <div class="contador"><dt>Próximos 30 dias</dt><dd>${proximos.length}</dd></div>
        <div class="contador ${parados.length > 0 ? 'contador-alerta' : ''}"><dt>Parados</dt><dd>${parados.length}</dd></div>
      </dl>

      <div class="relatorio-grade">
        <section>
          <h2 class="subtitulo">Prazos por status</h2>
          ${tabelaContagem(porStatus, 'Status')}
        </section>
        <section>
          <h2 class="subtitulo">${esc(rotulos.plural)} por fase</h2>
          ${tabelaContagem(linhasFase, 'Fase')}
        </section>
      </div>

      <h2 class="subtitulo">Prazos abertos por responsável</h2>
      ${linhasResponsavel.length === 0
        ? estadoVazio('Nenhum prazo aberto.', 'Quando houver prazos em aberto, a carga de cada pessoa aparece aqui.')
        : `<div class="tabela-rolavel"><table class="tabela-simples">
            <thead><tr><th>Responsável</th><th class="num">Abertos</th><th class="num">Aguardando conferência</th><th class="num">Vencidos</th></tr></thead>
            <tbody>${linhasResponsavel.map(([nome, dados]) => `
              <tr><td>${esc(nome)}</td><td class="num">${dados.total}</td>
              <td class="num">${dados.pendentes}</td><td class="num">${dados.vencidos}</td></tr>`).join('')}
            </tbody></table></div>`}

      <h2 class="subtitulo">Prazos dos próximos 30 dias</h2>
      ${proximos.length === 0
        ? estadoVazio('Nada vencendo nos próximos 30 dias.', 'Prazos abertos com data fatal nesse período aparecem aqui, do mais urgente ao mais distante.')
        : `<ul class="lista">${proximos.map((p) => {
            const dias = diasAte(p.dataFatal);
            const classe = dias !== null && dias < 0 ? 'urgencia-vencido' : dias !== null && dias <= 1 ? 'urgencia-proximo' : 'urgencia-ok';
            return `
            <li class="item ${classe}">
              <div class="item-corpo">
                <p class="item-titulo">${esc(p.tipo || 'Prazo')}
                  ${badge(STATUS_PRAZO[p.status || 'pendente'] || p.status, `badge-status-${p.status || 'pendente'}`)}</p>
                <p class="item-meta">
                  <span><strong>Fatal: ${fmtData(p.dataFatal)}</strong> (${esc(rotuloDiasRestantes(p.dataFatal))})</span>
                  ${p.cadastroId ? `<span>${esc(rotulos.singular)}: ${esc(tituloCadastro(p.cadastroId))}</span>` : ''}
                  <span>Responsável: ${esc(nomeMembro(ctx.membros, p.responsavelUid))}</span>
                </p>
              </div>
            </li>`;
          }).join('')}</ul>`}

      <h2 class="subtitulo">${esc(rotulos.plural)} parados</h2>
      <p class="apoio">Sem próximo ato definido ou sem movimentação há 30 dias ou mais (arquivados fora da conta).</p>
      ${parados.length === 0
        ? estadoVazio('Nada parado.', 'Todo cadastro tem próximo ato e movimentação recente.')
        : `<ul class="lista">${parados.map(({ cadastro, dias }) => `
            <li class="item urgencia-proximo">
              <div class="item-corpo">
                <p class="item-titulo">${esc(cadastro.titulo || 'Cadastro')}
                  ${cadastro.fase ? badge(cadastro.fase, 'badge-neutra') : ''}</p>
                <p class="item-meta">
                  ${cadastro.identificador ? `<span class="mono">${esc(cadastro.identificador)}</span>` : ''}
                  <span>${String(cadastro.proximoAto || '').trim() ? `Próximo ato: ${esc(cadastro.proximoAto)}` : '<strong>Sem próximo ato</strong>'}</span>
                  <span>${dias === null ? 'Sem registro de movimentação' : `Sem movimentação há ${dias} dias`}</span>
                  <span>Responsável: ${esc(nomeMembro(ctx.membros, cadastro.responsavelUid))}</span>
                </p>
              </div>
            </li>`).join('')}</ul>`}`;
  }

  container.addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    if (botao.dataset.acao === 'csv-prazos') {
      if (prazos.length === 0) { toast('Nenhum prazo para exportar.', 'erro'); return; }
      baixarCSV(
        `prazos-${hojeISO()}.csv`,
        ['Tipo', 'Cadastro', 'Data fatal', 'Data interna', 'Margem (dias)', 'Status', 'Responsável', 'Conferido por', 'Observação'],
        [...prazos]
          .sort((a, b) => String(a.dataFatal || '').localeCompare(String(b.dataFatal || '')))
          .map((p) => [
            p.tipo || '',
            tituloCadastro(p.cadastroId),
            fmtData(p.dataFatal),
            fmtData(p.dataInterna),
            p.margemInternaDias ?? '',
            STATUS_PRAZO[p.status || 'pendente'] || p.status || '',
            nomeMembro(ctx.membros, p.responsavelUid),
            p.conferidoPor ? nomeMembro(ctx.membros, p.conferidoPor) : '',
            p.observacao || '',
          ])
      );
      toast('Planilha de prazos baixada.');
    }
    if (botao.dataset.acao === 'csv-cadastros') {
      if (cadastros.length === 0) { toast('Nenhum cadastro para exportar.', 'erro'); return; }
      baixarCSV(
        `cadastros-${hojeISO()}.csv`,
        ['Título', 'Identificador', 'Cliente', 'Parte contrária', 'Envolvidos', 'Tribunal', 'Vara', 'Classe', 'Assunto', 'Fase', 'Distribuição', 'Valor da causa', 'Próximo ato', 'Responsável'],
        [...cadastros]
          .sort((a, b) => String(a.titulo || '').localeCompare(String(b.titulo || '')))
          .map((c) => [
            c.titulo || '',
            c.identificador || '',
            c.cliente || '',
            c.parteContraria || '',
            c.partes || '',
            c.tribunal || '',
            c.vara || '',
            c.classe || '',
            c.assunto || '',
            c.fase || '',
            fmtData(c.dataDistribuicao),
            c.valorCausa ?? '',
            c.proximoAto || '',
            nomeMembro(ctx.membros, c.responsavelUid),
          ])
      );
      toast('Planilha de cadastros baixada.');
    }
  });

  const cancelarCadastros = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'cadastros'),
    (snap) => {
      cadastros = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      carregou.cadastros = true;
      renderizar();
    },
    (erro) => {
      console.error(erro);
      conteudoEl.innerHTML = estadoVazio('Não foi possível carregar.', 'Recarregue a página e tente de novo.');
    }
  );
  const cancelarPrazos = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'prazos'),
    (snap) => {
      prazos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      carregou.prazos = true;
      renderizar();
    },
    (erro) => console.error(erro)
  );

  return () => {
    cancelarCadastros();
    cancelarPrazos();
  };
}
