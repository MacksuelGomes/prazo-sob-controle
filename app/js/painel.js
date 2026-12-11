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
  const [prazosSnap, pautasSnap] = await Promise.all([
    getDocs(collection(db, 'empresas', empresaId, 'prazos')),
    getDocs(collection(db, 'empresas', empresaId, 'pautas')),
  ]);
  return calcularResumo(
    prazosSnap.docs.map((d) => d.data()),
    pautasSnap.docs.map((d) => d.data())
  );
}

export function calcularResumo(prazos, pautas) {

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
  };

  prazos.forEach((prazo) => {
    if (STATUS_ENCERRADOS.includes(prazo.status)) return;
    const dataFatal = paraData(prazo.dataFatal);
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
    const botao = evento.target.closest('[data-ir]');
    if (botao) ctx.navegar(botao.dataset.ir);
  });

  let prazos = [];
  let pautas = [];

  function renderizar() {
    const resumo = calcularResumo(prazos, pautas);
    container.querySelector('#contador-vencidos').textContent = resumo.vencidos;
    container.querySelector('#contador-hoje').textContent = resumo.vencemHoje;
    container.querySelector('#contador-sete-dias').textContent = resumo.proximosSeteDias;
    container.querySelector('#contador-pautas').textContent = resumo.pautasDaSemana;
    container.querySelector('#painel-vazio').hidden =
      !(resumo.totalPrazos === 0 && resumo.totalPautas === 0);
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

  return () => {
    cancelarPrazos();
    cancelarPautas();
  };
}
