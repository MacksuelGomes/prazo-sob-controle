// Módulo Cadastros — processos / clientes / imóveis / pacientes.
// Coleção: empresas/{empresaId}/cadastros
// Lista rica (busca, filtro por fase, ordenação) e ficha com abas internas
// (cadastro-detalhe.js), estilo Projuris.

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
  diasAte,
  rotuloDiasRestantes,
  validarCNJ,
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
import { montarDetalheCadastro } from './cadastro-detalhe.js';

const FASES_JURIDICO = [
  'Pré-processual',
  'Conhecimento',
  'Recurso',
  'Execução',
  'Cumprimento de sentença',
  'Acordo',
  'Arquivado',
  'Outro',
];

export function montarCadastros(container, ctx, params = {}) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  const juridico = ctx.empresa.segmento === 'juridico';
  let itens = [];
  let prazos = [];
  let busca = '';
  let filtroFase = 'todas';
  let ordenacao = 'prazo';
  let cancelarAtual = null;

  // ---------- Formulário rico de cadastro ----------
  function abrirFormCadastro(item = null) {
    const camposJuridico = [
      { nome: 'titulo', rotulo: 'Título / apelido do processo', valor: item?.titulo,
        obrigatorio: true, placeholder: 'Ex.: Reclamação trabalhista — Silva x Empresa X' },
      { nome: 'identificador', rotulo: 'Número CNJ', valor: item?.identificador,
        obrigatorio: true, placeholder: '0000000-00.0000.0.00.0000',
        dica: 'Validamos formato e dígito verificador do CNJ.' },
      { nome: 'cliente', rotulo: 'Cliente', valor: item?.cliente || item?.partes || '',
        placeholder: 'Quem o escritório representa' },
      { nome: 'parteContraria', rotulo: 'Parte contrária', valor: item?.parteContraria,
        placeholder: 'Quem está do outro lado' },
      { nome: 'tribunal', rotulo: 'Tribunal', valor: item?.tribunal,
        placeholder: 'Ex.: TRT da 6ª Região, TJPE, TRF5' },
      { nome: 'vara', rotulo: 'Vara / órgão julgador', valor: item?.vara,
        placeholder: 'Ex.: 3ª Vara do Trabalho de Paulista' },
      { nome: 'classe', rotulo: 'Classe processual', valor: item?.classe,
        placeholder: 'Ex.: Reclamação Trabalhista, Execução Fiscal' },
      { nome: 'assunto', rotulo: 'Assunto', valor: item?.assunto,
        placeholder: 'Ex.: verbas rescisórias, horas extras' },
      { nome: 'fase', rotulo: 'Fase', tipo: 'select', valor: item?.fase || 'Conhecimento',
        opcoes: [...new Set([...FASES_JURIDICO, item?.fase].filter(Boolean))]
          .map((fase) => ({ valor: fase, rotulo: fase })) },
      { nome: 'dataDistribuicao', rotulo: 'Data de distribuição', tipo: 'date',
        valor: item?.dataDistribuicao },
      { nome: 'valorCausa', rotulo: 'Valor da causa (R$)', tipo: 'number',
        valor: item?.valorCausa ?? '', min: 0, passo: '0.01', placeholder: '0,00' },
      { nome: 'proximoAto', rotulo: 'Próximo ato', valor: item?.proximoAto,
        placeholder: 'O que precisa acontecer em seguida' },
      { nome: 'responsavelUid', rotulo: 'Responsável', tipo: 'select',
        valor: item?.responsavelUid || ctx.perfil.uid,
        opcoes: opcoesResponsavel(ctx.membros) },
      { nome: 'observacoes', rotulo: 'Observações', tipo: 'textarea', linhas: 3,
        valor: item?.observacoes, placeholder: 'Anotações internas sobre o processo' },
    ];

    const camposOutros = [
      { nome: 'titulo', rotulo: 'Título', valor: item?.titulo, obrigatorio: true,
        placeholder: 'Nome ou descrição curta' },
      { nome: 'identificador', rotulo: rotulos.identificador, valor: item?.identificador },
      { nome: 'contatoPrincipal', rotulo: 'Contato principal', valor: item?.contatoPrincipal,
        placeholder: 'Nome, telefone ou e-mail de quem responde' },
      { nome: 'partes', rotulo: 'Envolvidos', valor: item?.partes,
        placeholder: 'Pessoas ou empresas envolvidas' },
      { nome: 'fase', rotulo: 'Fase / situação', valor: item?.fase,
        placeholder: 'Situação atual' },
      { nome: 'proximoAto', rotulo: 'Próximo ato', valor: item?.proximoAto,
        placeholder: 'O que precisa acontecer em seguida' },
      { nome: 'responsavelUid', rotulo: 'Responsável', tipo: 'select',
        valor: item?.responsavelUid || ctx.perfil.uid,
        opcoes: opcoesResponsavel(ctx.membros) },
      { nome: 'observacoes', rotulo: 'Observações', tipo: 'textarea', linhas: 3,
        valor: item?.observacoes },
    ];

    abrirFormulario({
      titulo: item ? `Editar ${rotulos.singular}` : `Novo ${rotulos.singular}`,
      textoSalvar: item ? 'Salvar alterações' : 'Cadastrar',
      campos: juridico ? camposJuridico : camposOutros,
      aoSalvar: async (valores) => {
        const dados = { ...valores, tipo: ctx.empresa.segmento };
        if (juridico) {
          const validacao = validarCNJ(valores.identificador);
          if (!validacao.valido) throw new Error(validacao.erro);
          dados.identificador = validacao.formatado;
          dados.valorCausa = valores.valorCausa === '' ? '' : Number(valores.valorCausa);
          // Compatibilidade: listas e buscas antigas leem `partes`.
          dados.partes = [valores.cliente, valores.parteContraria].filter(Boolean).join(' x ');
        }
        dados.atualizadoEm = serverTimestamp();
        if (item) {
          await updateDoc(doc(db, 'empresas', ctx.empresaId, 'cadastros', item.id), dados);
          registrarHistorico(ctx, { acao: 'atualizou', entidade: 'cadastro', entidadeId: item.id, descricao: dados.titulo, cadastroId: item.id });
          toast('Cadastro atualizado.');
        } else {
          const ref = await addDoc(colecaoEmpresa(ctx.empresaId, 'cadastros'), {
            ...dados,
            criadoEm: serverTimestamp(),
          });
          registrarHistorico(ctx, { acao: 'criou', entidade: 'cadastro', entidadeId: ref.id, descricao: dados.titulo, cadastroId: ref.id });
          toast('Cadastro criado.');
        }
      },
    });
  }

  // ---------- Lista ----------
  function proximoPrazo(cadastroId) {
    return prazos
      .filter((p) => p.cadastroId === cadastroId && p.status !== 'concluido')
      .sort((a, b) => String(a.dataFatal || '').localeCompare(String(b.dataFatal || '')))[0];
  }

  function montarLista() {
    container.innerHTML = `
      ${cabecalhoModulo({
        titulo: rotulos.plural,
        apoio: juridico
          ? 'Clique num processo para abrir a ficha completa: prazos, pautas, publicações, documentos e histórico.'
          : 'Clique num cadastro para abrir a ficha completa: prazos, pautas, documentos e histórico.',
        rotuloNovo: `Novo ${rotulos.singular}`,
        podeEscrever: ctx.podeEscrever,
      })}
      <div class="toolbar">
        <input type="search" id="cadastros-busca" placeholder="Buscar por título, identificador, partes ou fase…" aria-label="Buscar">
        <label class="toolbar-rotulo" for="cadastros-fase">Fase</label>
        <select id="cadastros-fase"><option value="todas">Todas</option></select>
        <label class="toolbar-rotulo" for="cadastros-ordem">Ordenar</label>
        <select id="cadastros-ordem">
          <option value="prazo">Próximo prazo fatal</option>
          <option value="recentes">Mais recentes</option>
          <option value="titulo">Título</option>
        </select>
      </div>
      <div id="cadastros-lista"><p class="carregando">Carregando…</p></div>`;

    const listaEl = container.querySelector('#cadastros-lista');
    const faseEl = container.querySelector('#cadastros-fase');
    container.querySelector('#cadastros-busca').value = busca;
    container.querySelector('#cadastros-ordem').value = ordenacao;

    function atualizarOpcoesFase() {
      const fases = [...new Set(itens.map((i) => i.fase).filter(Boolean))].sort();
      faseEl.innerHTML =
        '<option value="todas">Todas</option>' +
        fases.map((fase) => `<option value="${esc(fase)}">${esc(fase)}</option>`).join('');
      faseEl.value = fases.includes(filtroFase) ? filtroFase : 'todas';
      filtroFase = faseEl.value;
    }

    function filtrados() {
      const termo = busca.trim().toLowerCase();
      let base = itens.filter((item) => filtroFase === 'todas' || item.fase === filtroFase);
      if (termo) {
        base = base.filter((item) =>
          [item.titulo, item.identificador, item.partes, item.cliente, item.parteContraria,
           item.fase, item.tribunal, item.vara, item.classe, item.assunto, item.proximoAto]
            .join(' ')
            .toLowerCase()
            .includes(termo)
        );
      }
      const tempo = (item) =>
        item.criadoEm?.toMillis ? item.criadoEm.toMillis() : 0;
      if (ordenacao === 'titulo') {
        base.sort((a, b) => (a.titulo || '').localeCompare(b.titulo || ''));
      } else if (ordenacao === 'recentes') {
        base.sort((a, b) => tempo(b) - tempo(a));
      } else {
        base.sort((a, b) => {
          const pa = proximoPrazo(a.id)?.dataFatal || '9999-12-31';
          const pb = proximoPrazo(b.id)?.dataFatal || '9999-12-31';
          return pa.localeCompare(pb) || (a.titulo || '').localeCompare(b.titulo || '');
        });
      }
      return base;
    }

    function renderizar() {
      atualizarOpcoesFase();
      const visiveis = filtrados();
      if (itens.length === 0) {
        listaEl.innerHTML = estadoVazio(
          `Nenhum ${rotulos.singular} ainda.`,
          ctx.podeEscrever
            ? `Use o botão "Novo ${rotulos.singular}" para cadastrar o primeiro.`
            : 'Quando a equipe cadastrar, aparece aqui.'
        );
        return;
      }
      if (visiveis.length === 0) {
        listaEl.innerHTML = estadoVazio('Nada encontrado.', 'Ajuste a busca ou o filtro de fase.');
        return;
      }
      listaEl.innerHTML = `<ul class="lista">${visiveis
        .map((item) => {
          const prazo = proximoPrazo(item.id);
          const dias = prazo ? diasAte(prazo.dataFatal) : null;
          const urgencia = !prazo ? '' : dias < 0 ? 'urgencia-vencido' : dias <= 1 ? 'urgencia-proximo' : '';
          const partes = juridico
            ? [item.cliente || item.partes, item.parteContraria].filter(Boolean).join(' x ')
            : item.partes;
          return `
          <li class="item item-clicavel ${urgencia}" data-id="${esc(item.id)}" tabindex="0"
              role="button" aria-label="Abrir ficha de ${esc(item.titulo || rotulos.singular)}">
            <div class="item-corpo">
              <p class="item-titulo">${esc(item.titulo || '(sem título)')}
                ${item.fase ? badge(item.fase, 'badge-neutra') : ''}
              </p>
              <p class="item-meta">
                ${item.identificador ? `<span class="mono">${esc(item.identificador)}</span>` : ''}
                ${partes ? `<span>${esc(partes)}</span>` : ''}
                ${juridico && item.vara ? `<span>${esc(item.vara)}</span>` : ''}
              </p>
              <p class="item-meta">
                ${prazo
                  ? `<span>Próximo prazo fatal: <strong>${fmtData(prazo.dataFatal)}</strong> (${esc(rotuloDiasRestantes(prazo.dataFatal))})</span>`
                  : '<span>Sem prazo aberto</span>'}
                ${item.proximoAto ? `<span>Próximo ato: ${esc(item.proximoAto)}</span>` : ''}
                <span>Responsável: ${esc(nomeMembro(ctx.membros, item.responsavelUid))}</span>
              </p>
            </div>
            ${ctx.podeEscrever ? `
            <div class="item-acoes">
              <button type="button" class="botao-mini" data-acao="editar">Editar</button>
              <button type="button" class="botao-mini botao-mini-perigo" data-acao="excluir">Excluir</button>
            </div>` : ''}
          </li>`;
        })
        .join('')}</ul>`;
    }

    container.querySelector('#cadastros-busca').addEventListener('input', (evento) => {
      busca = evento.target.value;
      renderizar();
    });
    faseEl.addEventListener('change', (evento) => {
      filtroFase = evento.target.value;
      renderizar();
    });
    container.querySelector('#cadastros-ordem').addEventListener('change', (evento) => {
      ordenacao = evento.target.value;
      renderizar();
    });

    const aoClicar = async (evento) => {
      const botao = evento.target.closest('[data-acao]');
      const linha = evento.target.closest('.item[data-id]');
      if (botao?.dataset.acao === 'novo') {
        abrirFormCadastro();
        return;
      }
      if (!linha) return;
      const item = itens.find((i) => i.id === linha.dataset.id);
      if (!item) return;
      if (botao?.dataset.acao === 'editar') {
        abrirFormCadastro(item);
        return;
      }
      if (botao?.dataset.acao === 'excluir') {
        const ok = await confirmar({
          titulo: `Excluir ${rotulos.singular}?`,
          texto: `"${item.titulo || 'Este cadastro'}" será excluído. Prazos, pautas e documentos ligados a ele continuam existindo, sem o vínculo.`,
          textoConfirmar: 'Excluir',
        });
        if (!ok) return;
        await deleteDoc(doc(db, 'empresas', ctx.empresaId, 'cadastros', item.id));
        registrarHistorico(ctx, { acao: 'excluiu', entidade: 'cadastro', entidadeId: item.id, descricao: item.titulo || '', cadastroId: item.id });
        toast('Cadastro excluído.');
        return;
      }
      abrirDetalhe(item.id);
    };
    const aoTeclar = (evento) => {
      if (evento.key !== 'Enter' && evento.key !== ' ') return;
      const linha = evento.target.closest?.('.item[data-id]');
      if (linha && evento.target === linha) {
        evento.preventDefault();
        abrirDetalhe(linha.dataset.id);
      }
    };
    container.addEventListener('click', aoClicar);
    container.addEventListener('keydown', aoTeclar);

    const cancelarCadastros = onSnapshot(
      colecaoEmpresa(ctx.empresaId, 'cadastros'),
      (snap) => {
        itens = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderizar();
      },
      (erro) => {
        console.error(erro);
        listaEl.innerHTML = estadoVazio('Não foi possível carregar.', 'Recarregue a página e tente de novo.');
      }
    );
    const cancelarPrazos = onSnapshot(
      colecaoEmpresa(ctx.empresaId, 'prazos'),
      (snap) => {
        prazos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderizar();
      },
      (erro) => console.error(erro)
    );

    return () => {
      container.removeEventListener('click', aoClicar);
      container.removeEventListener('keydown', aoTeclar);
      cancelarCadastros();
      cancelarPrazos();
    };
  }

  function trocarVista(montar) {
    if (cancelarAtual) {
      try { cancelarAtual(); } catch (erro) { console.warn(erro); }
      cancelarAtual = null;
    }
    container.innerHTML = '';
    cancelarAtual = montar() || null;
  }

  function abrirDetalhe(cadastroId) {
    trocarVista(() =>
      montarDetalheCadastro(container, ctx, cadastroId, {
        aoVoltar: () => trocarVista(montarLista),
        abrirFormCadastro,
      })
    );
    window.scrollTo({ top: 0 });
  }

  if (params.cadastroId) abrirDetalhe(params.cadastroId);
  else trocarVista(montarLista);

  return () => {
    if (cancelarAtual) cancelarAtual();
  };
}
