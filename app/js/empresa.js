// Empresa e perfil do usuário — Prazo sob Controle
// Modelo de dados conforme 09-arquitetura-saas-multiempresa.md:
//   usuarios/{uid}        { nome, email, empresaId, papel, ativo, criadoEm }
//   empresas/{empresaId}  { nome, segmento, plano, status, donoUid, criadoEm }
// Tudo que é da empresa mora em empresas/{empresaId}/... (isolamento estrutural).

import {
  doc,
  getDoc,
  collection,
  writeBatch,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';

export const SEGMENTOS = [
  { valor: 'juridico', rotulo: 'Jurídico' },
  { valor: 'contabil', rotulo: 'Contábil / administrativo' },
  { valor: 'imobiliario', rotulo: 'Imobiliário' },
  { valor: 'clinica', rotulo: 'Clínicas e consultórios' },
  { valor: 'outro', rotulo: 'Outro serviço com prazos' },
];

export const PAPEIS = {
  dono: 'Dono',
  admin: 'Admin',
  gestor: 'Gestor',
  operador: 'Operador',
  leitura: 'Leitura',
};

export function rotuloSegmento(valor) {
  return SEGMENTOS.find((s) => s.valor === valor)?.rotulo || valor || '—';
}

export function rotuloPapel(valor) {
  return PAPEIS[valor] || valor || '—';
}

// Perfil do usuário em usuarios/{uid}; null se ainda não existe
// (usuário recém-cadastrado, sem empresa).
export async function buscarPerfil(uid) {
  const snap = await getDoc(doc(db, 'usuarios', uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}

export async function buscarEmpresa(empresaId) {
  const snap = await getDoc(doc(db, 'empresas', empresaId));
  return snap.exists() ? { id: empresaId, ...snap.data() } : null;
}

// Cria a empresa e o perfil do dono numa escrita só (batch):
// ou grava os dois documentos, ou nenhum.
export async function criarEmpresa(usuario, { nomeEmpresa, segmento, nomeUsuario }) {
  const empresaRef = doc(collection(db, 'empresas'));
  const usuarioRef = doc(db, 'usuarios', usuario.uid);

  const lote = writeBatch(db);
  lote.set(empresaRef, {
    nome: nomeEmpresa,
    segmento,
    plano: 'essencial',
    status: 'ativo',
    donoUid: usuario.uid,
    criadoEm: serverTimestamp(),
  });
  lote.set(usuarioRef, {
    nome: nomeUsuario || usuario.displayName || '',
    email: usuario.email || '',
    empresaId: empresaRef.id,
    papel: 'dono',
    ativo: true,
    criadoEm: serverTimestamp(),
  });
  await lote.commit();

  return empresaRef.id;
}
