// Módulo Publicações (jurídico) — caixa de entrada e triagem.
// Coleção: empresas/{empresaId}/publicacoes
// A captura automática dos tribunais não faz parte da v1; a publicação é
// colada aqui e triada por gente. IA de triagem é da versão Completo.

import {
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  hojeISO,
  resumir,
  abrirFormulario,
  confirmar,
  toast,
  estadoVazio,
  badge,
  cabecalhoModulo,
  registrarHistorico,
} from './ui.js';

const TIPOS_ATO = {
  intimacao: 'Intimação',
  citacao: 'Citação',
  audiencia: 'Audiência designada',
  decisao: 'Decisão',
  despacho: 'Despacho',
  outro: 'Outro ato',
};

const ROTULOS_TRIAGEM = {
  pendente: 'Aguardando triagem',
  prazo: 'Gerou prazo',
  pauta: 'Gerou pauta',
  ciencia: 'Só ciência',
};

export function montarPublicacoes(container, ctx) {
  let publicacoes = [];

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Publicações',
      apoio: 'Cole as publicações do dia e trie uma a uma: gera prazo, gera pauta ou é só ciência. Nenhuma triada fica sem destino.',
      rotuloNovo: 'Nova publicação',
      podeEscrever: ctx.podeEscrever,
    })}
    <div class="aviso aviso-ia">
      <strong>IA de triagem entra na versão Completo.</strong>
      Por enquanto a classificação é sua — e a data fatal continua sendo
      definida e conferida por gente, com ou sem IA.
    </div>
    <div id="publicacoes-lista"><p class="carregando">Carregando…</p></div>`;

  const listaEl = container.querySelector('#publicacoes-lista');

  function renderizar() {
    if (publicacoes.length === 0) {
      listaEl.innerHTML = estadoVazio(
        'Caixa de entrada vazia.',
        ctx.podeEscrever
          ? 'Cole a primeira publicação do Diário ou do e-mail de intimação.'
          : 'Quando a equipe colar publicações, elas aparecem aqui.'
      );
      return;
    }
    const ordenadas = [...publicacoes].sort((a, b) => {
      const pendenteA = (a.triagem || 'pendente') === 'pendente' ? 0 : 1;
      const pendenteB = (b.triagem || 'pendente') === 'pendente' ? 0 : 1;
      if (pendenteA !== pendenteB) return pendenteA - pendenteB;
      return String(b.dataDisponibilizacao || '').localeCompare(
        String(a.dataDisponibilizacao || '')
      );
    });

    listaEl.innerHTML = `<ul class="lista">${ordenadas
      .map((pub) => {
        const triagem = pub.triagem || 'pendente';
        return `
        <li class="item ${triagem === 'pendente' ? 'urgencia-proximo' : ''}" data-id="${esc(pub.id)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(TIPOS_ATO[pub.tipoAto] || 'Publicação')}
              ${badge(ROTULOS_TRIAGEM[triagem] || triagem, `badge-triagem-${triagem}`)}
            </p>
            <p class="item-meta">
              <span>Disponibilizada em ${fmtData(pub.dataDisponibilizacao)}</span>
              ${pub.processo ? `<span class="mono">${esc(pub.processo)}</span>` : ''}
            </p>
            <p class="item-texto">${esc(resumir(pub.texto, 280))}</p>
          </div>
          ${ctx.podeEscrever ? `
          <div class="item-acoes">
            ${triagem === 'pendente' ? `
              <button type="button" class="botao-mini botao-mini-destaque" data-acao="gerar-prazo">Gerar prazo</button>
              <button type="button" class="botao-mini botao-mini-destaque" data-acao="gerar-pauta">Gerar pauta</button>
              <button type="button" class="botao-mini" data-acao="ciencia">Só ciência</button>` : ''}
            <button type="button" class="botao-mini botao-mini-perigo" data-acao="excluir">Excluir</button>
          </div>` : ''}
        </li>`;
      })
      .join('')}</ul>`;
  }

  function abrirForm() {
    abrirFormulario({
      titulo: 'Nova publicação',
      textoSalvar: 'Colar na caixa de entrada',
      campos: [
        { nome: 'texto', rotulo: 'Texto da publicação', tipo: 'textarea', linhas: 7,
          obrigatorio: true, placeholder: 'Cole aqui o teor da publicação…' },
        { nome: 'dataDisponibilizacao', rotulo: 'Data de disponibilização', tipo: 'date',
          valor: hojeISO(), obrigatorio: true },
        { nome: 'tipoAto', rotulo: 'Tipo de ato', tipo: 'select', valor: 'intimacao',
          opcoes: Object.entries(TIPOS_ATO).map(([valor, rotulo]) => ({ valor, rotulo })) },
        { nome: 'processo', rotulo: 'Processo (opcional)', placeholder: '0000000-00.0000.0.00.0000' },
      ],
      aoSalvar: async (valores) => {
        await addDoc(colecaoEmpresa(ctx.empresaId, 'publicacoes'), {
          ...valores,
          triagem: 'pendente',
          criadoEm: serverTimestamp(),
          criadoPor: ctx.perfil.uid,
        });
        registrarHistorico(ctx, { acao: 'criou', entidade: 'publicacao', descricao: TIPOS_ATO[valores.tipoAto] || valores.tipoAto });
        toast('Publicação na caixa de entrada.');
      },
    });
  }

  container.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    if (acao === 'novo') {
      abrirForm();
      return;
    }
    const id = botao.closest('.item')?.dataset.id;
    const pub = publicacoes.find((p) => p.id === id);
    if (!pub) return;
    const ref = doc(db, 'empresas', ctx.empresaId, 'publicacoes', pub.id);

    if (acao === 'ciencia') {
      await updateDoc(ref, { triagem: 'ciencia', triadaPor: ctx.perfil.uid });
      registrarHistorico(ctx, { acao: 'triou', entidade: 'publicacao', entidadeId: pub.id, descricao: 'só ciência' });
      toast('Marcada como só ciência.');
    }
    if (acao === 'gerar-prazo') {
      ctx.navegar('prazos', {
        prefill: {
          tipo: `Prazo — ${TIPOS_ATO[pub.tipoAto] || 'publicação'}`,
          observacao: resumir(pub.texto, 240),
        },
        aoSalvar: async (prazoId) => {
          await updateDoc(ref, {
            triagem: 'prazo',
            prazoGeradoId: prazoId,
            triadaPor: ctx.perfil.uid,
          });
        },
      });
    }
    if (acao === 'gerar-pauta') {
      ctx.navegar('pautas', {
        prefill: {
          tipo: pub.tipoAto === 'audiencia' ? 'audiencia' : 'reuniao',
          descricao: resumir(pub.texto, 240),
        },
        aoSalvar: async (pautaId) => {
          await updateDoc(ref, {
            triagem: 'pauta',
            pautaGeradaId: pautaId,
            triadaPor: ctx.perfil.uid,
          });
        },
      });
    }
    if (acao === 'excluir') {
      const ok = await confirmar({
        titulo: 'Excluir publicação?',
        texto: 'A publicação sai da caixa de entrada. Prazo ou pauta já gerados continuam existindo.',
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      await deleteDoc(ref);
      registrarHistorico(ctx, { acao: 'excluiu', entidade: 'publicacao', entidadeId: pub.id, descricao: TIPOS_ATO[pub.tipoAto] || '' });
      toast('Publicação excluída.');
    }
  });

  const cancelar = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'publicacoes'),
    (snap) => {
      publicacoes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizar();
    },
    (erro) => {
      console.error(erro);
      listaEl.innerHTML = estadoVazio('Não foi possível carregar.', 'Recarregue a página e tente de novo.');
    }
  );

  return cancelar;
}
