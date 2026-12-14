// Módulo Prazos — data fatal, margem interna, conferência registrada.
// Coleção: empresas/{empresaId}/prazos

import {
  doc,
  addDoc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { rotuloCadastro } from './empresa.js';
import { REGRAS_CALCULO, calcularPrazo, descreverOrigemCalculo } from './prazo-calculo.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  somarDias,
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

export const STATUS_PRAZO = {
  pendente: 'Pendente',
  conferido: 'Conferido',
  concluido: 'Concluído',
};

// Recorrência: ao concluir, o próximo prazo nasce pendente (conferência
// humana de novo) com a data fatal avançada a partir da data fatal
// atual — não da data da conclusão — para manter a cadência mesmo se
// a conclusão atrasar. Se o atraso passar de um ciclo, o próximo pode
// já nascer vencido: é intencional, para nenhuma ocorrência sumir.
export const RECORRENCIAS_PRAZO = {
  '': 'Sem recorrência',
  semanal: 'Semanal',
  mensal: 'Mensal',
  trimestral: 'Trimestral',
  anual: 'Anual',
};

const MESES_POR_RECORRENCIA = { mensal: 1, trimestral: 3, anual: 12 };

export function normalizarRecorrencia(valor) {
  return Object.hasOwn(MESES_POR_RECORRENCIA, valor) || valor === 'semanal' ? valor : '';
}

// Próxima data fatal (ISO yyyy-mm-dd) ou '' se não houver recorrência
// válida. Mensal/trimestral/anual prendem o dia ao último dia do mês
// de destino (31/01 mensal -> 28/02; 29/02 anual -> 28/02 no ano
// seguinte), sem transbordar para o mês seguinte.
export function proximaDataRecorrente(dataFatal, recorrencia) {
  const tipo = normalizarRecorrencia(recorrencia);
  if (!tipo || !/^\d{4}-\d{2}-\d{2}$/.test(String(dataFatal || ''))) return '';
  if (tipo === 'semanal') return somarDias(dataFatal, 7);
  const [ano, mes, dia] = dataFatal.split('-').map(Number);
  const destino = new Date(ano, mes - 1 + MESES_POR_RECORRENCIA[tipo], 1);
  const ultimoDia = new Date(destino.getFullYear(), destino.getMonth() + 1, 0).getDate();
  const d = String(Math.min(dia, ultimoDia)).padStart(2, '0');
  const m = String(destino.getMonth() + 1).padStart(2, '0');
  return `${destino.getFullYear()}-${m}-${d}`;
}

function classeUrgencia(prazo) {
  if (prazo.status === 'concluido') return 'urgencia-ok';
  const dias = diasAte(prazo.dataFatal);
  if (dias === null) return '';
  if (dias < 0) return 'urgencia-vencido';
  if (dias <= 1) return 'urgencia-proximo';
  return 'urgencia-ok';
}

export function montarPrazos(container, ctx, params = {}) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  let prazos = [];
  let cadastros = [];
  let filtroStatus = params.filtroRisco || 'todos';

  const embutido = Boolean(params.cadastroId);
  container.innerHTML = `
    ${embutido
      ? cabecalhoEmbutido({ titulo: 'Prazos', rotuloNovo: 'Novo prazo', podeEscrever: ctx.podeEscrever })
      : cabecalhoModulo({
          titulo: 'Prazos',
          apoio: 'Data fatal definida e conferida por gente, com calculadora de dias úteis para sugerir. O sistema cuida da margem interna e do alerta.',
          rotuloNovo: 'Novo prazo',
          podeEscrever: ctx.podeEscrever,
        })}
    <div class="toolbar">
      <label class="toolbar-rotulo" for="prazos-filtro">Status</label>
      <select id="prazos-filtro">
        <option value="todos">Todos</option>
        <option value="pendente">Pendentes (aguardando conferência)</option>
        <option value="conferido">Conferidos</option>
        <option value="concluido">Concluídos</option>
        <option value="sem-responsavel">Sem responsável</option>
        <option value="margem-vencida">Margem interna vencida</option>
      </select>
    </div>
    <div id="prazos-lista"><p class="carregando">Carregando…</p></div>`;

  const listaEl = container.querySelector('#prazos-lista');

  function tituloCadastro(cadastroId) {
    if (!cadastroId) return '';
    return cadastros.find((c) => c.id === cadastroId)?.titulo || '(cadastro excluído)';
  }

  // Filtros vindos do bloco "Risco operacional" do painel.
  function passaNoFiltro(prazo) {
    if (filtroStatus === 'todos') return true;
    if (filtroStatus === 'sem-responsavel') {
      return prazo.status !== 'concluido' && !prazo.responsavelUid;
    }
    if (filtroStatus === 'margem-vencida') {
      if (prazo.status === 'concluido') return false;
      const hoje = new Date();
      hoje.setHours(0, 0, 0, 0);
      const interna = prazo.dataInterna ? new Date(`${prazo.dataInterna}T00:00:00`) : null;
      const fatal = prazo.dataFatal ? new Date(`${prazo.dataFatal}T00:00:00`) : null;
      return Boolean(interna && fatal && interna < hoje && fatal >= hoje);
    }
    return (prazo.status || 'pendente') === filtroStatus;
  }

  function renderizar() {
    const base = embutido ? prazos.filter((p) => p.cadastroId === params.cadastroId) : prazos;
    const visiveis = base
      .filter(passaNoFiltro)
      .sort((a, b) => String(a.dataFatal || '').localeCompare(String(b.dataFatal || '')));

    if (base.length === 0) {
      listaEl.innerHTML = estadoVazio(
        'Nenhum prazo ainda.',
        ctx.podeEscrever
          ? embutido ? 'Nenhum prazo ligado a este cadastro ainda. Use "Novo prazo" para lançar o primeiro.' : 'Cadastre o primeiro prazo com data fatal e margem interna.'
          : 'Quando a equipe lançar prazos, eles aparecem aqui.'
      );
      return;
    }
    if (visiveis.length === 0) {
      listaEl.innerHTML = estadoVazio('Nada neste filtro.', 'Troque o filtro para ver os outros prazos.');
      return;
    }

    listaEl.innerHTML = `<ul class="lista">${visiveis
      .map((prazo) => {
        const status = prazo.status || 'pendente';
        const conferido = prazo.conferidoPor
          ? `<span>Conferido por ${esc(nomeMembro(ctx.membros, prazo.conferidoPor))}</span>`
          : '';
        return `
        <li class="item ${classeUrgencia(prazo)}" data-id="${esc(prazo.id)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(prazo.tipo || 'Prazo')}
              ${badge(STATUS_PRAZO[status] || status, `badge-status-${status}`)}
              ${normalizarRecorrencia(prazo.recorrencia)
                ? badge(`Recorrente: ${RECORRENCIAS_PRAZO[prazo.recorrencia].toLowerCase()}`, 'badge-neutra')
                : ''}
            </p>
            <p class="item-meta">
              <span><strong>Fatal: ${fmtData(prazo.dataFatal)}</strong> (${esc(rotuloDiasRestantes(prazo.dataFatal))})</span>
              <span>Interna: ${fmtData(prazo.dataInterna)} (margem de ${esc(prazo.margemInternaDias ?? 3)} dias)</span>
            </p>
            <p class="item-meta">
              ${prazo.cadastroId ? `<span>${esc(rotulos.singular)}: ${esc(tituloCadastro(prazo.cadastroId))}</span>` : ''}
              <span>Responsável: ${esc(nomeMembro(ctx.membros, prazo.responsavelUid))}</span>
              ${conferido}
            </p>
            ${prazo.observacao ? `<p class="item-meta">${esc(prazo.observacao)}</p>` : ''}
            ${prazo.origemCalculo ? `<p class="item-meta item-origem-calculo" title="Origem do cálculo da data fatal. Sugestão do sistema, conferência humana obrigatória.">${esc(descreverOrigemCalculo(prazo.origemCalculo))}</p>` : ''}
          </div>
          ${ctx.podeEscrever ? `
          <div class="item-acoes">
            ${status === 'pendente' ? '<button type="button" class="botao-mini botao-mini-destaque" data-acao="conferir">Conferir</button>' : ''}
            ${status !== 'concluido' ? '<button type="button" class="botao-mini" data-acao="concluir">Concluir</button>' : ''}
            <button type="button" class="botao-mini" data-acao="editar">Editar</button>
            <button type="button" class="botao-mini botao-mini-perigo" data-acao="excluir">Excluir</button>
          </div>` : ''}
        </li>`;
      })
      .join('')}</ul>`;
  }

  // Gera o próximo prazo de um recorrente concluído. O ID é
  // determinístico (rec-<id de origem>): clique duplo, reabrir e
  // concluir de novo ou repetir após falha não duplicam a ocorrência
  // — se ela já existir, é mantida como está (inclusive edições).
  // Devolve { id, dataFatal, jaExistia } ou null sem recorrência.
  async function gerarProximoPrazo(origem, dadosOrigem = origem) {
    const recorrencia = normalizarRecorrencia(dadosOrigem.recorrencia);
    const dataFatal = proximaDataRecorrente(dadosOrigem.dataFatal, recorrencia);
    if (!recorrencia || !dataFatal || !origem.id) return null;
    const margem = Math.max(0, parseInt(dadosOrigem.margemInternaDias, 10) || 0);
    const ref = doc(db, 'empresas', ctx.empresaId, 'prazos', `rec-${origem.id}`);
    const existente = await getDoc(ref);
    if (existente.exists()) {
      return { id: ref.id, dataFatal: existente.data().dataFatal || dataFatal, jaExistia: true };
    }
    await setDoc(ref, {
      tipo: dadosOrigem.tipo || 'Prazo',
      cadastroId: dadosOrigem.cadastroId || '',
      dataFatal,
      margemInternaDias: margem,
      dataInterna: somarDias(dataFatal, -margem),
      responsavelUid: dadosOrigem.responsavelUid || '',
      // Nasce pendente e sem origem de cálculo: a nova data fatal
      // também passa por conferência humana.
      status: 'pendente',
      observacao: dadosOrigem.observacao || '',
      recorrencia,
      recorrenciaOrigemId: origem.id,
      origemCalculo: null,
      criadoEm: serverTimestamp(),
      criadoPor: ctx.perfil.uid,
      atualizadoEm: serverTimestamp(),
    });
    registrarHistorico(ctx, {
      acao: 'criou',
      entidade: 'prazo',
      entidadeId: ref.id,
      descricao: `${dadosOrigem.tipo || 'Prazo'} · recorrência ${RECORRENCIAS_PRAZO[recorrencia].toLowerCase()} · fatal ${fmtData(dataFatal)}`,
      cadastroId: dadosOrigem.cadastroId || '',
    });
    return { id: ref.id, dataFatal, jaExistia: false };
  }

  function abrirForm(prazo = null, prefill = {}) {
    const base = prazo || prefill;
    const origemBase = base.origemCalculo || {};
    // Origem aplicada pela calculadora nesta abertura do formulário.
    // Só é gravada se a data fatal salva for a sugerida; se a pessoa
    // ajustar a data na mão, o prazo volta a ser "manual" (origem null).
    let origemAplicada = prazo?.origemCalculo || null;
    let dataSugerida = prazo?.origemCalculo ? prazo.dataFatal : '';
    const fundo = abrirFormulario({
      titulo: prazo ? 'Editar prazo' : 'Novo prazo',
      textoSalvar: prazo ? 'Salvar alterações' : 'Lançar prazo',
      campos: [
        { nome: 'tipo', rotulo: 'Tipo de prazo', valor: base.tipo, obrigatorio: true,
          placeholder: 'Ex.: contestação, recurso, obrigação mensal' },
        { nome: 'cadastroId', rotulo: `Ligado a qual ${rotulos.singular}?`, tipo: 'select',
          valor: base.cadastroId || '',
          opcoes: [
            { valor: '', rotulo: `Sem ${rotulos.singular} ligado` },
            ...cadastros.map((c) => ({ valor: c.id, rotulo: c.titulo || c.identificador || c.id })),
          ] },
        { nome: 'calcDataBase', rotulo: 'Calculadora (opcional) — data da disponibilização/publicação',
          tipo: 'date', valor: base.calcDataBase || origemBase.dataBase || '' },
        { nome: 'calcDias', rotulo: 'Quantidade de dias do prazo', tipo: 'number',
          valor: origemBase.dias ?? '', min: 1, passo: 1, placeholder: 'Ex.: 15' },
        { nome: 'calcRegra', rotulo: 'Regra de contagem', tipo: 'select',
          valor: origemBase.regra || 'uteis',
          opcoes: Object.entries(REGRAS_CALCULO).map(([valor, rotulo]) => ({ valor, rotulo })) },
        { nome: 'dataFatal', rotulo: 'Data fatal', tipo: 'date', valor: base.dataFatal,
          obrigatorio: true,
          dica: 'Definida e conferida pelo responsável técnico. A calculadora acima só sugere.' },
        { nome: 'margemInternaDias', rotulo: 'Margem interna (dias antes)', tipo: 'number',
          valor: base.margemInternaDias ?? 3, min: 0, passo: 1 },
        { nome: 'responsavelUid', rotulo: 'Responsável', tipo: 'select',
          valor: base.responsavelUid || ctx.perfil.uid,
          opcoes: opcoesResponsavel(ctx.membros) },
        { nome: 'status', rotulo: 'Status', tipo: 'select', valor: base.status || 'pendente',
          opcoes: Object.entries(STATUS_PRAZO).map(([valor, rotulo]) => ({ valor, rotulo })) },
        { nome: 'recorrencia', rotulo: 'Recorrência', tipo: 'select',
          valor: normalizarRecorrencia(base.recorrencia),
          opcoes: Object.entries(RECORRENCIAS_PRAZO).map(([valor, rotulo]) => ({ valor, rotulo })),
          dica: 'Ao concluir, o próximo prazo é gerado automaticamente (pendente de conferência), avançando a data fatal pelo período escolhido.' },
        { nome: 'observacao', rotulo: 'Observação', tipo: 'textarea', linhas: 3,
          valor: base.observacao },
      ],
      aoSalvar: async (valores) => {
        const { calcDataBase, calcDias, calcRegra, ...campos } = valores;
        const margem = Math.max(0, parseInt(valores.margemInternaDias, 10) || 0);
        const dados = {
          ...campos,
          recorrencia: normalizarRecorrencia(valores.recorrencia),
          margemInternaDias: margem,
          dataInterna: somarDias(valores.dataFatal, -margem),
          origemCalculo: origemAplicada && valores.dataFatal === dataSugerida ? origemAplicada : null,
          atualizadoEm: serverTimestamp(),
        };
        if (dados.status === 'conferido' && !prazo?.conferidoPor) {
          dados.conferidoPor = ctx.perfil.uid;
          dados.conferidoEm = serverTimestamp();
        }
        if (prazo) {
          // Concluir pelo formulário também gera o próximo recorrente.
          // Gera antes de gravar: se falhar, nada muda e dá para tentar
          // de novo; o ID determinístico impede duplicar na repetição.
          const concluiuAgora =
            dados.status === 'concluido' && (prazo.status || 'pendente') !== 'concluido';
          const proximo = concluiuAgora ? await gerarProximoPrazo(prazo, dados) : null;
          await updateDoc(doc(db, 'empresas', ctx.empresaId, 'prazos', prazo.id), dados);
          // Auditoria com antes/depois: mudança de data fatal ou interna
          // nunca fica só com o valor novo no histórico.
          const mudancas = [];
          if (prazo.dataFatal !== dados.dataFatal) {
            mudancas.push(`fatal ${fmtData(prazo.dataFatal)} → ${fmtData(dados.dataFatal)}`);
          }
          if ((prazo.dataInterna || '') !== dados.dataInterna) {
            mudancas.push(`interna ${fmtData(prazo.dataInterna)} → ${fmtData(dados.dataInterna)}`);
          }
          if ((prazo.responsavelUid || '') !== (dados.responsavelUid || '')) {
            mudancas.push(
              `responsável ${nomeMembro(ctx.membros, prazo.responsavelUid)} → ${nomeMembro(ctx.membros, dados.responsavelUid)}`
            );
          }
          if ((prazo.status || 'pendente') !== dados.status) {
            mudancas.push(`status ${STATUS_PRAZO[prazo.status || 'pendente']} → ${STATUS_PRAZO[dados.status] || dados.status}`);
          }
          if (normalizarRecorrencia(prazo.recorrencia) !== dados.recorrencia) {
            mudancas.push(
              `recorrência ${RECORRENCIAS_PRAZO[normalizarRecorrencia(prazo.recorrencia)]} → ${RECORRENCIAS_PRAZO[dados.recorrencia]}`
            );
          }
          if (proximo && !proximo.jaExistia) {
            mudancas.push(`próximo recorrente gerado · fatal ${fmtData(proximo.dataFatal)}`);
          }
          registrarHistorico(ctx, {
            acao: 'atualizou',
            entidade: 'prazo',
            entidadeId: prazo.id,
            descricao: mudancas.length
              ? `${dados.tipo} · ${mudancas.join(' · ')}`
              : `${dados.tipo} · fatal ${fmtData(dados.dataFatal)} (sem mudança de data)`,
            cadastroId: dados.cadastroId || '',
          });
          toast(proximo && !proximo.jaExistia
            ? `Prazo concluído. Próximo recorrente gerado · fatal ${fmtData(proximo.dataFatal)}.`
            : 'Prazo atualizado.');
        } else {
          const ref = await addDoc(colecaoEmpresa(ctx.empresaId, 'prazos'), {
            ...dados,
            criadoEm: serverTimestamp(),
            criadoPor: ctx.perfil.uid,
          });
          registrarHistorico(ctx, { acao: 'criou', entidade: 'prazo', entidadeId: ref.id, descricao: `${dados.tipo} · fatal ${dados.dataFatal}`, cadastroId: dados.cadastroId || '' });
          // Lançado já como concluído e recorrente: gera o próximo.
          // Se a geração falhar, o prazo lançado fica e o aviso diz
          // como gerar (editar para pendente e concluir de novo).
          if (dados.status === 'concluido' && dados.recorrencia) {
            try {
              const proximo = await gerarProximoPrazo({ id: ref.id }, dados);
              toast(proximo && !proximo.jaExistia
                ? `Prazo lançado. Próximo recorrente gerado · fatal ${fmtData(proximo.dataFatal)}.`
                : 'Prazo lançado.');
            } catch (erro) {
              console.error(erro);
              toast('Prazo lançado, mas o próximo recorrente não foi gerado. Edite o prazo para pendente e conclua de novo.', 'erro');
            }
          } else {
            toast('Prazo lançado.');
          }
          if (params.aoSalvar) await params.aoSalvar(ref.id);
        }
      },
    });

    // Bloco da calculadora, injetado logo após a regra de contagem:
    // sugestão ao vivo + botão para aplicar como data fatal.
    const form = fundo.querySelector('#form-modal');
    const bloco = document.createElement('div');
    bloco.className = 'calculadora-prazo';
    bloco.innerHTML = `
      <p class="calculadora-resultado" aria-live="polite">Preencha a data e a quantidade de dias para ver a data fatal sugerida.</p>
      <button type="button" class="botao-mini botao-mini-destaque" data-calc-usar disabled>Usar como vencimento fatal</button>
      <p class="dica">Sugestão apenas: exclui o dia inicial, pula fins de semana e feriados nacionais
        (e os feriados/suspensões cadastrados em Configurações, como recesso forense).
        Se a data informada for a de disponibilização no DJe, lembre que a publicação é o
        próximo dia útil. <strong>Conferência humana obrigatória.</strong></p>`;
    form.elements.calcRegra.after(bloco);

    const resultadoEl = bloco.querySelector('.calculadora-resultado');
    const botaoUsar = bloco.querySelector('[data-calc-usar]');
    let sugestaoAtual = null;

    function atualizarSugestao() {
      sugestaoAtual = calcularPrazo({
        dataBase: form.elements.calcDataBase.value,
        dias: form.elements.calcDias.value,
        regra: form.elements.calcRegra.value,
        feriadosExtras: ctx.empresa.feriadosExtras || [],
      });
      botaoUsar.disabled = !sugestaoAtual;
      resultadoEl.textContent = sugestaoAtual
        ? `Data fatal sugerida: ${fmtData(sugestaoAtual.dataFatal)}${sugestaoAtual.prorrogado ? ' (vencimento prorrogado para o próximo dia útil)' : ''}.`
        : 'Preencha a data e a quantidade de dias para ver a data fatal sugerida.';
    }
    for (const nome of ['calcDataBase', 'calcDias', 'calcRegra']) {
      form.elements[nome].addEventListener('input', atualizarSugestao);
      form.elements[nome].addEventListener('change', atualizarSugestao);
    }
    botaoUsar.addEventListener('click', () => {
      if (!sugestaoAtual) return;
      form.elements.dataFatal.value = sugestaoAtual.dataFatal;
      dataSugerida = sugestaoAtual.dataFatal;
      origemAplicada = {
        dataBase: form.elements.calcDataBase.value,
        dias: Math.trunc(Number(form.elements.calcDias.value)),
        regra: form.elements.calcRegra.value,
      };
      toast('Data fatal preenchida pela calculadora. Confira antes de salvar.');
    });
    atualizarSugestao();
  }

  container.querySelector('#prazos-filtro').value = filtroStatus;
  container.querySelector('#prazos-filtro').addEventListener('change', (evento) => {
    filtroStatus = evento.target.value;
    renderizar();
  });

  container.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    if (acao === 'novo') {
      abrirForm(null, embutido ? { cadastroId: params.cadastroId } : {});
      return;
    }
    const id = botao.closest('.item')?.dataset.id;
    const prazo = prazos.find((p) => p.id === id);
    if (!prazo) return;
    const ref = doc(db, 'empresas', ctx.empresaId, 'prazos', prazo.id);
    if (acao === 'editar') abrirForm(prazo);
    if (acao === 'conferir') {
      await updateDoc(ref, {
        status: 'conferido',
        conferidoPor: ctx.perfil.uid,
        conferidoEm: serverTimestamp(),
        atualizadoEm: serverTimestamp(),
      });
      registrarHistorico(ctx, { acao: 'conferiu', entidade: 'prazo', entidadeId: prazo.id, descricao: `${prazo.tipo || 'Prazo'} · fatal ${prazo.dataFatal}`, cadastroId: prazo.cadastroId || '' });
      toast('Prazo conferido e registrado.');
    }
    if (acao === 'concluir') {
      try {
        // Gera o próximo recorrente antes de concluir: se a geração
        // falhar, o prazo continua aberto e dá para tentar de novo
        // (o ID determinístico impede duplicar a ocorrência).
        const proximo = await gerarProximoPrazo(prazo);
        await updateDoc(ref, { status: 'concluido', atualizadoEm: serverTimestamp() });
        registrarHistorico(ctx, {
          acao: 'concluiu',
          entidade: 'prazo',
          entidadeId: prazo.id,
          descricao: proximo && !proximo.jaExistia
            ? `${prazo.tipo || ''} · próximo recorrente gerado · fatal ${fmtData(proximo.dataFatal)}`
            : prazo.tipo || '',
          cadastroId: prazo.cadastroId || '',
        });
        toast(proximo && !proximo.jaExistia
          ? `Prazo concluído. Próximo recorrente gerado · fatal ${fmtData(proximo.dataFatal)}.`
          : 'Prazo concluído.');
      } catch (erro) {
        console.error(erro);
        toast('Não foi possível concluir agora. Tente de novo.', 'erro');
      }
    }
    if (acao === 'excluir') {
      const ok = await confirmar({
        titulo: 'Excluir prazo?',
        texto: `O prazo "${prazo.tipo || ''}" com data fatal em ${fmtData(prazo.dataFatal)} será excluído.`,
        textoConfirmar: 'Excluir',
      });
      if (!ok) return;
      await deleteDoc(ref);
      registrarHistorico(ctx, {
        acao: 'excluiu',
        entidade: 'prazo',
        entidadeId: prazo.id,
        descricao: `${prazo.tipo || 'Prazo'} · fatal ${fmtData(prazo.dataFatal)} · interna ${fmtData(prazo.dataInterna)} · responsável ${nomeMembro(ctx.membros, prazo.responsavelUid)} · status ${STATUS_PRAZO[prazo.status || 'pendente'] || prazo.status}`,
        cadastroId: prazo.cadastroId || '',
      });
      toast('Prazo excluído.');
    }
  });

  const cancelarPrazos = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'prazos'),
    (snap) => {
      prazos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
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
      // Veio de uma publicação: abre o formulário pré-preenchido uma vez.
      if (params.prefill && !params._aberto) {
        params._aberto = true;
        abrirForm(null, params.prefill);
      }
    },
    (erro) => console.error(erro)
  );

  return () => {
    cancelarPrazos();
    cancelarCadastros();
  };
}
