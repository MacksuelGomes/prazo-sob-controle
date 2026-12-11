// Módulo Cadastros — processos / clientes / imóveis / pacientes.
// Coleção: empresas/{empresaId}/cadastros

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
  validarCNJ,
  abrirFormulario,
  confirmar,
  toast,
  estadoVazio,
  opcoesResponsavel,
  nomeMembro,
  cabecalhoModulo,
  registrarHistorico,
} from './ui.js';

export function montarCadastros(container, ctx) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  const juridico = ctx.empresa.segmento === 'juridico';
  let itens = [];
  let busca = '';

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: rotulos.plural,
      apoio: juridico
        ? 'A base de tudo: prazo, pauta e publicação nascem ligados a um processo.'
        : 'A base de tudo: prazos, pautas e documentos nascem ligados a um cadastro.',
      rotuloNovo: `Novo ${rotulos.singular}`,
      podeEscrever: ctx.podeEscrever,
    })}
    <div class="toolbar">
      <input type="search" id="cadastros-busca" placeholder="Buscar por título, identificador, partes ou fase…" aria-label="Buscar">
    </div>
    <div id="cadastros-lista"><p class="carregando">Carregando…</p></div>`;

  const listaEl = container.querySelector('#cadastros-lista');

  function filtrados() {
    const termo = busca.trim().toLowerCase();
    const base = [...itens].sort((a, b) =>
      (a.titulo || '').localeCompare(b.titulo || '')
    );
    if (!termo) return base;
    return base.filter((item) =>
      [item.titulo, item.identificador, item.partes, item.fase, item.proximoAto]
        .join(' ')
        .toLowerCase()
        .includes(termo)
    );
  }

  function renderizar() {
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
      listaEl.innerHTML = estadoVazio('Nada encontrado.', 'Ajuste a busca e tente de novo.');
      return;
    }
    listaEl.innerHTML = `<ul class="lista">${visiveis
      .map(
        (item) => `
        <li class="item" data-id="${esc(item.id)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(item.titulo || '(sem título)')}</p>
            <p class="item-meta">
              ${item.identificador ? `<span class="mono">${esc(item.identificador)}</span>` : ''}
              ${item.partes ? `<span>${esc(item.partes)}</span>` : ''}
              ${item.fase ? `<span>Fase: ${esc(item.fase)}</span>` : ''}
            </p>
            <p class="item-meta">
              ${item.proximoAto ? `<span>Próximo ato: ${esc(item.proximoAto)}</span>` : '<span class="alerta-texto">Sem próximo ato</span>'}
              <span>Responsável: ${esc(nomeMembro(ctx.membros, item.responsavelUid))}</span>
            </p>
          </div>
          ${ctx.podeEscrever ? `
          <div class="item-acoes">
            <button type="button" class="botao-mini" data-acao="editar">Editar</button>
            <button type="button" class="botao-mini botao-mini-perigo" data-acao="excluir">Excluir</button>
          </div>` : ''}
        </li>`
      )
      .join('')}</ul>`;
  }

  function abrirForm(item = null) {
    abrirFormulario({
      titulo: item ? `Editar ${rotulos.singular}` : `Novo ${rotulos.singular}`,
      textoSalvar: item ? 'Salvar alterações' : 'Cadastrar',
      campos: [
        { nome: 'titulo', rotulo: 'Título', valor: item?.titulo, obrigatorio: true,
          placeholder: juridico ? 'Ex.: Reclamação trabalhista — Silva x Empresa X' : 'Nome ou descrição curta' },
        { nome: 'identificador', rotulo: rotulos.identificador, valor: item?.identificador,
          obrigatorio: juridico,
          placeholder: juridico ? '0000000-00.0000.0.00.0000' : '',
          dica: juridico ? 'Validamos formato e dígito verificador do CNJ.' : '' },
        { nome: 'partes', rotulo: juridico ? 'Partes' : 'Envolvidos', valor: item?.partes,
          placeholder: juridico ? 'Cliente x parte contrária' : 'Pessoas ou empresas envolvidas' },
        { nome: 'fase', rotulo: 'Fase / situação', valor: item?.fase,
          placeholder: juridico ? 'Ex.: conhecimento, execução, recurso' : 'Situação atual' },
        { nome: 'proximoAto', rotulo: 'Próximo ato', valor: item?.proximoAto,
          placeholder: 'O que precisa acontecer em seguida' },
        { nome: 'responsavelUid', rotulo: 'Responsável', tipo: 'select',
          valor: item?.responsavelUid || ctx.perfil.uid,
          opcoes: opcoesResponsavel(ctx.membros) },
      ],
      aoSalvar: async (valores) => {
        if (juridico) {
          const validacao = validarCNJ(valores.identificador);
          if (!validacao.valido) throw new Error(validacao.erro);
          valores.identificador = validacao.formatado;
        }
        const dados = { ...valores, tipo: ctx.empresa.segmento };
        if (item) {
          await updateDoc(doc(db, 'empresas', ctx.empresaId, 'cadastros', item.id), dados);
          registrarHistorico(ctx, { acao: 'atualizou', entidade: 'cadastro', entidadeId: item.id, descricao: dados.titulo });
          toast('Cadastro atualizado.');
        } else {
          const ref = await addDoc(colecaoEmpresa(ctx.empresaId, 'cadastros'), {
            ...dados,
            criadoEm: serverTimestamp(),
          });
          registrarHistorico(ctx, { acao: 'criou', entidade: 'cadastro', entidadeId: ref.id, descricao: dados.titulo });
          toast('Cadastro criado.');
        }
      },
    });
  }

  container.querySelector('#cadastros-busca').addEventListener('input', (evento) => {
    busca = evento.target.value;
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
    const item = itens.find((i) => i.id === id);
    if (!item) return;
    if (acao === 'editar') abrirForm(item);
    if (acao === 'excluir') {
      const ok = await confirmar({
        titulo: `Excluir ${rotulos.singular}?`,
        texto: `"${item.titulo || 'Este cadastro'}" será excluído. Prazos e pautas ligados a ele continuam existindo, sem o vínculo.`,
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      await deleteDoc(doc(db, 'empresas', ctx.empresaId, 'cadastros', item.id));
      registrarHistorico(ctx, { acao: 'excluiu', entidade: 'cadastro', entidadeId: item.id, descricao: item.titulo || '' });
      toast('Cadastro excluído.');
    }
  });

  const cancelar = onSnapshot(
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

  return cancelar;
}
