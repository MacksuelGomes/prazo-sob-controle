// Módulo Pautas — audiências, perícias, reuniões, consultas, vistorias.
// Coleção: empresas/{empresaId}/pautas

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
  fmtDataHora,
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

export const TIPOS_PAUTA = {
  audiencia: 'Audiência',
  pericia: 'Perícia',
  reuniao: 'Reunião',
  consulta: 'Consulta',
  vistoria: 'Vistoria',
  outro: 'Outro compromisso',
};

// Janela assumida quando a pauta não tem duração/fim registrados
// (registros antigos): 1 hora a partir do início.
export const DURACAO_PADRAO_MINUTOS = 60;

function instanteLocal(valor) {
  if (!valor) return null;
  const data = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

// Duração em minutos a partir dos campos que existirem no registro:
// duracaoMinutos (campo atual do formulário), duracaoMin ou duracao
// (minutos). Sem campo válido, vale a janela padrão de 1 hora.
export function duracaoPautaMinutos(pauta) {
  const bruto = pauta?.duracaoMinutos ?? pauta?.duracaoMin ?? pauta?.duracao;
  const minutos = Number(bruto);
  return Number.isFinite(minutos) && minutos > 0
    ? Math.min(24 * 60, Math.max(1, Math.round(minutos)))
    : DURACAO_PADRAO_MINUTOS;
}

// Intervalo [início, fim) da pauta. Fim explícito (dataHoraFim/fim/
// termino) manda sobre a duração; fim inválido ou anterior ao início
// cai para a duração. null quando nem o início é legível.
export function intervaloPauta(pauta) {
  const inicio = instanteLocal(pauta?.dataHora);
  if (!inicio) return null;
  const fimExplicito = instanteLocal(pauta.dataHoraFim || pauta.fim || pauta.termino);
  const fim = fimExplicito && fimExplicito > inicio
    ? fimExplicito
    : new Date(inicio.getTime() + duracaoPautaMinutos(pauta) * 60000);
  return { inicio, fim };
}

// Conflitos de uma pauta candidata com as existentes: mesmo
// responsável (preenchido) e intervalos sobrepostos. Encostar
// (uma termina exatamente quando a outra começa) não é conflito.
export function conflitosPauta(candidata, existentes, ignorarId = '') {
  if (!candidata?.responsavelUid) return [];
  const intervalo = intervaloPauta(candidata);
  if (!intervalo) return [];
  return (existentes || []).filter((outra) => {
    if (!outra || outra.id === ignorarId) return false;
    if (!outra.responsavelUid || outra.responsavelUid !== candidata.responsavelUid) return false;
    const outroIntervalo = intervaloPauta(outra);
    if (!outroIntervalo) return false;
    return intervalo.inicio < outroIntervalo.fim && outroIntervalo.inicio < intervalo.fim;
  });
}

function rotuloDuracao(pauta) {
  const minutos = duracaoPautaMinutos(pauta);
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return resto ? `${horas}h${String(resto).padStart(2, '0')}` : `${horas}h`;
}

export function montarPautas(container, ctx, params = {}) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  let pautas = [];
  let cadastros = [];

  const embutido = Boolean(params.cadastroId);
  container.innerHTML = `
    ${embutido
      ? cabecalhoEmbutido({ titulo: 'Pautas', rotuloNovo: 'Nova pauta', podeEscrever: ctx.podeEscrever })
      : cabecalhoModulo({
          titulo: 'Pautas',
          apoio: 'Compromissos com data e hora, checklist de preparo e responsável.',
          rotuloNovo: 'Nova pauta',
          podeEscrever: ctx.podeEscrever,
        })}
    <div id="pautas-lista"><p class="carregando">Carregando…</p></div>`;

  const listaEl = container.querySelector('#pautas-lista');

  function tituloCadastro(cadastroId) {
    if (!cadastroId) return '';
    return cadastros.find((c) => c.id === cadastroId)?.titulo || '(cadastro excluído)';
  }

  function ordenadas() {
    const base = embutido ? pautas.filter((p) => p.cadastroId === params.cadastroId) : pautas;
    const agora = new Date().toISOString().slice(0, 16);
    const futuras = base
      .filter((p) => String(p.dataHora || '') >= agora)
      .sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)));
    const passadas = base
      .filter((p) => String(p.dataHora || '') < agora)
      .sort((a, b) => String(b.dataHora).localeCompare(String(a.dataHora)));
    return [...futuras, ...passadas];
  }

  function renderizar() {
    if ((embutido ? pautas.filter((p) => p.cadastroId === params.cadastroId) : pautas).length === 0) {
      listaEl.innerHTML = estadoVazio(
        'Nenhuma pauta ainda.',
        ctx.podeEscrever
          ? embutido ? 'Nenhuma pauta ligada a este cadastro ainda.' : 'Marque a primeira audiência, reunião ou compromisso da equipe.'
          : 'Quando a equipe marcar pautas, elas aparecem aqui.'
      );
      return;
    }
    const agora = new Date().toISOString().slice(0, 16);
    listaEl.innerHTML = `<ul class="lista">${ordenadas()
      .map((pauta) => {
        const passada = String(pauta.dataHora || '') < agora;
        const checklist = Array.isArray(pauta.checklist) ? pauta.checklist : [];
        const feitos = checklist.filter((i) => i.feito).length;
        const conflitos = conflitosPauta(pauta, pautas, pauta.id);
        return `
        <li class="item ${passada ? 'item-passado' : ''} ${conflitos.length ? 'urgencia-proximo' : ''}" data-id="${esc(pauta.id)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(TIPOS_PAUTA[pauta.tipo] || pauta.tipo || 'Compromisso')}
              ${passada ? badge('já passou', 'badge-neutra') : badge(fmtDataHora(pauta.dataHora), 'badge-destaque')}
              ${conflitos.length ? badge('conflito de horário', 'badge-status-pendente') : ''}
            </p>
            <p class="item-meta">
              <span><strong>${fmtDataHora(pauta.dataHora)}</strong> · ${esc(rotuloDuracao(pauta))}</span>
              ${pauta.localOuLink ? `<span>${esc(pauta.localOuLink)}</span>` : ''}
              ${pauta.cadastroId ? `<span>${esc(rotulos.singular)}: ${esc(tituloCadastro(pauta.cadastroId))}</span>` : ''}
              <span>Responsável: ${esc(nomeMembro(ctx.membros, pauta.responsavelUid))}</span>
            </p>
            ${pauta.descricao ? `<p class="item-meta">${esc(pauta.descricao)}</p>` : ''}
            ${conflitos.length ? `<p class="item-meta"><strong>Conflito:</strong> ${esc(nomeMembro(ctx.membros, pauta.responsavelUid))} já tem ${conflitos
              .map((c) => `${esc(TIPOS_PAUTA[c.tipo] || c.tipo || 'compromisso')} em ${esc(fmtDataHora(c.dataHora))} (${esc(rotuloDuracao(c))})`)
              .join('; ')} no mesmo horário.</p>` : ''}
            ${checklist.length ? `
            <div class="checklist">
              <p class="checklist-titulo">Preparo (${feitos}/${checklist.length})</p>
              ${checklist
                .map(
                  (item, indice) => `
                <label class="checklist-item">
                  <input type="checkbox" data-check="${indice}" ${item.feito ? 'checked' : ''}
                    ${ctx.podeEscrever ? '' : 'disabled'}>
                  <span class="${item.feito ? 'feito' : ''}">${esc(item.texto)}</span>
                </label>`
                )
                .join('')}
            </div>` : ''}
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

  function abrirForm(pauta = null, prefill = {}) {
    const base = pauta || prefill;
    const checklistTexto = Array.isArray(base.checklist)
      ? base.checklist.map((i) => i.texto).join('\n')
      : base.checklistTexto || '';
    // Assinatura do conflito já alertado nesta abertura do formulário.
    // O modal de confirmação fecharia o formulário, então o alerta é
    // em dois passos: o 1º salvar mostra o conflito e mantém o
    // formulário aberto; salvar de novo sem mudar horário/duração/
    // responsável confirma e grava mesmo assim.
    let conflitoAlertado = '';
    abrirFormulario({
      titulo: pauta ? 'Editar pauta' : 'Nova pauta',
      textoSalvar: pauta ? 'Salvar alterações' : 'Marcar pauta',
      campos: [
        { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', valor: base.tipo || 'audiencia',
          opcoes: Object.entries(TIPOS_PAUTA).map(([valor, rotulo]) => ({ valor, rotulo })) },
        { nome: 'dataHora', rotulo: 'Data e hora', tipo: 'datetime-local',
          valor: base.dataHora, obrigatorio: true },
        { nome: 'duracaoMinutos', rotulo: 'Duração (minutos)', tipo: 'number',
          valor: base.duracaoMinutos ?? base.duracaoMin ?? base.duracao ?? DURACAO_PADRAO_MINUTOS,
          min: 5, passo: 5,
          dica: 'Usada para alertar conflito quando o mesmo responsável já tem pauta sobreposta. Sem duração, o sistema assume 1 hora.' },
        { nome: 'cadastroId', rotulo: `Ligada a qual ${rotulos.singular}?`, tipo: 'select',
          valor: base.cadastroId || '',
          opcoes: [
            { valor: '', rotulo: `Sem ${rotulos.singular} ligado` },
            ...cadastros.map((c) => ({ valor: c.id, rotulo: c.titulo || c.identificador || c.id })),
          ] },
        { nome: 'localOuLink', rotulo: 'Local ou link', valor: base.localOuLink,
          placeholder: 'Fórum, sala, endereço ou link da videochamada' },
        { nome: 'responsavelUid', rotulo: 'Responsável', tipo: 'select',
          valor: base.responsavelUid || ctx.perfil.uid,
          opcoes: opcoesResponsavel(ctx.membros) },
        { nome: 'descricao', rotulo: 'Descrição', tipo: 'textarea', linhas: 2,
          valor: base.descricao },
        { nome: 'checklistTexto', rotulo: 'Checklist de preparo (um item por linha)',
          tipo: 'textarea', linhas: 4, valor: checklistTexto,
          placeholder: 'Documentos separados\nPreposto confirmado\nProposta revisada' },
      ],
      aoSalvar: async (valores) => {
        const anteriores = Array.isArray(pauta?.checklist) ? pauta.checklist : [];
        const checklist = valores.checklistTexto
          .split('\n')
          .map((linha) => linha.trim())
          .filter(Boolean)
          .map((texto) => ({
            texto,
            feito: anteriores.find((i) => i.texto === texto)?.feito || false,
          }));
        const { checklistTexto: _ignorado, ...resto } = valores;
        const dados = {
          ...resto,
          duracaoMinutos: duracaoPautaMinutos({ duracaoMinutos: valores.duracaoMinutos }),
          checklist,
        };
        const conflitos = conflitosPauta(dados, pautas, pauta?.id || '');
        if (conflitos.length) {
          const assinatura = [
            dados.dataHora, dados.duracaoMinutos, dados.responsavelUid,
            ...conflitos.map((c) => c.id).sort(),
          ].join('|');
          if (conflitoAlertado !== assinatura) {
            conflitoAlertado = assinatura;
            const lista = conflitos
              .map((c) => `${TIPOS_PAUTA[c.tipo] || c.tipo || 'compromisso'} em ${fmtDataHora(c.dataHora)} (${rotuloDuracao(c)})`)
              .join('; ');
            throw new Error(
              `Conflito de horário: ${nomeMembro(ctx.membros, dados.responsavelUid)} já tem ${lista}. ` +
              'Ajuste o horário, a duração ou o responsável — ou clique em salvar de novo para manter mesmo assim.'
            );
          }
        }
        if (pauta) {
          await updateDoc(doc(db, 'empresas', ctx.empresaId, 'pautas', pauta.id), dados);
          registrarHistorico(ctx, { acao: 'atualizou', entidade: 'pauta', entidadeId: pauta.id, descricao: `${TIPOS_PAUTA[dados.tipo] || dados.tipo} · ${dados.dataHora}${conflitos.length ? ' · conflito de horário mantido' : ''}`, cadastroId: dados.cadastroId || '' });
          toast(conflitos.length ? 'Pauta atualizada (conflito de horário mantido).' : 'Pauta atualizada.');
        } else {
          const ref = await addDoc(colecaoEmpresa(ctx.empresaId, 'pautas'), {
            ...dados,
            criadoEm: serverTimestamp(),
            criadoPor: ctx.perfil.uid,
          });
          registrarHistorico(ctx, { acao: 'criou', entidade: 'pauta', entidadeId: ref.id, descricao: `${TIPOS_PAUTA[dados.tipo] || dados.tipo} · ${dados.dataHora}${conflitos.length ? ' · conflito de horário mantido' : ''}`, cadastroId: dados.cadastroId || '' });
          toast(conflitos.length ? 'Pauta marcada (conflito de horário mantido).' : 'Pauta marcada.');
          if (params.aoSalvar) await params.aoSalvar(ref.id);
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
    const pauta = pautas.find((p) => p.id === id);
    if (!pauta) return;
    if (acao === 'editar') abrirForm(pauta);
    if (acao === 'excluir') {
      const ok = await confirmar({
        titulo: 'Excluir pauta?',
        texto: `${TIPOS_PAUTA[pauta.tipo] || 'Compromisso'} de ${fmtDataHora(pauta.dataHora)} será excluída.`,
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      await deleteDoc(doc(db, 'empresas', ctx.empresaId, 'pautas', pauta.id));
      registrarHistorico(ctx, { acao: 'excluiu', entidade: 'pauta', entidadeId: pauta.id, descricao: TIPOS_PAUTA[pauta.tipo] || '', cadastroId: pauta.cadastroId || '' });
      toast('Pauta excluída.');
    }
  });

  container.addEventListener('change', async (evento) => {
    const caixa = evento.target.closest('[data-check]');
    if (!caixa || !ctx.podeEscrever) return;
    const id = caixa.closest('.item')?.dataset.id;
    const pauta = pautas.find((p) => p.id === id);
    if (!pauta) return;
    const checklist = (pauta.checklist || []).map((item, indice) =>
      indice === Number(caixa.dataset.check) ? { ...item, feito: caixa.checked } : item
    );
    await updateDoc(doc(db, 'empresas', ctx.empresaId, 'pautas', pauta.id), { checklist });
  });

  const cancelarPautas = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'pautas'),
    (snap) => {
      pautas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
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
      if (params.prefill && !params._aberto) {
        params._aberto = true;
        abrirForm(null, params.prefill);
      }
    },
    (erro) => console.error(erro)
  );

  return () => {
    cancelarPautas();
    cancelarCadastros();
  };
}
