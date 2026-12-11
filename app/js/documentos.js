// Módulo Documentos — validade, alerta de vencimento e arquivo anexo.
// Coleção: empresas/{empresaId}/documentos
// O arquivo anexo fica guardado no cofre de documentos (Supabase
// Storage, bucket privado): {empresaId}/{docId}/{arquivo} — ver
// documentos-storage.js. arquivoUrl segue aceitando link externo
// (Drive etc.) como alternativa, sem arquivo guardado.

import {
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { uploadArquivo, baixarArquivo, excluirArquivo } from './documentos-storage.js';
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
  fmtTamanho,
} from './ui.js';

function classeValidade(documento) {
  const dias = diasAte(documento.validade);
  if (dias === null) return '';
  if (dias < 0) return 'urgencia-vencido';
  if (dias <= 30) return 'urgencia-proximo';
  return 'urgencia-ok';
}

// Sobe o arquivo para o cofre e devolve os campos do anexo.
// arquivoUrl vai vazio: com arquivo guardado, o link externo sai.
// Falha vira Error com mensagem clara (documentos-storage.js) e
// nada é salvo fingindo sucesso.
async function enviarArquivo(empresaId, documentoId, arquivo) {
  const arquivoCaminho = await uploadArquivo(empresaId, documentoId, arquivo);
  return {
    arquivoUrl: '',
    arquivoNome: arquivo.name,
    arquivoTamanho: arquivo.size,
    arquivoCaminho,
  };
}

// Anexo guardado no cofre atual. Registros antigos podem ter
// arquivoCaminho no formato anterior (empresas/...) com arquivoUrl
// de download: esses seguem abrindo pelo link, sem quebrar.
function temArquivoGuardado(documento) {
  return Boolean(
    documento?.arquivoCaminho && !documento.arquivoCaminho.startsWith('empresas/')
  );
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
            ${temArquivoGuardado(documento)
              ? `<p class="item-meta"><button type="button" class="botao-mini" data-acao="abrir-arquivo">Abrir arquivo${documento.arquivoNome ? `: ${esc(documento.arquivoNome)}` : ''}</button>${documento.arquivoTamanho ? `<span>${esc(fmtTamanho(documento.arquivoTamanho))}</span>` : ''}</p>`
              : documento.arquivoUrl
                ? `<p class="item-meta"><a href="${esc(documento.arquivoUrl)}" target="_blank" rel="noopener">Abrir arquivo${documento.arquivoNome ? `: ${esc(documento.arquivoNome)}` : ''}</a>${documento.arquivoTamanho ? `<span>${esc(fmtTamanho(documento.arquivoTamanho))}</span>` : ''}</p>`
                : ''}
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
        { nome: 'arquivo', rotulo: documento?.arquivoNome
            ? `Trocar arquivo (atual: ${documento.arquivoNome})`
            : 'Arquivo anexo (opcional)',
          tipo: 'arquivo',
          dica: 'Fica guardado no ambiente da empresa, junto do documento.' },
        { nome: 'arquivoUrl', rotulo: 'Ou link do arquivo (opcional)', tipo: 'url',
          valor: temArquivoGuardado(documento) ? '' : documento?.arquivoUrl, placeholder: 'https://…',
          dica: 'Link do Drive etc. Se anexar arquivo, o anexo manda.' },
      ],
      aoSalvar: async (valores) => {
        const { arquivo, ...campos } = valores;
        const documentoId = documento?.id || doc(colecaoEmpresa(ctx.empresaId, 'documentos')).id;
        let dadosArquivo = {};
        if (arquivo) {
          // Upload primeiro: se falhar, nada é salvo fingindo sucesso.
          dadosArquivo = await enviarArquivo(ctx.empresaId, documentoId, arquivo);
        } else if (documento?.arquivoCaminho && !campos.arquivoUrl) {
          // Sem arquivo novo e sem link: mantém o anexo atual.
          dadosArquivo = {
            arquivoUrl: temArquivoGuardado(documento) ? '' : documento.arquivoUrl || '',
            arquivoNome: documento.arquivoNome || '',
            arquivoTamanho: documento.arquivoTamanho || 0,
            arquivoCaminho: documento.arquivoCaminho,
          };
        } else if (documento?.arquivoCaminho && campos.arquivoUrl) {
          // Link no lugar do anexo: limpa os campos do arquivo guardado.
          dadosArquivo = { arquivoNome: '', arquivoTamanho: 0, arquivoCaminho: '' };
        }
        const caminhoAntigo = temArquivoGuardado(documento) ? documento.arquivoCaminho : '';
        const dados = { ...campos, ...dadosArquivo, atualizadoEm: serverTimestamp() };
        if (documento) {
          await updateDoc(doc(db, 'empresas', ctx.empresaId, 'documentos', documento.id), dados);
          registrarHistorico(ctx, { acao: 'atualizou', entidade: 'documento', entidadeId: documento.id, descricao: valores.nome, cadastroId: valores.cadastroId || '' });
          toast(arquivo ? 'Documento atualizado com o arquivo.' : 'Documento atualizado.');
        } else {
          await setDoc(doc(db, 'empresas', ctx.empresaId, 'documentos', documentoId), {
            ...dados,
            criadoEm: serverTimestamp(),
            criadoPor: ctx.perfil.uid,
          });
          registrarHistorico(ctx, { acao: 'criou', entidade: 'documento', entidadeId: documentoId, descricao: valores.nome, cadastroId: valores.cadastroId || '' });
          toast(arquivo ? 'Documento cadastrado com o arquivo.' : 'Documento cadastrado.');
        }
        if (caminhoAntigo && caminhoAntigo !== dados.arquivoCaminho) {
          // Anexo trocado ou substituído por link: remove o antigo
          // do cofre (best-effort, o registro já foi salvo).
          excluirArquivo(caminhoAntigo)
            .catch((erro) => console.warn('Arquivo antigo não removido do cofre:', erro?.message));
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
    if (acao === 'abrir-arquivo') {
      const rotuloOriginal = botao.textContent;
      botao.disabled = true;
      botao.textContent = 'Baixando…';
      try {
        await baixarArquivo(documento.arquivoCaminho, documento.arquivoNome);
      } catch (erro) {
        toast(erro?.message || 'Não foi possível baixar o arquivo.', 'erro');
      } finally {
        botao.disabled = false;
        botao.textContent = rotuloOriginal;
      }
      return;
    }
    if (acao === 'editar') abrirForm(documento);
    if (acao === 'excluir') {
      const ok = await confirmar({
        titulo: 'Excluir documento?',
        texto: `"${documento.nome || 'Este documento'}" sai do controle de validades.`,
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      await deleteDoc(doc(db, 'empresas', ctx.empresaId, 'documentos', documento.id));
      if (temArquivoGuardado(documento)) {
        // Best-effort: o registro já saiu; arquivo órfão não bloqueia.
        excluirArquivo(documento.arquivoCaminho)
          .catch((erro) => console.warn('Arquivo não removido do cofre:', erro?.message));
      }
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
