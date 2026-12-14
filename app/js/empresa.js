// Empresa e perfil do usuário — Dux Jurídico
// Modelo de dados conforme 09-arquitetura-saas-multiempresa.md:
//   usuarios/{uid}        { nome, email, empresaId, papel, ativo, criadoEm }
//   empresas/{empresaId}  { nome, segmento, plano, status, donoUid, criadoEm,
//                           trialInicioEm, trialFimEm }
// Empresa nova nasce no plano Essencial, em trial gratuito de 14 dias
// (ver plano.js). Contratação/upgrade é manual e muda plano/status fora
// do app do cliente; aqui só nome/segmento/feriados são editáveis.
// Tudo que é da empresa mora em empresas/{empresaId}/... (isolamento estrutural).

import {
  doc,
  getDoc,
  getDocs,
  updateDoc,
  collection,
  query,
  where,
  setDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { camposTrialNovaEmpresa } from './plano.js';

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

// Cria a empresa e depois o perfil do dono, em sequência: assim as
// regras de segurança conseguem validar que o dono é dono da empresa
// recém-criada (num batch, a empresa ainda não existe para as regras).
export async function criarEmpresa(usuario, { nomeEmpresa, segmento, nomeUsuario }) {
  const empresaRef = doc(collection(db, 'empresas'));
  const usuarioRef = doc(db, 'usuarios', usuario.uid);

  await setDoc(empresaRef, {
    nome: nomeEmpresa,
    segmento,
    // plano 'essencial', status 'trial', trialInicioEm e trialFimEm
    // (14 dias corridos a partir da criação, sem cartão).
    ...camposTrialNovaEmpresa(),
    donoUid: usuario.uid,
    criadoEm: serverTimestamp(),
  });
  await setDoc(usuarioRef, {
    nome: nomeUsuario || usuario.displayName || '',
    email: usuario.email || '',
    empresaId: empresaRef.id,
    papel: 'dono',
    ativo: true,
    criadoEm: serverTimestamp(),
  });

  return empresaRef.id;
}

// Rótulo do módulo de cadastros conforme o segmento.
export const ROTULOS_CADASTRO = {
  juridico: { plural: 'Processos', singular: 'processo', identificador: 'Número CNJ' },
  contabil: { plural: 'Clientes', singular: 'cliente', identificador: 'CNPJ/CPF' },
  imobiliario: { plural: 'Imóveis e contratos', singular: 'imóvel/contrato', identificador: 'Código do imóvel' },
  clinica: { plural: 'Pacientes', singular: 'paciente', identificador: 'Prontuário/convênio' },
  outro: { plural: 'Cadastros', singular: 'cadastro', identificador: 'Identificador' },
};

export function rotuloCadastro(segmento) {
  return ROTULOS_CADASTRO[segmento] || ROTULOS_CADASTRO.outro;
}

// Membros da empresa (usuarios com o mesmo empresaId).
export async function listarMembros(empresaId) {
  const consulta = query(
    collection(db, 'usuarios'),
    where('empresaId', '==', empresaId)
  );
  const snap = await getDocs(consulta);
  const membros = [];
  snap.forEach((docSnap) => membros.push({ uid: docSnap.id, ...docSnap.data() }));
  membros.sort((a, b) => (a.nome || a.email || '').localeCompare(b.nome || b.email || ''));
  return membros;
}

// Atualiza dados editáveis da empresa — nome/segmento/feriadosExtras
// (regras: só dono/admin). Plano/status/trial não passam por aqui:
// mudam na contratação manual, fora do app do cliente.
export async function atualizarEmpresa(empresaId, dados) {
  await updateDoc(doc(db, 'empresas', empresaId), dados);
}
