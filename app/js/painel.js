// Painel inicial — Prazo sob Controle
// Contadores lidos de empresas/{empresaId}/prazos e /pautas.

import {
  collection,
  getDocs,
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

  prazosSnap.forEach((docSnap) => {
    const prazo = docSnap.data();
    if (STATUS_ENCERRADOS.includes(prazo.status)) return;
    const dataFatal = paraData(prazo.dataFatal);
    if (!dataFatal) return;
    resumo.totalPrazos += 1;
    if (dataFatal < hoje) resumo.vencidos += 1;
    else if (dataFatal < amanha) resumo.vencemHoje += 1;
    else if (dataFatal <= emSeteDias) resumo.proximosSeteDias += 1;
  });

  pautasSnap.forEach((docSnap) => {
    const pauta = docSnap.data();
    const dataHora = paraData(pauta.dataHora);
    if (!dataHora) return;
    resumo.totalPautas += 1;
    if (dataHora >= segunda && dataHora < domingoFim) {
      resumo.pautasDaSemana += 1;
    }
  });

  return resumo;
}
