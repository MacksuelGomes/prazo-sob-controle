// Ficha do cadastro (processo/cliente/imóvel/paciente) — estilo Projuris:
// cabeçalho com trilha, abas internas com contagem e módulos embutidos
// filtrados por este cadastro. Coleções: empresas/{empresaId}/...

import {
  doc,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { rotuloCadastro } from './empresa.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  fmtDataHora,
  fmtMoeda,
  fmtMomento,
  diasAte,
  rotuloDiasRestantes,
  estadoVazio,
  badge,
  nomeMembro,
} from './ui.js';
import { montarPrazos, STATUS_PRAZO } from './prazos.js';
import { montarPautas, TIPOS_PAUTA } from './pautas.js';
import { montarPublicacoes } from './publicacoes.js';
import { montarDocumentos } from './documentos.js';
import { montarHistorico } from './historico.js';

export function montarDetalheCadastro(container, ctx, cadastroId, { aoVoltar, abrirFormCadastro }) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  const juridico = ctx.empresa.segmento === 'juridico';
  let cadastro = null;
  let prazos = [];
  let pautas = [];
  let documentos = [];
  let publicacoes = [];
  let abaAtual = 'resumo';
  let cancelarAba = null;
  let carregou = false;

  container.innerHTML = `
    <div id="detalhe-topo"><p class="carregando">Carregando ficha…</p></div>
    <div id="detalhe-abas"></div>
    <div id="detalhe-conteudo"></div>`;

  const topoEl = container.querySelector('#detalhe-topo');
  const abasEl = container.querySelector('#detalhe-abas');
  const conteudoEl = container.querySelector('#detalhe-conteudo');

  const doCadastro = (lista) => lista.filter((item) => item.cadastroId === cadastroId);
  const prazosAbertos = () =>
    doCadastro(prazos)
      .filter((p) => p.status !== 'concluido')
      .sort((a, b) => String(a.dataFatal || '').localeCompare(String(b.dataFatal || '')));
  const pautasFuturas = () => {
    const agora = new Date().toISOString().slice(0, 16);
    return doCadastro(pautas)
      .filter((p) => String(p.dataHora || '') >= agora)
      .sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)));
  };

  function definicoes() {
    if (!cadastro) return [];
    const responsavel = nomeMembro(ctx.membros, cadastro.responsavelUid);
    if (juridico) {
      return [
        ['Número CNJ', cadastro.identificador ? `<span class="mono">${esc(cadastro.identificador)}</span>` : '—'],
        ['Cliente', esc(cadastro.cliente || cadastro.partes || '—')],
        ['Parte contrária', esc(cadastro.parteContraria || '—')],
        ['Tribunal', esc(cadastro.tribunal || '—')],
        ['Vara / órgão', esc(cadastro.vara || '—')],
        ['Classe', esc(cadastro.classe || '—')],
        ['Assunto', esc(cadastro.assunto || '—')],
        ['Fase', esc(cadastro.fase || '—')],
        ['Distribuição', fmtData(cadastro.dataDistribuicao)],
        ['Valor da causa', fmtMoeda(cadastro.valorCausa)],
        ['Próximo ato', esc(cadastro.proximoAto || '—')],
        ['Responsável', esc(responsavel)],
        ['Cadastrado em', fmtMomento(cadastro.criadoEm)],
      ];
    }
    return [
      [rotulos.identificador, esc(cadastro.identificador || '—')],
      ['Contato principal', esc(cadastro.contatoPrincipal || '—')],
      ['Envolvidos', esc(cadastro.partes || '—')],
      ['Fase / situação', esc(cadastro.fase || '—')],
      ['Próximo ato', esc(cadastro.proximoAto || '—')],
      ['Responsável', esc(responsavel)],
      ['Cadastrado em', fmtMomento(cadastro.criadoEm)],
    ];
  }

  function renderizarTopo() {
    if (!cadastro) {
      topoEl.innerHTML = carregou
        ? `${estadoVazio('Cadastro não encontrado.', 'Ele pode ter sido excluído por alguém da equipe.')}
           <p><button type="button" class="botao botao-secundario" data-acao="voltar">← Voltar para ${esc(rotulos.plural)}</button></p>`
        : '<p class="carregando">Carregando ficha…</p>';
      abasEl.innerHTML = '';
      return;
    }
    const proximoPrazo = prazosAbertos()[0];
    topoEl.innerHTML = `
      <nav class="trilha" aria-label="Trilha">
        <button type="button" class="botao-texto" data-acao="voltar">${esc(rotulos.plural)}</button>
        <span aria-hidden="true">›</span>
        <span aria-current="page">${esc(cadastro.titulo || rotulos.singular)}</span>
      </nav>
      <div class="detalhe-cabecalho">
        <div class="detalhe-titulo">
          <h1>${esc(cadastro.titulo || '(sem título)')}</h1>
          <p class="item-meta">
            ${cadastro.identificador ? `<span class="mono">${esc(cadastro.identificador)}</span>` : ''}
            ${cadastro.cliente || cadastro.partes ? `<span>${esc(cadastro.cliente || cadastro.partes)}${cadastro.parteContraria ? ` x ${esc(cadastro.parteContraria)}` : ''}</span>` : ''}
            ${cadastro.fase ? badge(cadastro.fase, 'badge-destaque') : ''}
            ${proximoPrazo ? `<span>Próximo prazo fatal: <strong>${fmtData(proximoPrazo.dataFatal)}</strong> (${esc(rotuloDiasRestantes(proximoPrazo.dataFatal))})</span>` : ''}
          </p>
        </div>
        <div class="item-acoes">
          <button type="button" class="botao botao-secundario" data-acao="voltar">← Voltar</button>
          ${ctx.podeEscrever ? `<button type="button" class="botao botao-primario" data-acao="editar">Editar ${esc(rotulos.singular)}</button>` : ''}
        </div>
      </div>`;

    const abas = [
      { chave: 'resumo', rotulo: 'Resumo' },
      { chave: 'prazos', rotulo: 'Prazos', contagem: doCadastro(prazos).length },
      { chave: 'pautas', rotulo: 'Pautas', contagem: doCadastro(pautas).length },
      ...(juridico
        ? [{ chave: 'publicacoes', rotulo: 'Publicações', contagem: doCadastro(publicacoes).length }]
        : []),
      { chave: 'documentos', rotulo: 'Documentos', contagem: doCadastro(documentos).length },
      { chave: 'historico', rotulo: 'Histórico' },
    ];
    abasEl.innerHTML = `
      <div class="abas" role="tablist" aria-label="Abas da ficha">
        ${abas
          .map(
            (aba) => `
          <button type="button" role="tab" class="aba ${aba.chave === abaAtual ? 'aba-ativa' : ''}"
            data-aba="${aba.chave}" aria-selected="${aba.chave === abaAtual}">
            ${esc(aba.rotulo)}${aba.contagem !== undefined ? ` <span class="aba-contagem">${aba.contagem}</span>` : ''}
          </button>`
          )
          .join('')}
      </div>`;
  }

  function renderizarResumo() {
    if (!cadastro) { conteudoEl.innerHTML = ''; return; }
    const abertos = prazosAbertos();
    const proximoPrazo = abertos[0];
    const proximaPauta = pautasFuturas()[0];
    const docsVencendo = doCadastro(documentos).filter((d) => {
      const dias = diasAte(d.validade);
      return dias !== null && dias <= 30;
    });
    const pubsPendentes = doCadastro(publicacoes).filter(
      (p) => (p.triagem || 'pendente') === 'pendente'
    );

    conteudoEl.innerHTML = `
      <dl class="contadores detalhe-contadores">
        <div class="contador ${abertos.some((p) => diasAte(p.dataFatal) < 0) ? 'contador-alerta' : ''}">
          <dt>Prazos abertos</dt><dd>${abertos.length}</dd>
        </div>
        <div class="contador"><dt>Pautas futuras</dt><dd>${pautasFuturas().length}</dd></div>
        <div class="contador ${docsVencendo.length ? 'contador-alerta' : ''}">
          <dt>Documentos vencendo</dt><dd>${docsVencendo.length}</dd>
        </div>
        ${juridico
          ? `<div class="contador ${pubsPendentes.length ? 'contador-alerta' : ''}">
               <dt>Publicações pendentes</dt><dd>${pubsPendentes.length}</dd>
             </div>`
          : `<div class="contador"><dt>Documentos</dt><dd>${doCadastro(documentos).length}</dd></div>`}
      </dl>

      <div class="destaques">
        <div class="destaque">
          <h3>Próximo prazo fatal</h3>
          ${proximoPrazo
            ? `<p><strong>${esc(proximoPrazo.tipo || 'Prazo')}</strong> — ${fmtData(proximoPrazo.dataFatal)}
               (${esc(rotuloDiasRestantes(proximoPrazo.dataFatal))}) ·
               ${esc(STATUS_PRAZO[proximoPrazo.status] || proximoPrazo.status || 'pendente')}</p>`
            : '<p class="apoio">Nenhum prazo aberto ligado a este cadastro.</p>'}
        </div>
        <div class="destaque">
          <h3>Próxima pauta</h3>
          ${proximaPauta
            ? `<p><strong>${esc(TIPOS_PAUTA[proximaPauta.tipo] || 'Compromisso')}</strong> — ${fmtDataHora(proximaPauta.dataHora)}
               ${proximaPauta.localOuLink ? `· ${esc(proximaPauta.localOuLink)}` : ''}</p>`
            : '<p class="apoio">Nenhuma pauta futura marcada.</p>'}
        </div>
      </div>

      <h2 class="subtitulo">Dados do ${esc(rotulos.singular)}</h2>
      <dl class="definicoes">
        ${definicoes()
          .map(([termo, valor]) => `<div><dt>${esc(termo)}</dt><dd>${valor}</dd></div>`)
          .join('')}
      </dl>
      ${cadastro.observacoes ? `
        <h2 class="subtitulo">Observações</h2>
        <p class="item-texto">${esc(cadastro.observacoes)}</p>` : ''}`;
  }

  function montarAba() {
    if (cancelarAba) {
      try { cancelarAba(); } catch (erro) { console.warn(erro); }
      cancelarAba = null;
    }
    conteudoEl.innerHTML = '';
    if (!cadastro) return;
    if (abaAtual === 'resumo') { renderizarResumo(); return; }
    // Elemento novo a cada aba: os listeners do módulo embutido morrem
    // junto com ele ao trocar de aba, sem duplicar ações.
    const alvo = document.createElement('div');
    conteudoEl.appendChild(alvo);
    const embutido = { cadastroId };
    if (abaAtual === 'prazos') cancelarAba = montarPrazos(alvo, ctx, embutido);
    else if (abaAtual === 'pautas') cancelarAba = montarPautas(alvo, ctx, embutido);
    else if (abaAtual === 'publicacoes') cancelarAba = montarPublicacoes(alvo, ctx, embutido);
    else if (abaAtual === 'documentos') cancelarAba = montarDocumentos(alvo, ctx, embutido);
    else if (abaAtual === 'historico') cancelarAba = montarHistorico(alvo, ctx, embutido);
  }

  function atualizar() {
    renderizarTopo();
    if (abaAtual === 'resumo') renderizarResumo();
  }

  container.addEventListener('click', (evento) => {
    // Cliques dentro da aba pertencem ao módulo embutido (ex.: "Editar"
    // de um prazo não pode abrir a edição do cadastro).
    if (evento.target.closest('#detalhe-conteudo')) return;
    const aba = evento.target.closest('[data-aba]');
    if (aba) {
      if (aba.dataset.aba !== abaAtual) {
        abaAtual = aba.dataset.aba;
        renderizarTopo();
        montarAba();
      }
      return;
    }
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    if (botao.dataset.acao === 'voltar') aoVoltar();
    if (botao.dataset.acao === 'editar' && cadastro && ctx.podeEscrever) {
      abrirFormCadastro(cadastro);
    }
  });

  const cancelarCadastro = onSnapshot(
    doc(db, 'empresas', ctx.empresaId, 'cadastros', cadastroId),
    (snap) => {
      carregou = true;
      const existia = Boolean(cadastro);
      cadastro = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      atualizar();
      if (!existia && cadastro) montarAba();
      if (!cadastro && cancelarAba) { cancelarAba(); cancelarAba = null; conteudoEl.innerHTML = ''; }
    },
    (erro) => console.error(erro)
  );
  const assinar = (nome, atribuir) =>
    onSnapshot(
      colecaoEmpresa(ctx.empresaId, nome),
      (snap) => { atribuir(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); atualizar(); },
      (erro) => console.error(erro)
    );
  const cancelamentos = [
    cancelarCadastro,
    assinar('prazos', (v) => { prazos = v; }),
    assinar('pautas', (v) => { pautas = v; }),
    assinar('documentos', (v) => { documentos = v; }),
    ...(juridico ? [assinar('publicacoes', (v) => { publicacoes = v; })] : []),
  ];

  return () => {
    if (cancelarAba) cancelarAba();
    cancelamentos.forEach((cancelar) => cancelar());
  };
}
