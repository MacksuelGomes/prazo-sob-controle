// Painel inicial — Prazo sob Controle
// Contadores lidos de empresas/{empresaId}/prazos e /pautas.

import {
  collection,
  getDocs,
  onSnapshot,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';

// Status que tiram o prazo da conta de urgência.
const STATUS_ENCERRADOS = ['concluido', 'cumprido', 'cancelado'];

// Aceita Timestamp do Firestore, Date ou string ISO.
function paraData(valor) {
  if (!valor) return null;
  if (typeof valor.toDate === 'function') return valor.toDate();
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

function inicioDoDia(data) {
  const d = new Date(data);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Lê prazos e pautas da empresa e calcula os contadores do painel.
// MVP: lê as coleções inteiras; com volume alto, trocar por consultas
// com where() em dataFatal/dataHora.
export async function carregarResumo(empresaId) {
  const [prazosSnap, pautasSnap, publicacoesSnap] = await Promise.all([
    getDocs(collection(db, 'empresas', empresaId, 'prazos')),
    getDocs(collection(db, 'empresas', empresaId, 'pautas')),
    getDocs(collection(db, 'empresas', empresaId, 'publicacoes')).catch(() => ({ docs: [] })),
  ]);
  return calcularResumo(
    prazosSnap.docs.map((d) => d.data()),
    pautasSnap.docs.map((d) => d.data()),
    publicacoesSnap.docs.map((d) => d.data())
  );
}

export function calcularResumo(prazos, pautas, publicacoes = []) {

  const hoje = inicioDoDia(new Date());
  const amanha = new Date(hoje);
  amanha.setDate(amanha.getDate() + 1);
  const emSeteDias = new Date(hoje);
  emSeteDias.setDate(emSeteDias.getDate() + 7);

  // Semana atual: segunda 00:00 até domingo 23:59.
  const segunda = new Date(hoje);
  const diaSemana = (hoje.getDay() + 6) % 7; // 0 = segunda
  segunda.setDate(segunda.getDate() - diaSemana);
  const domingoFim = new Date(segunda);
  domingoFim.setDate(domingoFim.getDate() + 7);

  const resumo = {
    vencidos: 0,
    vencemHoje: 0,
    proximosSeteDias: 0,
    pautasDaSemana: 0,
    totalPrazos: 0,
    totalPautas: 0,
    // Risco operacional: o que pode virar perda se ninguém olhar.
    risco: {
      semResponsavel: 0,
      aguardandoConferencia: 0,
      margemVencida: 0,
      publicacoesPendentes: 0,
    },
  };

  prazos.forEach((prazo) => {
    if (STATUS_ENCERRADOS.includes(prazo.status)) return;
    if (!prazo.responsavelUid) resumo.risco.semResponsavel += 1;
    if ((prazo.status || 'pendente') === 'pendente') {
      resumo.risco.aguardandoConferencia += 1;
    }
    const dataFatal = paraData(prazo.dataFatal);
    const dataInterna = paraData(prazo.dataInterna);
    // Margem interna já passou, mas a data fatal ainda está no futuro:
    // ainda dá tempo, desde que alguém assuma agora.
    if (dataInterna && dataFatal && dataInterna < hoje && dataFatal >= hoje) {
      resumo.risco.margemVencida += 1;
    }
    if (!dataFatal) return;
    resumo.totalPrazos += 1;
    if (dataFatal < hoje) resumo.vencidos += 1;
    else if (dataFatal < amanha) resumo.vencemHoje += 1;
    else if (dataFatal <= emSeteDias) resumo.proximosSeteDias += 1;
  });

  pautas.forEach((pauta) => {
    const dataHora = paraData(pauta.dataHora);
    if (!dataHora) return;
    resumo.totalPautas += 1;
    if (dataHora >= segunda && dataHora < domingoFim) {
      resumo.pautasDaSemana += 1;
    }
  });

  publicacoes.forEach((pub) => {
    if ((pub.triagem || 'pendente') === 'pendente') {
      resumo.risco.publicacoesPendentes += 1;
    }
  });

  return resumo;
}

// Monta a tela do painel com contadores em tempo real.
export function montarPainel(container, ctx) {
  container.innerHTML = `
    <div class="modulo-cabecalho">
      <div>
        <h1>Painel</h1>
        <p class="apoio">O que vence, o que travou e o que falta conferir — atualizado em tempo real.</p>
      </div>
    </div>
    <dl class="contadores">
      <div class="contador contador-alerta">
        <dt>Prazos vencidos</dt>
        <dd id="contador-vencidos">–</dd>
      </div>
      <div class="contador">
        <dt>Vencem hoje</dt>
        <dd id="contador-hoje">–</dd>
      </div>
      <div class="contador">
        <dt>Próximos 7 dias</dt>
        <dd id="contador-sete-dias">–</dd>
      </div>
      <div class="contador">
        <dt>Pautas da semana</dt>
        <dd id="contador-pautas">–</dd>
      </div>
    </dl>
    <section class="risco" aria-labelledby="risco-titulo">
      <h2 id="risco-titulo" class="risco-titulo">Risco operacional</h2>
      <p class="apoio risco-apoio">O que pode virar problema se ninguém olhar hoje. Toque num item para abrir a lista já filtrada.</p>
      <ul class="risco-lista">
        <li>
          <button type="button" class="risco-item" data-risco="sem-responsavel">
            <span class="risco-numero" id="risco-sem-responsavel">–</span>
            <span class="risco-texto"><strong>Prazos sem responsável</strong>
            <small>Sem dono, ninguém é cobrado.</small></span>
          </button>
        </li>
        <li>
          <button type="button" class="risco-item" data-risco="aguardando-conferencia">
            <span class="risco-numero" id="risco-aguardando-conferencia">–</span>
            <span class="risco-texto"><strong>Aguardando conferência</strong>
            <small>Data fatal ainda não conferida por outra pessoa.</small></span>
          </button>
        </li>
        <li>
          <button type="button" class="risco-item" data-risco="margem-vencida">
            <span class="risco-numero" id="risco-margem-vencida">–</span>
            <span class="risco-texto"><strong>Margem interna vencida</strong>
            <small>A margem passou, mas a data fatal ainda não: dá tempo de agir.</small></span>
          </button>
        </li>
        <li id="risco-publicacoes-item">
          <button type="button" class="risco-item" data-risco="publicacoes-pendentes">
            <span class="risco-numero" id="risco-publicacoes-pendentes">–</span>
            <span class="risco-texto"><strong>Publicações aguardando triagem</strong>
            <small>Publicação sem destino pode esconder um prazo.</small></span>
          </button>
        </li>
      </ul>
      <p id="risco-ok" class="risco-ok" hidden>Nenhum risco operacional agora: todo prazo aberto tem responsável e conferência em dia.</p>
    </section>
    <div id="painel-vazio" class="vazio" hidden>
      <p><strong>Nada por aqui ainda.</strong></p>
      <p>Comece pelos cadastros e lance os primeiros prazos e pautas nos módulos ao lado.</p>
    </div>
    <div class="painel-atalhos">
      <button type="button" class="botao-mini botao-mini-destaque" data-ir="prazos">Ver prazos</button>
      <button type="button" class="botao-mini" data-ir="calendario">Abrir calendário</button>
      <button type="button" class="botao-mini" data-ir="alertas">Resumo do dia</button>
    </div>`;

  container.addEventListener('click', (evento) => {
    const risco = evento.target.closest('[data-risco]');
    if (risco) {
      const destino = {
        'sem-responsavel': ['prazos', { filtroRisco: 'sem-responsavel' }],
        'aguardando-conferencia': ['prazos', { filtroRisco: 'pendente' }],
        'margem-vencida': ['prazos', { filtroRisco: 'margem-vencida' }],
        'publicacoes-pendentes': ['publicacoes', { filtroTriagem: 'pendente' }],
      }[risco.dataset.risco];
      if (destino) ctx.navegar(destino[0], destino[1]);
      return;
    }
    const botao = evento.target.closest('[data-ir]');
    if (botao) ctx.navegar(botao.dataset.ir);
  });

  const juridico = ctx.empresa?.segmento === 'juridico';
  container.querySelector('#risco-publicacoes-item').hidden = !juridico;

  let prazos = [];
  let pautas = [];
  let publicacoes = [];

  function renderizar() {
    const resumo = calcularResumo(prazos, pautas, publicacoes);
    container.querySelector('#contador-vencidos').textContent = resumo.vencidos;
    container.querySelector('#contador-hoje').textContent = resumo.vencemHoje;
    container.querySelector('#contador-sete-dias').textContent = resumo.proximosSeteDias;
    container.querySelector('#contador-pautas').textContent = resumo.pautasDaSemana;
    container.querySelector('#painel-vazio').hidden =
      !(resumo.totalPrazos === 0 && resumo.totalPautas === 0);

    const risco = resumo.risco;
    const itens = [
      ['#risco-sem-responsavel', risco.semResponsavel],
      ['#risco-aguardando-conferencia', risco.aguardandoConferencia],
      ['#risco-margem-vencida', risco.margemVencida],
      ['#risco-publicacoes-pendentes', risco.publicacoesPendentes],
    ];
    itens.forEach(([seletor, valor]) => {
      const el = container.querySelector(seletor);
      el.textContent = valor;
      el.closest('.risco-item').classList.toggle('risco-zero', valor === 0);
    });
    const totalRisco =
      risco.semResponsavel + risco.aguardandoConferencia + risco.margemVencida +
      (juridico ? risco.publicacoesPendentes : 0);
    container.querySelector('#risco-ok').hidden = totalRisco !== 0;
  }

  const cancelarPrazos = onSnapshot(
    collection(db, 'empresas', ctx.empresaId, 'prazos'),
    (snap) => {
      prazos = snap.docs.map((d) => d.data());
      renderizar();
    },
    (erro) => console.error(erro)
  );
  const cancelarPautas = onSnapshot(
    collection(db, 'empresas', ctx.empresaId, 'pautas'),
    (snap) => {
      pautas = snap.docs.map((d) => d.data());
      renderizar();
    },
    (erro) => console.error(erro)
  );

  const cancelarPublicacoes = juridico
    ? onSnapshot(
        collection(db, 'empresas', ctx.empresaId, 'publicacoes'),
        (snap) => {
          publicacoes = snap.docs.map((d) => d.data());
          renderizar();
        },
        (erro) => console.error(erro)
      )
    : () => {};

  return () => {
    cancelarPrazos();
    cancelarPautas();
    cancelarPublicacoes();
  };
}
