// Módulo Documentos — validade e alerta de vencimento.
// Coleção: empresas/{empresaId}/documentos
// Sem upload ainda (Storage entra depois); arquivoUrl é link opcional.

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
  abrirFormulario,
  confirmar,
  toast,
  estadoVazio,
  badge,
  opcoesResponsavel,
  nomeMembro,
  cabecalhoModulo,
  cabecalhoEmbutido,
  registrarHistorico,
} from './ui.js';

function classeValidade(documento) {
  const dias = diasAte(documento.validade);
  if (dias === null) return '';
  if (dias < 0) return 'urgencia-vencido';
  if (dias <= 30) return 'urgencia-proximo';
  return 'urgencia-ok';
}

export function montarDocumentos(container, ctx, params = {}) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  let documentos = [];
  let cadastros = [];

  const embutido = Boolean(params.cadastroId);
  container.innerHTML = `
    ${embutido
      ? cabecalhoEmbutido({ titulo: 'Documentos', rotuloNovo: 'Novo documento', podeEscrever: ctx.podeEscrever })
      : cabecalhoModulo({
          titulo: 'Documentos',
          apoio: 'Procurações, certidões, alvarás e o que mais tiver validade. Vencendo em 30 dias aparece em destaque.',
          rotuloNovo: 'Novo documento',
          podeEscrever: ctx.podeEscrever,
        })}
    <div id="documentos-lista"><p class="carregando">Carregando…</p></div>`;

  const listaEl = container.querySelector('#documentos-lista');

  function tituloCadastro(cadastroId) {
    if (!cadastroId) return '';
    return cadastros.find((c) => c.id === cadastroId)?.titulo || '(cadastro excluído)';
  }

  function renderizar() {
    const base = embutido ? documentos.filter((d) => d.cadastroId === params.cadastroId) : documentos;
    if (base.length === 0) {
      listaEl.innerHTML = estadoVazio(
        'Nenhum documento ainda.',
        ctx.podeEscrever
          ? embutido ? 'Nenhum documento ligado a este cadastro ainda.' : 'Cadastre o primeiro documento com validade para nunca ser pego de surpresa.'
          : 'Quando a equipe cadastrar documentos, eles aparecem aqui.'
      );
      return;
    }
    const ordenados = [...base].sort((a, b) =>
      String(a.validade || '9999').localeCompare(String(b.validade || '9999'))
    );
    listaEl.innerHTML = `<ul class="lista">${ordenados
      .map((documento) => {
        const dias = diasAte(documento.validade);
        const selo =
          dias === null
            ? ''
            : dias < 0
              ? badge('vencido', 'badge-status-pendente')
              : dias <= 30
                ? badge('vencendo', 'badge-destaque')
                : badge('em dia', 'badge-neutra');
        return `
        <li class="item ${classeValidade(documento)}" data-id="${esc(documento.id)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(documento.nome || 'Documento')} ${selo}</p>
            <p class="item-meta">
              <span>Validade: <strong>${fmtData(documento.validade)}</strong>${documento.validade ? ` (${esc(rotuloDiasRestantes(documento.validade))})` : ''}</span>
              ${documento.cadastroId ? `<span>${esc(rotulos.singular)}: ${esc(tituloCadastro(documento.cadastroId))}</span>` : ''}
              <span>Responsável: ${esc(nomeMembro(ctx.membros, documento.responsavelUid))}</span>
            </p>
            ${documento.arquivoUrl ? `<p class="item-meta"><a href="${esc(documento.arquivoUrl)}" target="_blank" rel="noopener">Abrir arquivo</a></p>` : ''}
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

  function abrirForm(documento = null, prefill = {}) {
    abrirFormulario({
      titulo: documento ? 'Editar documento' : 'Novo documento',
      textoSalvar: documento ? 'Salvar alterações' : 'Cadastrar',
      campos: [
        { nome: 'nome', rotulo: 'Nome do documento', valor: documento?.nome,
          obrigatorio: true, placeholder: 'Ex.: CND federal, procuração, alvará sanitário' },
        { nome: 'validade', rotulo: 'Validade', tipo: 'date', valor: documento?.validade,
          obrigatorio: true },
        { nome: 'cadastroId', rotulo: `Ligado a qual ${rotulos.singular}? (opcional)`,
          tipo: 'select', valor: documento?.cadastroId || prefill.cadastroId || '',
          opcoes: [
            { valor: '', rotulo: `Sem ${rotulos.singular} ligado` },
            ...cadastros.map((c) => ({ valor: c.id, rotulo: c.titulo || c.identificador || c.id })),
          ] },
        { nome: 'responsavelUid', rotulo: 'Responsável', tipo: 'select',
          valor: documento?.responsavelUid || ctx.perfil.uid,
          opcoes: opcoesResponsavel(ctx.membros) },
        { nome: 'arquivoUrl', rotulo: 'Link do arquivo (opcional)', tipo: 'url',
          valor: documento?.arquivoUrl, placeholder: 'https://…',
          dica: 'Upload direto entra depois; por enquanto, cole o link do Drive.' },
      ],
      aoSalvar: async (valores) => {
        if (documento) {
          await updateDoc(doc(db, 'empresas', ctx.empresaId, 'documentos', documento.id), valores);
          registrarHistorico(ctx, { acao: 'atualizou', entidade: 'documento', entidadeId: documento.id, descricao: valores.nome, cadastroId: valores.cadastroId || '' });
          toast('Documento atualizado.');
        } else {
          const ref = await addDoc(colecaoEmpresa(ctx.empresaId, 'documentos'), {
            ...valores,
            criadoEm: serverTimestamp(),
            criadoPor: ctx.perfil.uid,
          });
          registrarHistorico(ctx, { acao: 'criou', entidade: 'documento', entidadeId: ref.id, descricao: valores.nome, cadastroId: valores.cadastroId || '' });
          toast('Documento cadastrado.');
        }
      },
    });
  }

  container.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    if (acao === 'novo') {
      abrirForm(null, embutido ? { cadastroId: params.cadastroId } : {});
      return;
    }
    const id = botao.closest('.item')?.dataset.id;
    const documento = documentos.find((d) => d.id === id);
    if (!documento) return;
    if (acao === 'editar') abrirForm(documento);
    if (acao === 'excluir') {
      const ok = await confirmar({
        titulo: 'Excluir documento?',
        texto: `"${documento.nome || 'Este documento'}" sai do controle de validades.`,
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      await deleteDoc(doc(db, 'empresas', ctx.empresaId, 'documentos', documento.id));
      registrarHistorico(ctx, { acao: 'excluiu', entidade: 'documento', entidadeId: documento.id, descricao: documento.nome || '', cadastroId: documento.cadastroId || '' });
      toast('Documento excluído.');
    }
  });

  const cancelarDocumentos = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'documentos'),
    (snap) => {
      documentos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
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
    cancelarDocumentos();
    cancelarCadastros();
  };
}
