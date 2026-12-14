// Módulos do plano Completo sem custo externo — Dux Jurídico.
//
// Portal do cliente (versão honesta, sem backend novo): a equipe seleciona
// um cadastro, vê o resumo filtrado dele (prazos, pautas, publicações,
// documentos e financeiro) e gera um texto copiável ou um HTML para
// imprimir/baixar e enviar pelo canal que já usa. Isto NÃO cria login nem
// link online para o cliente: acesso online somente leitura depende de
// backend e de regras de segurança por cliente, ainda não implantados.
//
// Triagem assistida local: classificação por regras no próprio navegador
// (palavras-chave e expressões regulares), sem IA externa e sem custo.
// Ela sugere tipo, CNJ, datas, prazo em dias, resumo e destino; a decisão
// é sempre humana e fica gravada junto da sugestão em `publicacoes`.

import {
  doc,
  addDoc,
  updateDoc,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import {
  colecaoEmpresa,
  esc,
  badge,
  cabecalhoModulo,
  estadoVazio,
  fmtData,
  fmtDataHora,
  fmtMoeda,
  hojeISO,
  resumir,
  toast,
  validarCNJ,
  formatarCNJ,
  apenasDigitos,
  registrarHistorico,
} from './ui.js';

export const MODULOS_COMPLETO = {
  portal: {
    titulo: 'Portal do cliente',
    apoio: 'Resumo do cadastro pronto para enviar ao cliente, sem custo externo.',
    itens: [
      'Selecione o cadastro e veja prazos, pautas, publicações, documentos e financeiro só dele',
      'Gere texto copiável ou HTML para imprimir/baixar e enviar pelo seu canal',
      'Acesso online do cliente (login/link) depende de backend e regras — ainda não existe',
    ],
  },
  'ia-triagem': {
    titulo: 'Triagem assistida',
    apoio: 'Regras locais sugerem, a pessoa decide. Nenhum prazo nasce sem conferência humana.',
    itens: [
      'Cole a publicação: classifica o ato, extrai CNJ, datas e prazo em dias',
      'Resumo extrativo e destino sugerido, com os motivos da sugestão',
      'Salva em Publicações com a sugestão e a sua decisão registradas',
      'Sem IA externa e sem custo: tudo roda no seu navegador',
    ],
  },
};

const TIPOS_ATO = {
  intimacao: 'Intimação',
  citacao: 'Citação',
  audiencia: 'Audiência designada',
  decisao: 'Decisão',
  despacho: 'Despacho',
  outro: 'Outro ato',
};

const ROTULOS_DESTINO = {
  prazo: 'Gerar prazo',
  pauta: 'Gerar pauta',
  ciencia: 'Só ciência',
  pendente: 'Salvar aguardando triagem',
};

function selosPlano() {
  return `<p>${badge('Plano Completo', 'badge-destaque')} ${badge('liberado no beta', 'badge-neutra')}</p>`;
}

function assinarColecoes(ctx, nomes, aoReceber, aoErrar) {
  return nomes.map((nome) =>
    onSnapshot(
      colecaoEmpresa(ctx.empresaId, nome),
      (snap) => aoReceber(nome, snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (erro) => {
        console.error(erro);
        aoErrar?.(nome, erro);
      }
    )
  );
}

function rotuloCadastroOpcao(cadastro) {
  const partes = [cadastro.titulo || '(sem título)'];
  if (cadastro.cliente || cadastro.partes) partes.push(cadastro.cliente || cadastro.partes);
  if (cadastro.identificador) partes.push(cadastro.identificador);
  return partes.join(' — ');
}

// =====================================================================
// Portal do cliente — resumo compartilhável por cadastro
// =====================================================================

function montarPortal(container, ctx, params = {}) {
  const dados = {
    cadastros: [],
    prazos: [],
    pautas: [],
    publicacoes: [],
    documentos: [],
    financeiro: [],
  };
  let cadastroId = params.cadastroId || '';
  let busca = '';
  let erroCarregamento = false;
  const incluir = {
    prazos: true,
    pautas: true,
    publicacoes: true,
    documentos: true,
    financeiro: true,
  };

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Portal do cliente',
      apoio: 'Selecione um cadastro, confira o resumo filtrado e gere o texto ou HTML para enviar ao cliente pelo canal que você já usa (WhatsApp, e-mail etc.).',
      podeEscrever: false,
    })}
    ${selosPlano()}
    <div class="aviso">
      <strong>Sem login do cliente por enquanto.</strong>
      Esta tela não cria acesso online nem link para o cliente: isso depende de
      backend e de regras de segurança por cliente, ainda não implantados.
      O que funciona hoje, sem custo externo, é gerar o resumo abaixo e
      compartilhá-lo manualmente. Confira o conteúdo antes de enviar —
      despesas internas e links de documentos nunca entram no resumo.
    </div>
    <form id="portal-form" novalidate>
      <label for="portal-busca">Buscar cadastro</label>
      <input type="search" id="portal-busca" placeholder="Título, cliente ou número CNJ…">
      <label for="portal-cadastro">Cadastro</label>
      <select id="portal-cadastro">
        <option value="">Selecione um cadastro…</option>
      </select>
      <label>O que entra no resumo</label>
      <div id="portal-incluir">
        ${[
          ['prazos', 'Prazos'],
          ['pautas', 'Pautas'],
          ['publicacoes', 'Publicações recentes'],
          ['documentos', 'Documentos'],
          ['financeiro', 'Financeiro (só valores a receber)'],
        ]
          .map(
            ([chave, rotulo]) => `
          <label style="display:inline-flex;align-items:center;gap:6px;margin:0 14px 6px 0;font-weight:400">
            <input type="checkbox" data-incluir="${chave}" checked style="width:auto">
            ${esc(rotulo)}
          </label>`
          )
          .join('')}
      </div>
    </form>
    <div id="portal-resumo"><p class="carregando">Carregando…</p></div>
    <h2 class="subtitulo">Texto para compartilhar</h2>
    <form id="portal-texto-form" novalidate>
      <label for="portal-texto">Confira e copie (pode editar antes de enviar)</label>
      <textarea id="portal-texto" rows="14" readonly placeholder="Selecione um cadastro para gerar o texto."></textarea>
    </form>
    <div class="painel-atalhos">
      <button type="button" class="botao botao-primario botao-novo" data-acao="copiar">Copiar texto</button>
      <button type="button" class="botao botao-secundario" data-acao="imprimir">Imprimir / salvar PDF</button>
      <button type="button" class="botao botao-secundario" data-acao="baixar-html">Baixar HTML</button>
    </div>`;

  const buscaEl = container.querySelector('#portal-busca');
  const selectEl = container.querySelector('#portal-cadastro');
  const resumoEl = container.querySelector('#portal-resumo');
  const textoEl = container.querySelector('#portal-texto');

  function cadastroSelecionado() {
    return dados.cadastros.find((c) => c.id === cadastroId) || null;
  }

  function filtrados(nome) {
    return dados[nome].filter((item) => item.cadastroId === cadastroId);
  }

  // Modelo único do compartilhamento: as mesmas linhas alimentam a prévia,
  // o texto copiável e o HTML baixável/imprimível.
  function montarCompartilhamento() {
    const cadastro = cadastroSelecionado();
    if (!cadastro) return null;
    const hoje = hojeISO();
    const secoes = [];

    const resumoCadastro = [];
    if (cadastro.cliente || cadastro.partes) {
      resumoCadastro.push(`Cliente: ${cadastro.cliente || cadastro.partes}`);
    }
    if (cadastro.parteContraria) resumoCadastro.push(`Parte contrária: ${cadastro.parteContraria}`);
    if (cadastro.identificador) resumoCadastro.push(`Processo: ${cadastro.identificador}`);
    const orgao = [cadastro.tribunal, cadastro.vara].filter(Boolean).join(' — ');
    if (orgao) resumoCadastro.push(`Órgão: ${orgao}`);
    const classeAssunto = [cadastro.classe, cadastro.assunto].filter(Boolean).join(' — ');
    if (classeAssunto) resumoCadastro.push(`Classe/assunto: ${classeAssunto}`);
    if (cadastro.fase) resumoCadastro.push(`Fase atual: ${cadastro.fase}`);
    if (cadastro.dataDistribuicao) {
      resumoCadastro.push(`Distribuído em: ${fmtData(cadastro.dataDistribuicao)}`);
    }
    if (cadastro.valorCausa !== '' && cadastro.valorCausa != null) {
      resumoCadastro.push(`Valor da causa: ${fmtMoeda(cadastro.valorCausa)}`);
    }
    if (cadastro.proximoAto) resumoCadastro.push(`Próximo ato: ${cadastro.proximoAto}`);
    secoes.push({ titulo: 'Resumo do caso', linhas: resumoCadastro });

    if (incluir.prazos) {
      const statusCliente = {
        pendente: 'em acompanhamento',
        conferido: 'conferido pela equipe',
        concluido: 'concluído',
      };
      const prazos = filtrados('prazos').sort((a, b) => {
        const abertoA = a.status === 'concluido' ? 1 : 0;
        const abertoB = b.status === 'concluido' ? 1 : 0;
        if (abertoA !== abertoB) return abertoA - abertoB;
        return abertoA === 0
          ? String(a.dataFatal || '').localeCompare(String(b.dataFatal || ''))
          : String(b.dataFatal || '').localeCompare(String(a.dataFatal || ''));
      });
      secoes.push({
        titulo: 'Prazos',
        linhas: prazos.slice(0, 10).map(
          (p) =>
            `${p.tipo || 'Prazo'} — ${fmtData(p.dataFatal)} (${statusCliente[p.status || 'pendente'] || p.status})`
        ),
      });
    }

    if (incluir.pautas) {
      const agora = new Date().toISOString().slice(0, 16);
      const pautas = filtrados('pautas').sort((a, b) => {
        const passadaA = String(a.dataHora || '') < agora ? 1 : 0;
        const passadaB = String(b.dataHora || '') < agora ? 1 : 0;
        if (passadaA !== passadaB) return passadaA - passadaB;
        return passadaA === 0
          ? String(a.dataHora || '').localeCompare(String(b.dataHora || ''))
          : String(b.dataHora || '').localeCompare(String(a.dataHora || ''));
      });
      const tiposPauta = {
        audiencia: 'Audiência',
        pericia: 'Perícia',
        reuniao: 'Reunião',
        consulta: 'Consulta',
        vistoria: 'Vistoria',
        outro: 'Compromisso',
      };
      secoes.push({
        titulo: 'Pautas e compromissos',
        linhas: pautas.slice(0, 10).map((p) => {
          const partes = [`${tiposPauta[p.tipo] || p.tipo || 'Compromisso'} — ${fmtDataHora(p.dataHora)}`];
          if (p.localOuLink) partes.push(p.localOuLink);
          if (p.descricao) partes.push(resumir(p.descricao, 160));
          return partes.join(' · ');
        }),
      });
    }

    if (incluir.publicacoes) {
      const publicacoes = filtrados('publicacoes')
        .sort((a, b) =>
          String(b.dataDisponibilizacao || '').localeCompare(String(a.dataDisponibilizacao || ''))
        )
        .slice(0, 5);
      secoes.push({
        titulo: 'Andamentos recentes (publicações)',
        linhas: publicacoes.map((pub) => {
          const resumo = pub.sugestaoTriagem?.resumo || resumir(pub.texto, 240);
          return `${TIPOS_ATO[pub.tipoAto] || 'Publicação'} em ${fmtData(pub.dataDisponibilizacao)}: ${resumo}`;
        }),
      });
    }

    if (incluir.documentos) {
      const documentos = filtrados('documentos').sort((a, b) =>
        String(a.validade || '9999').localeCompare(String(b.validade || '9999'))
      );
      secoes.push({
        titulo: 'Documentos',
        // Só nome e validade: link/caminho do arquivo nunca é compartilhado.
        linhas: documentos.slice(0, 15).map(
          (d) => `${d.nome || 'Documento'}${d.validade ? ` — validade ${fmtData(d.validade)}` : ''}`
        ),
      });
    }

    if (incluir.financeiro) {
      // Só receita (honorários/valores do cliente). Despesa é custo interno
      // do escritório e fica fora do resumo compartilhado.
      const receitas = filtrados('financeiro')
        .filter((l) => l.tipo === 'receita')
        .sort((a, b) => {
          const pagoA = a.status === 'pago' ? 1 : 0;
          const pagoB = b.status === 'pago' ? 1 : 0;
          if (pagoA !== pagoB) return pagoA - pagoB;
          return String(a.vencimento || '').localeCompare(String(b.vencimento || ''));
        });
      const pendente = receitas
        .filter((l) => l.status !== 'pago')
        .reduce((total, l) => total + (Number(l.valor) || 0), 0);
      const linhas = receitas.slice(0, 15).map((l) => {
        const situacao =
          l.status === 'pago'
            ? `pago${l.pagoEm ? ` em ${fmtData(l.pagoEm)}` : ''}`
            : l.vencimento && l.vencimento < hoje
              ? 'vencido'
              : 'a vencer';
        return `${l.descricao || 'Honorários'} — ${fmtMoeda(l.valor)} · vencimento ${fmtData(l.vencimento)} (${situacao})`;
      });
      if (receitas.length) linhas.push(`Total a receber: ${fmtMoeda(pendente)}`);
      secoes.push({ titulo: 'Financeiro', linhas });
    }

    return { cadastro, secoes, geradoEm: new Date() };
  }

  function textoCompartilhamento(comp) {
    const empresa = ctx.empresa?.nome || 'Escritório';
    const linhas = [
      `Resumo do seu caso — ${comp.cadastro.titulo || 'cadastro'}`,
      `${empresa} · atualizado em ${comp.geradoEm.toLocaleDateString('pt-BR')}`,
      '',
    ];
    for (const secao of comp.secoes) {
      linhas.push(secao.titulo.toUpperCase());
      if (secao.linhas.length === 0) linhas.push('- Nenhum registro nesta seção.');
      else secao.linhas.forEach((linha) => linhas.push(`- ${linha}`));
      linhas.push('');
    }
    linhas.push('Qualquer dúvida, fale com o escritório.');
    return linhas.join('\n');
  }

  function htmlCompartilhamento(comp) {
    const empresa = ctx.empresa?.nome || 'Escritório';
    const titulo = `Resumo do caso — ${comp.cadastro.titulo || 'cadastro'}`;
    const secoesHtml = comp.secoes
      .map(
        (secao) => `
      <section>
        <h2>${esc(secao.titulo)}</h2>
        ${
          secao.linhas.length === 0
            ? '<p class="vazio">Nenhum registro nesta seção.</p>'
            : `<ul>${secao.linhas.map((linha) => `<li>${esc(linha)}</li>`).join('')}</ul>`
        }
      </section>`
      )
      .join('');
    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
<style>
  body { font-family: Georgia, 'Times New Roman', serif; color: #1c2430; margin: 0; background: #f4f1ea; }
  main { max-width: 760px; margin: 0 auto; padding: 40px 28px 56px; background: #fff; min-height: 100vh; box-sizing: border-box; }
  header { border-bottom: 3px solid #b8912f; padding-bottom: 16px; margin-bottom: 24px; }
  .empresa { text-transform: uppercase; letter-spacing: .12em; font-size: 12px; color: #6b7280; margin: 0 0 6px; }
  h1 { font-size: 26px; margin: 0 0 6px; color: #14213d; }
  .gerado { color: #6b7280; margin: 0; font-size: 14px; }
  h2 { font-size: 17px; color: #14213d; border-bottom: 1px solid #e5e0d5; padding-bottom: 6px; margin: 28px 0 10px; }
  ul { margin: 0; padding-left: 20px; line-height: 1.65; }
  .vazio { color: #6b7280; }
  footer { margin-top: 36px; padding-top: 14px; border-top: 1px solid #e5e0d5; color: #6b7280; font-size: 13px; line-height: 1.6; }
  button { font: inherit; padding: 10px 18px; border: 1px solid #14213d; background: #14213d; color: #fff; border-radius: 4px; cursor: pointer; }
  @media print { body { background: #fff; } main { padding: 0; } button { display: none; } }
</style>
</head>
<body>
<main>
  <header>
    <p class="empresa">${esc(empresa)}</p>
    <h1>${esc(titulo)}</h1>
    <p class="gerado">Atualizado em ${esc(comp.geradoEm.toLocaleDateString('pt-BR'))}</p>
  </header>
  ${secoesHtml}
  <footer>
    <p>Resumo gerado pelo escritório para acompanhamento do cliente. Não é um
    acesso online ao sistema: dúvidas ou divergências, fale com o escritório.</p>
    <button type="button" onclick="window.print()">Imprimir / salvar PDF</button>
  </footer>
</main>
</body>
</html>`;
  }

  function registrarCompartilhamento(acaoDescricao, comp) {
    if (!ctx.podeEscrever) return;
    registrarHistorico(ctx, {
      acao: 'gerou',
      entidade: 'portal-cliente',
      entidadeId: comp.cadastro.id,
      descricao: `${acaoDescricao} · ${comp.cadastro.titulo || ''}`,
      cadastroId: comp.cadastro.id,
    });
  }

  function atualizarOpcoes() {
    const termo = busca.trim().toLowerCase();
    const visiveis = [...dados.cadastros]
      .sort((a, b) => String(a.titulo || '').localeCompare(String(b.titulo || '')))
      .filter(
        (c) =>
          !termo ||
          [c.titulo, c.cliente, c.partes, c.parteContraria, c.identificador]
            .join(' ')
            .toLowerCase()
            .includes(termo)
      );
    // Mantém o selecionado visível mesmo fora do resultado da busca.
    if (cadastroId && !visiveis.some((c) => c.id === cadastroId)) {
      const atual = cadastroSelecionado();
      if (atual) visiveis.unshift(atual);
    }
    selectEl.innerHTML =
      '<option value="">Selecione um cadastro…</option>' +
      visiveis
        .map((c) => `<option value="${esc(c.id)}">${esc(rotuloCadastroOpcao(c))}</option>`)
        .join('');
    selectEl.value = cadastroId;
  }

  function renderizar() {
    atualizarOpcoes();
    textoEl.readOnly = true;
    if (erroCarregamento) {
      resumoEl.innerHTML = estadoVazio(
        'Não foi possível carregar todos os dados.',
        'Recarregue a página e tente de novo antes de compartilhar qualquer resumo.'
      );
      textoEl.value = '';
      return;
    }
    if (dados.cadastros.length === 0) {
      resumoEl.innerHTML = estadoVazio(
        'Nenhum cadastro ainda.',
        'Cadastre um processo/cliente para gerar o resumo do portal.'
      );
      textoEl.value = '';
      return;
    }
    const comp = montarCompartilhamento();
    if (!comp) {
      resumoEl.innerHTML = estadoVazio(
        'Selecione um cadastro.',
        'O resumo, o texto copiável e o HTML são gerados só com os dados do cadastro escolhido — nada de outro cliente entra.'
      );
      textoEl.value = '';
      return;
    }

    const prazosAbertos = filtrados('prazos').filter((p) => p.status !== 'concluido');
    const proximaPauta = filtrados('pautas')
      .filter((p) => String(p.dataHora || '') >= new Date().toISOString().slice(0, 16))
      .sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)))[0];
    const aReceber = filtrados('financeiro')
      .filter((l) => l.tipo === 'receita' && l.status !== 'pago')
      .reduce((total, l) => total + (Number(l.valor) || 0), 0);

    resumoEl.innerHTML = `
      <h2 class="subtitulo">${esc(comp.cadastro.titulo || '(sem título)')}
        ${comp.cadastro.fase ? badge(comp.cadastro.fase, 'badge-neutra') : ''}</h2>
      <dl class="contadores">
        <div class="contador"><dt>Prazos abertos</dt><dd>${prazosAbertos.length}</dd></div>
        <div class="contador"><dt>Próxima pauta</dt><dd style="font-size:1.25rem">${proximaPauta ? esc(fmtDataHora(proximaPauta.dataHora)) : '—'}</dd></div>
        <div class="contador"><dt>Publicações</dt><dd>${filtrados('publicacoes').length}</dd></div>
        <div class="contador"><dt>A receber</dt><dd style="font-size:1.25rem">${esc(fmtMoeda(aReceber))}</dd></div>
      </dl>
      ${comp.secoes
        .map(
          (secao) => `
        <h3 class="resumo-titulo">${esc(secao.titulo)} (${secao.linhas.length})</h3>
        ${
          secao.linhas.length === 0
            ? '<p class="apoio">Nenhum registro ligado a este cadastro.</p>'
            : `<ul class="lista-simples">${secao.linhas.map((linha) => `<li>${esc(linha)}</li>`).join('')}</ul>`
        }`
        )
        .join('')}`;
    // Texto editável pela equipe antes de copiar; regenerado ao trocar de
    // cadastro/seções (não a cada tecla, para não apagar a edição).
    textoEl.value = textoCompartilhamento(comp);
    textoEl.readOnly = false;
  }

  buscaEl.addEventListener('input', () => {
    busca = buscaEl.value;
    atualizarOpcoes();
  });
  selectEl.addEventListener('change', () => {
    cadastroId = selectEl.value;
    renderizar();
  });
  container.querySelector('#portal-incluir').addEventListener('change', (evento) => {
    const caixa = evento.target.closest('[data-incluir]');
    if (!caixa) return;
    incluir[caixa.dataset.incluir] = caixa.checked;
    renderizar();
  });
  container.querySelector('#portal-form').addEventListener('submit', (e) => e.preventDefault());
  container
    .querySelector('#portal-texto-form')
    .addEventListener('submit', (e) => e.preventDefault());

  container.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const comp = montarCompartilhamento();
    if (!comp) {
      toast('Selecione um cadastro primeiro.', 'erro');
      selectEl.focus();
      return;
    }
    if (botao.dataset.acao === 'copiar') {
      const texto = textoEl.value || textoCompartilhamento(comp);
      try {
        await navigator.clipboard.writeText(texto);
        toast('Texto copiado. Cole no WhatsApp/e-mail do cliente.');
      } catch {
        textoEl.focus();
        textoEl.select();
        const ok = document.execCommand?.('copy');
        toast(ok ? 'Texto copiado.' : 'Selecione o texto e copie manualmente.', ok ? 'sucesso' : 'erro');
      }
      registrarCompartilhamento('copiou resumo do cliente', comp);
    }
    if (botao.dataset.acao === 'baixar-html') {
      const slug = String(comp.cadastro.titulo || 'cadastro')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60);
      const blob = new Blob([htmlCompartilhamento(comp)], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `resumo-cliente-${slug || 'cadastro'}.html`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('HTML baixado. Envie o arquivo ao cliente ou abra para imprimir.');
      registrarCompartilhamento('baixou HTML do resumo do cliente', comp);
    }
    if (botao.dataset.acao === 'imprimir') {
      const janela = window.open('', '_blank');
      if (!janela) {
        toast('O navegador bloqueou a janela de impressão. Baixe o HTML e abra o arquivo.', 'erro');
        return;
      }
      janela.document.open();
      janela.document.write(htmlCompartilhamento(comp));
      janela.document.close();
      janela.focus();
      setTimeout(() => janela.print(), 350);
      registrarCompartilhamento('imprimiu resumo do cliente', comp);
    }
  });

  const cancelar = assinarColecoes(
    ctx,
    ['cadastros', 'prazos', 'pautas', 'publicacoes', 'documentos', 'financeiro'],
    (nome, itens) => {
      dados[nome] = itens;
      renderizar();
    },
    () => {
      erroCarregamento = true;
      renderizar();
    }
  );

  return () => cancelar.forEach((fn) => fn());
}

// =====================================================================
// Triagem assistida local (regras, sem IA externa)
// =====================================================================

function normalizar(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const NUMEROS_POR_EXTENSO = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5,
  seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12,
  treze: 13, quatorze: 14, catorze: 14, quinze: 15, vinte: 20,
  trinta: 30, quarenta: 40, sessenta: 60, noventa: 90,
};

const MESES = {
  janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
};

function isoValida(ano, mes, dia) {
  const data = new Date(ano, mes - 1, dia);
  if (data.getFullYear() !== ano || data.getMonth() !== mes - 1 || data.getDate() !== dia) {
    return '';
  }
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

function extrairDatas(textoNormalizado) {
  const encontradas = [];
  const registrar = (iso, indice) => {
    if (!iso) return;
    const contexto = textoNormalizado.slice(Math.max(0, indice - 90), indice + 40);
    let papel = '';
    if (/disponibiliz|publicad|divulgad|diario/.test(contexto)) papel = 'disponibilizacao';
    else if (/audiencia|sessao|realizar|designad/.test(contexto)) papel = 'audiencia';
    else if (/prazo|ate o dia|vencimento|fatal/.test(contexto)) papel = 'limite';
    encontradas.push({ data: iso, papel, indice });
  };
  for (const m of textoNormalizado.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
    registrar(isoValida(+m[3], +m[2], +m[1]), m.index);
  }
  for (const m of textoNormalizado.matchAll(
    /\b(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+de\s+(\d{4})\b/g
  )) {
    registrar(isoValida(+m[3], MESES[m[2]], +m[1]), m.index);
  }
  for (const m of textoNormalizado.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    registrar(isoValida(+m[1], +m[2], +m[3]), m.index);
  }
  return encontradas.sort((a, b) => a.indice - b.indice);
}

function extrairPrazoDias(textoNormalizado) {
  const candidatos = [];
  const avaliar = (dias, indice, trecho) => {
    if (!dias || dias < 1 || dias > 365) return;
    const janela = textoNormalizado.slice(Math.max(0, indice - 90), indice + trecho.length + 60);
    let pontos = 1;
    if (/prazo/.test(janela)) pontos += 3;
    if (/intimad|citad|apresent|manifest|contest|recurso|impugn|comprov/.test(janela)) pontos += 2;
    const contagem = /dias\s+uteis/.test(janela)
      ? 'uteis'
      : /dias\s+corridos/.test(janela)
        ? 'corridos'
        : '';
    candidatos.push({ dias, contagem, pontos, indice });
  };
  for (const m of textoNormalizado.matchAll(
    /\b(\d{1,3})\s*(?:\([^)]{0,30}\)\s*)?dias\b/g
  )) {
    avaliar(Number(m[1]), m.index, m[0]);
  }
  const extenso = Object.keys(NUMEROS_POR_EXTENSO).join('|');
  for (const m of textoNormalizado.matchAll(
    new RegExp(`\\b(${extenso})\\s+dias\\b`, 'g')
  )) {
    avaliar(NUMEROS_POR_EXTENSO[m[1]], m.index, m[0]);
  }
  candidatos.sort((a, b) => b.pontos - a.pontos || a.indice - b.indice);
  return candidatos[0] || null;
}

function resumirExtrativo(textoOriginal) {
  const limpo = String(textoOriginal || '').replace(/\s+/g, ' ').trim();
  if (!limpo) return '';
  const frases = limpo
    .split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú0-9])/)
    .map((f) => f.trim())
    .filter((f) => f.length >= 25);
  if (frases.length === 0) return resumir(limpo, 320);
  const chaves = [
    'intim', 'citad', 'cite-se', 'prazo', 'audiencia', 'designad', 'defir',
    'indefir', 'julgo', 'sentenca', 'apresent', 'manifest', 'contest',
    'recurso', 'arquiv', 'ciencia', 'despacho', 'decisao',
  ];
  const pontuadas = frases.map((frase, indice) => {
    const n = normalizar(frase);
    let pontos = chaves.reduce((total, chave) => total + (n.includes(chave) ? 2 : 0), 0);
    if (/\d{1,3}\s*(?:\([^)]*\)\s*)?dias/.test(n)) pontos += 3;
    if (indice === 0) pontos += 1;
    return { frase, indice, pontos };
  });
  const escolhidas = [...pontuadas]
    .sort((a, b) => b.pontos - a.pontos || a.indice - b.indice)
    .slice(0, 2)
    .sort((a, b) => a.indice - b.indice)
    .map((item) => item.frase);
  return resumir(escolhidas.join(' '), 360);
}

// Análise local por regras. Exportada para conferência/teste; não chama
// nenhum serviço externo e não grava nada sozinha.
export function analisarPublicacaoLocal(textoOriginal) {
  const texto = String(textoOriginal || '');
  const n = normalizar(texto);
  const motivos = [];

  // --- CNJ ---
  const cnjFormatado = texto.match(/\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/)?.[0] || '';
  const cnjSolto = !cnjFormatado ? texto.match(/\b\d{20}\b/)?.[0] || '' : '';
  const processoBruto = cnjFormatado || cnjSolto;
  const validacao = processoBruto ? validarCNJ(processoBruto) : null;
  const processo = processoBruto ? formatarCNJ(processoBruto) : '';
  const cnjValido = Boolean(validacao?.valido);
  if (processo && cnjValido) motivos.push('Número CNJ encontrado e dígito verificador válido.');
  if (processo && !cnjValido) motivos.push('Número CNJ encontrado, mas o dígito verificador não confere — confira o número.');

  // --- Classificação do ato (ordem importa: audiência/citação antes de intimação genérica) ---
  const regrasTipo = [
    ['audiencia', [/audiencia[^.]{0,60}designad/, /designad[^.]{0,60}audiencia/, /fica designada/, /sessao de (julgamento|conciliacao)/], 'Menciona audiência/sessão designada.'],
    ['citacao', [/cite-se/, /\bcitacao\b/, /citad[oa] para/, /citar o reu/, /citar a re\b/], 'Menciona citação.'],
    ['decisao', [/\bsentenca\b/, /\bacordao\b/, /\bjulgo\b/, /\bdefiro\b/, /\bindefiro\b/, /decisao interlocutoria/, /homologo/], 'Menciona sentença/decisão.'],
    ['intimacao', [/intime-se/, /\bintimacao\b/, /ficam? intimad/, /intimem-se/], 'Menciona intimação.'],
    ['despacho', [/\bdespacho\b/, /conclusos/, /vista ao/, /vista a parte/], 'Menciona despacho/vista.'],
  ];
  let tipoAto = 'outro';
  for (const [tipo, padroes, motivo] of regrasTipo) {
    if (padroes.some((padrao) => padrao.test(n))) {
      tipoAto = tipo;
      motivos.push(motivo);
      break;
    }
  }
  if (tipoAto === 'outro') motivos.push('Nenhum marcador claro de ato encontrado; classificado como "Outro ato".');

  // --- Datas e hora ---
  const datas = extrairDatas(n);
  const dataDisponibilizacao =
    datas.find((d) => d.papel === 'disponibilizacao')?.data || '';
  const dataAudiencia = datas.find((d) => d.papel === 'audiencia')?.data || '';
  const dataLimiteMencionada = datas.find((d) => d.papel === 'limite')?.data || '';
  const horaMatch = n.match(/\bas\s+(\d{1,2})(?:h(\d{2})?|:(\d{2}))\b/);
  const horaAudiencia = horaMatch
    ? `${String(horaMatch[1]).padStart(2, '0')}:${horaMatch[2] || horaMatch[3] || '00'}`
    : '';
  if (dataDisponibilizacao) motivos.push(`Data de disponibilização identificada: ${fmtData(dataDisponibilizacao)}.`);
  if (dataAudiencia) motivos.push(`Data de audiência identificada: ${fmtData(dataAudiencia)}${horaAudiencia ? ` às ${horaAudiencia}` : ''}.`);

  // --- Prazo em dias ---
  const prazo = extrairPrazoDias(n);
  const prazoDias = prazo?.dias ?? null;
  const contagem = prazo?.contagem || '';
  if (prazoDias) {
    motivos.push(
      `Prazo de ${prazoDias} dia(s)${contagem ? ` ${contagem === 'uteis' ? 'úteis' : 'corridos'}` : ''} mencionado no texto (conferir a contagem).`
    );
  } else if (/prazo legal|prazo de lei/.test(n)) {
    motivos.push('Menciona "prazo legal" sem quantidade de dias — a contagem precisa ser definida por gente.');
  }

  // --- Destino sugerido ---
  const pedeProvidencia =
    /apresent|manifest|contest|impugn|recurso|comprov|recolh|pagamento|defesa/.test(n);
  const soCiencia =
    /para ciencia|tomar ciencia|arquive-se|arquivem-se|transitou em julgado|baixa definitiva/.test(n);
  let destinoSugerido = 'pendente';
  if (tipoAto === 'audiencia') {
    destinoSugerido = 'pauta';
    motivos.push('Destino sugerido: pauta, porque há audiência/sessão designada.');
  } else if (prazoDias || pedeProvidencia || tipoAto === 'citacao') {
    destinoSugerido = 'prazo';
    motivos.push('Destino sugerido: prazo, porque o texto pede providência em prazo.');
  } else if (tipoAto === 'decisao') {
    destinoSugerido = 'prazo';
    motivos.push('Destino sugerido: prazo, para conferir cabimento/prazo de recurso da decisão.');
  } else if (soCiencia) {
    destinoSugerido = 'ciencia';
    motivos.push('Destino sugerido: só ciência, sem providência aparente no texto.');
  } else {
    motivos.push('Destino sugerido: aguardar triagem humana (sinais insuficientes para decidir).');
  }

  const sinais = [processo, tipoAto !== 'outro', prazoDias, dataDisponibilizacao, dataAudiencia]
    .filter(Boolean).length;
  const confianca = sinais >= 3 ? 'alta' : sinais >= 2 ? 'média' : 'baixa';

  return {
    metodo: 'regras-locais',
    tipoAto,
    processo,
    cnjValido,
    dataDisponibilizacao,
    dataAudiencia,
    horaAudiencia,
    dataLimiteMencionada,
    prazoDias,
    contagem,
    resumo: resumirExtrativo(texto),
    destinoSugerido,
    confianca,
    motivos,
  };
}

function montarTriagem(container, ctx) {
  let cadastros = [];
  let publicacoes = [];
  let analise = null;
  let salvando = false;
  // Campos que a pessoa já ajustou na mão não são sobrescritos pela análise.
  const manual = { cadastro: false, data: false, processo: false, decisao: false };
  let timerAnalise = null;

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Triagem assistida',
      apoio: 'Cole a publicação e a análise local sugere tipo, CNJ, datas, prazo em dias, resumo e destino. Você confere, decide e salva.',
      podeEscrever: false,
    })}
    ${selosPlano()}
    <div class="aviso aviso-ia">
      <strong>Não é IA externa.</strong>
      A sugestão vem de regras locais no seu navegador (sem custo e sem enviar
      o texto para fora). Ela pode errar: nenhum prazo ou pauta nasce sem a
      sua conferência e decisão.
    </div>
    <form id="triagem-form" novalidate>
      <label for="triagem-texto">Texto da publicação *</label>
      <textarea id="triagem-texto" rows="9" placeholder="Cole aqui o teor da publicação do Diário, PJe, e-mail de intimação…"></textarea>
      <label for="triagem-data">Data de disponibilização *</label>
      <input type="date" id="triagem-data" value="${hojeISO()}">
      <label for="triagem-processo">Número do processo (CNJ)</label>
      <input type="text" id="triagem-processo" placeholder="0000000-00.0000.0.00.0000">
      <label for="triagem-cadastro">Ligada a qual processo cadastrado?</label>
      <select id="triagem-cadastro"><option value="">Sem processo ligado</option></select>
      <label for="triagem-decisao">Sua decisão (humana) *</label>
      <select id="triagem-decisao">
        ${Object.entries(ROTULOS_DESTINO)
          .map(([valor, rotulo]) => `<option value="${valor}">${esc(rotulo)}</option>`)
          .join('')}
      </select>
      <p class="apoio">Ao salvar com "Gerar prazo" ou "Gerar pauta", abrimos o
      formulário pré-preenchido para você conferir e lançar; a publicação só é
      marcada como triada depois que o prazo/pauta for salvo. "Só ciência" e
      "aguardando triagem" salvam direto na caixa de entrada.</p>
      <p class="erro" id="triagem-erro" role="alert" hidden></p>
      <div class="painel-atalhos">
        <button type="button" class="botao botao-secundario" data-acao="analisar">Analisar localmente</button>
        <button type="submit" class="botao botao-primario botao-novo" id="triagem-salvar" ${ctx.podeEscrever ? '' : 'disabled'}>
          Salvar publicação com esta decisão
        </button>
        <button type="button" class="botao botao-secundario" data-acao="limpar">Limpar</button>
      </div>
      ${ctx.podeEscrever ? '' : '<p class="apoio">Seu acesso é somente leitura: você pode analisar, mas não salvar.</p>'}
    </form>
    <div id="triagem-resultado"></div>
    <h2 class="subtitulo">Últimas triagens assistidas salvas</h2>
    <div id="triagem-recentes"><p class="carregando">Carregando…</p></div>`;

  const textoEl = container.querySelector('#triagem-texto');
  const dataEl = container.querySelector('#triagem-data');
  const processoEl = container.querySelector('#triagem-processo');
  const cadastroEl = container.querySelector('#triagem-cadastro');
  const decisaoEl = container.querySelector('#triagem-decisao');
  const erroEl = container.querySelector('#triagem-erro');
  const resultadoEl = container.querySelector('#triagem-resultado');
  const recentesEl = container.querySelector('#triagem-recentes');
  const salvarEl = container.querySelector('#triagem-salvar');

  function mostrarErro(mensagem) {
    erroEl.textContent = mensagem || '';
    erroEl.hidden = !mensagem;
  }

  function atualizarCadastros() {
    const atual = cadastroEl.value;
    cadastroEl.innerHTML =
      '<option value="">Sem processo ligado</option>' +
      [...cadastros]
        .sort((a, b) => String(a.titulo || '').localeCompare(String(b.titulo || '')))
        .map((c) => `<option value="${esc(c.id)}">${esc(rotuloCadastroOpcao(c))}</option>`)
        .join('');
    cadastroEl.value = atual;
  }

  function renderizarResultado() {
    if (!analise) {
      resultadoEl.innerHTML = '';
      return;
    }
    const linhas = [
      ['Tipo de ato sugerido', TIPOS_ATO[analise.tipoAto] || analise.tipoAto],
      [
        'Processo (CNJ)',
        analise.processo
          ? `${analise.processo}${analise.cnjValido ? ' (dígito verificador válido)' : ' (dígito verificador NÃO confere)'}`
          : 'não encontrado no texto',
      ],
      ['Disponibilização', analise.dataDisponibilizacao ? fmtData(analise.dataDisponibilizacao) : 'não identificada'],
      [
        'Audiência',
        analise.dataAudiencia
          ? `${fmtData(analise.dataAudiencia)}${analise.horaAudiencia ? ` às ${analise.horaAudiencia}` : ''}`
          : 'não identificada',
      ],
      [
        'Prazo no texto',
        analise.prazoDias
          ? `${analise.prazoDias} dia(s)${analise.contagem ? ` ${analise.contagem === 'uteis' ? 'úteis' : 'corridos'}` : ''} — conferir a contagem`
          : 'quantidade de dias não identificada',
      ],
      ['Destino sugerido', ROTULOS_DESTINO[analise.destinoSugerido] || analise.destinoSugerido],
      ['Confiança da sugestão', analise.confianca],
    ];
    resultadoEl.innerHTML = `
      <h2 class="subtitulo">Sugestão da triagem local
        ${badge(`confiança ${analise.confianca}`, 'badge-destaque')}</h2>
      <ul class="lista-simples">
        ${linhas.map(([rotulo, valor]) => `<li><strong>${esc(rotulo)}:</strong> ${esc(valor)}</li>`).join('')}
      </ul>
      <h3 class="resumo-titulo">Resumo (trechos do próprio texto)</h3>
      <p>${esc(analise.resumo || 'Sem resumo: texto curto demais.')}</p>
      <h3 class="resumo-titulo">Por que esta sugestão</h3>
      <ul class="lista-simples">
        ${analise.motivos.map((motivo) => `<li>${esc(motivo)}</li>`).join('')}
      </ul>`;
  }

  function analisar() {
    const texto = textoEl.value.trim();
    if (!texto) {
      analise = null;
      renderizarResultado();
      return null;
    }
    analise = analisarPublicacaoLocal(texto);
    // Sem ajuste manual, os campos acompanham a análise (inclusive limpando
    // valor de um texto anterior que não se aplica mais).
    if (!manual.processo) processoEl.value = analise.processo || '';
    if (!manual.data) dataEl.value = analise.dataDisponibilizacao || hojeISO();
    if (!manual.decisao) decisaoEl.value = analise.destinoSugerido;
    if (!manual.cadastro) {
      const digitos = apenasDigitos(analise.processo);
      const correspondente = digitos.length === 20
        ? cadastros.find((c) => apenasDigitos(c.identificador) === digitos)
        : null;
      cadastroEl.value = correspondente?.id || '';
    }
    renderizarResultado();
    return analise;
  }

  function renderizarRecentes() {
    const recentes = publicacoes
      .filter((pub) => pub.sugestaoTriagem)
      .sort((a, b) =>
        String(b.sugestaoTriagem.analisadoEm || b.dataDisponibilizacao || '').localeCompare(
          String(a.sugestaoTriagem.analisadoEm || a.dataDisponibilizacao || '')
        )
      )
      .slice(0, 5);
    if (recentes.length === 0) {
      recentesEl.innerHTML = estadoVazio(
        'Nenhuma triagem assistida salva ainda.',
        'Cole uma publicação acima, confira a sugestão e salve com a sua decisão.'
      );
      return;
    }
    recentesEl.innerHTML = `<ul class="lista">${recentes
      .map((pub) => {
        const sugestao = pub.sugestaoTriagem || {};
        const cadastro = cadastros.find((c) => c.id === pub.cadastroId);
        return `
        <li class="item">
          <div class="item-corpo">
            <p class="item-titulo">${esc(TIPOS_ATO[pub.tipoAto] || 'Publicação')}
              ${badge(ROTULOS_DESTINO[pub.decisaoTriagem] || pub.triagem || 'pendente', 'badge-neutra')}
            </p>
            <p class="item-meta">
              <span>Disponibilizada em ${fmtData(pub.dataDisponibilizacao)}</span>
              ${pub.processo ? `<span class="mono">${esc(pub.processo)}</span>` : ''}
              ${cadastro ? `<span>Processo: ${esc(cadastro.titulo || '')}</span>` : ''}
              <span>Sugerido: ${esc(ROTULOS_DESTINO[sugestao.destinoSugerido] || '—')}</span>
              ${sugestao.prazoDias ? `<span>Prazo no texto: ${esc(sugestao.prazoDias)} dia(s)</span>` : ''}
            </p>
            <p class="item-texto">${esc(sugestao.resumo || resumir(pub.texto, 220))}</p>
          </div>
        </li>`;
      })
      .join('')}</ul>`;
  }

  function limpar() {
    textoEl.value = '';
    processoEl.value = '';
    dataEl.value = hojeISO();
    cadastroEl.value = '';
    decisaoEl.value = 'pendente';
    manual.cadastro = manual.data = manual.processo = manual.decisao = false;
    analise = null;
    mostrarErro('');
    renderizarResultado();
    textoEl.focus();
  }

  textoEl.addEventListener('input', () => {
    clearTimeout(timerAnalise);
    timerAnalise = setTimeout(analisar, 400);
  });
  dataEl.addEventListener('change', () => { manual.data = true; });
  processoEl.addEventListener('input', () => { manual.processo = true; });
  cadastroEl.addEventListener('change', () => { manual.cadastro = true; });
  decisaoEl.addEventListener('change', () => { manual.decisao = true; });

  container.addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    if (botao.dataset.acao === 'analisar') {
      if (!textoEl.value.trim()) {
        mostrarErro('Cole o texto da publicação para analisar.');
        textoEl.focus();
        return;
      }
      mostrarErro('');
      analisar();
      toast('Análise local concluída. Confira a sugestão e a sua decisão.');
    }
    if (botao.dataset.acao === 'limpar') limpar();
  });

  container.querySelector('#triagem-form').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (salvando || !ctx.podeEscrever) return;
    const texto = textoEl.value.trim();
    if (!texto) {
      mostrarErro('Cole o texto da publicação.');
      textoEl.focus();
      return;
    }
    if (!dataEl.value) {
      mostrarErro('Informe a data de disponibilização.');
      dataEl.focus();
      return;
    }
    mostrarErro('');
    const sugestao = analisar() || analisarPublicacaoLocal(texto);
    const decisao = decisaoEl.value || 'pendente';
    const cadastroId = cadastroEl.value || '';
    const processo = processoEl.value.trim() || sugestao.processo || '';

    salvando = true;
    salvarEl.disabled = true;
    try {
      const ref = await addDoc(colecaoEmpresa(ctx.empresaId, 'publicacoes'), {
        texto,
        dataDisponibilizacao: dataEl.value,
        tipoAto: sugestao.tipoAto,
        processo,
        cadastroId,
        // "prazo"/"pauta" só viram triagem depois que o registro é lançado
        // no formulário pré-preenchido; até lá a publicação fica pendente,
        // com a decisão humana já registrada.
        triagem: decisao === 'ciencia' ? 'ciencia' : 'pendente',
        ...(decisao === 'ciencia' ? { triadaPor: ctx.perfil.uid } : {}),
        sugestaoTriagem: {
          ...sugestao,
          processo,
          analisadoEm: new Date().toISOString(),
        },
        decisaoTriagem: decisao,
        decisaoPor: ctx.perfil.uid,
        decisaoEm: new Date().toISOString(),
        criadoEm: serverTimestamp(),
        criadoPor: ctx.perfil.uid,
      });
      registrarHistorico(ctx, {
        acao: 'triou',
        entidade: 'publicacao',
        entidadeId: ref.id,
        descricao:
          `triagem assistida local · ${TIPOS_ATO[sugestao.tipoAto] || sugestao.tipoAto} · ` +
          `sugerido ${ROTULOS_DESTINO[sugestao.destinoSugerido] || sugestao.destinoSugerido} · ` +
          `decisão ${ROTULOS_DESTINO[decisao] || decisao}`,
        cadastroId,
      });

      const publicacaoRef = doc(db, 'empresas', ctx.empresaId, 'publicacoes', ref.id);
      if (decisao === 'prazo') {
        toast('Publicação salva. Confira e lance o prazo pré-preenchido.');
        ctx.navegar('prazos', {
          prefill: {
            tipo: `Prazo — ${TIPOS_ATO[sugestao.tipoAto] || 'publicação'}`,
            observacao: [
              sugestao.resumo,
              sugestao.prazoDias
                ? `Prazo identificado no texto: ${sugestao.prazoDias} dia(s)${sugestao.contagem ? ` ${sugestao.contagem === 'uteis' ? 'úteis' : 'corridos'}` : ''} (conferir a contagem).`
                : '',
            ]
              .filter(Boolean)
              .join(' '),
            cadastroId,
            calcDataBase: dataEl.value,
          },
          aoSalvar: async (prazoId) => {
            await updateDoc(publicacaoRef, {
              triagem: 'prazo',
              prazoGeradoId: prazoId,
              triadaPor: ctx.perfil.uid,
            });
            registrarHistorico(ctx, {
              acao: 'triou',
              entidade: 'publicacao',
              entidadeId: ref.id,
              descricao: 'gerou prazo a partir da triagem assistida',
              cadastroId,
            });
          },
        });
        return;
      }
      if (decisao === 'pauta') {
        toast('Publicação salva. Confira e marque a pauta pré-preenchida.');
        ctx.navegar('pautas', {
          prefill: {
            tipo: sugestao.tipoAto === 'audiencia' ? 'audiencia' : 'reuniao',
            descricao: sugestao.resumo,
            cadastroId,
            dataHora: sugestao.dataAudiencia
              ? `${sugestao.dataAudiencia}T${sugestao.horaAudiencia || '09:00'}`
              : '',
          },
          aoSalvar: async (pautaId) => {
            await updateDoc(publicacaoRef, {
              triagem: 'pauta',
              pautaGeradaId: pautaId,
              triadaPor: ctx.perfil.uid,
            });
            registrarHistorico(ctx, {
              acao: 'triou',
              entidade: 'publicacao',
              entidadeId: ref.id,
              descricao: 'gerou pauta a partir da triagem assistida',
              cadastroId,
            });
          },
        });
        return;
      }
      toast(
        decisao === 'ciencia'
          ? 'Publicação salva como só ciência.'
          : 'Publicação salva aguardando triagem em Publicações.'
      );
      limpar();
    } catch (erro) {
      console.error(erro);
      mostrarErro(erro?.message || 'Não foi possível salvar. Tente de novo.');
    } finally {
      salvando = false;
      salvarEl.disabled = !ctx.podeEscrever;
    }
  });

  const cancelar = assinarColecoes(
    ctx,
    ['cadastros', 'publicacoes'],
    (nome, itens) => {
      if (nome === 'cadastros') {
        cadastros = itens;
        atualizarCadastros();
        // Cadastro pode chegar depois da análise: tenta casar pelo CNJ.
        if (analise?.processo && !manual.cadastro && !cadastroEl.value) analisar();
      } else {
        publicacoes = itens;
      }
      renderizarRecentes();
    },
    () => {
      recentesEl.innerHTML = estadoVazio(
        'Não foi possível carregar.',
        'Recarregue a página e tente de novo.'
      );
    }
  );

  return () => {
    clearTimeout(timerAnalise);
    cancelar.forEach((fn) => fn());
  };
}

// =====================================================================

export function montarCompleto(chave) {
  return (container, ctx, params = {}) => {
    if (chave === 'portal') return montarPortal(container, ctx, params);
    if (chave === 'ia-triagem') return montarTriagem(container, ctx, params);
    const modulo = MODULOS_COMPLETO[chave];
    container.innerHTML = `
      ${cabecalhoModulo({
        titulo: modulo?.titulo || 'Plano Completo',
        apoio: modulo?.apoio || '',
        podeEscrever: false,
      })}
      ${selosPlano()}
      ${estadoVazio('Módulo não encontrado.', 'Volte ao painel e escolha um módulo do menu.')}`;
    return () => {};
  };
}
