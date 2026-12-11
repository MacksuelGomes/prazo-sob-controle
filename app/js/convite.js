// Convite por link — aceite de entrada na empresa.
//
// Formato do link (gerado no módulo Equipe):
//   #convite={empresaId}/{conviteId}&papel={papel}&email={email}
//
// Por que papel/e-mail viajam no link: as regras atuais do Firestore só
// deixam ler empresas/{id}/convites quem já é membro da empresa, então
// quem foi convidado ainda não consegue ler o próprio convite para
// descobrir o papel. O link carrega esses dados e o aceite cria
// usuarios/{uid} (permitido: cada um cria o próprio perfil).
//
// Limitação conhecida (documentada no README, com o texto de regras
// sugerido): como o papel vem do link, um link adulterado poderia
// pedir papel maior. A correção definitiva é publicar as regras que
// validam o aceite contra o documento do convite no servidor.

import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { PAPEIS } from './empresa.js';

// Lê o convite do hash da URL. Retorna null se não houver convite.
export function conviteDaUrl() {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash.startsWith('convite=')) return null;
  const params = new URLSearchParams(hash);
  const caminho = params.get('convite') || '';
  const [empresaId, conviteId] = caminho.split('/');
  if (!empresaId || !conviteId) return null;
  const papel = params.get('papel') || 'operador';
  return {
    empresaId,
    conviteId,
    papel: PAPEIS[papel] && papel !== 'dono' ? papel : 'operador',
    email: (params.get('email') || '').toLowerCase(),
  };
}

export function limparConviteDaUrl() {
  if (window.location.hash.startsWith('#convite=')) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}

// Monta o link copiável de um convite pendente.
export function linkDoConvite(empresaId, convite) {
  const base = `${window.location.origin}${window.location.pathname}`;
  const params = new URLSearchParams({
    papel: convite.papel || 'operador',
    email: convite.email || '',
  });
  return `${base}#convite=${empresaId}/${convite.id}&${params.toString()}`;
}

// Tenta ler o convite e o nome da empresa. Com as regras atuais isso
// falha para quem ainda não é membro — nesse caso devolve nulls e a
// tela de aceite usa texto genérico, sem quebrar.
export async function detalhesDoConvite(convite) {
  let nomeEmpresa = '';
  let dadosConvite = null;
  try {
    const snap = await getDoc(
      doc(db, 'empresas', convite.empresaId, 'convites', convite.conviteId)
    );
    if (snap.exists()) dadosConvite = snap.data();
  } catch (erro) {
    console.warn('Convite não legível antes do aceite (regras atuais):', erro?.code);
  }
  try {
    const snap = await getDoc(doc(db, 'empresas', convite.empresaId));
    if (snap.exists()) nomeEmpresa = snap.data().nome || '';
  } catch (erro) {
    console.warn('Empresa não legível antes do aceite (regras atuais):', erro?.code);
  }
  return { nomeEmpresa, dadosConvite };
}

// Aceita o convite: cria/atualiza usuarios/{uid} já ligado à empresa.
// Marcar o convite como aceito é best-effort: com as regras atuais quem
// acabou de entrar já é membro e a escrita passa a ser permitida, mas
// se falhar, a entrada na empresa não é desfeita por isso.
export async function aceitarConvite(usuario, convite, { nomeUsuario } = {}) {
  const emailConta = (usuario.email || '').toLowerCase();
  if (convite.email && emailConta && convite.email !== emailConta) {
    throw new Error(
      `Este convite foi feito para ${convite.email}, mas você entrou como ${emailConta}. ` +
      'Saia e entre com o e-mail convidado, ou peça um novo convite.'
    );
  }

  const { dadosConvite } = await detalhesDoConvite(convite);
  if (dadosConvite) {
    if ((dadosConvite.status || 'pendente') !== 'pendente') {
      throw new Error('Este convite já foi aceito ou cancelado. Peça um novo convite à equipe.');
    }
    if (dadosConvite.email && emailConta && dadosConvite.email.toLowerCase() !== emailConta) {
      throw new Error(
        `Este convite foi feito para ${dadosConvite.email}, mas você entrou como ${emailConta}.`
      );
    }
  }

  // Papel do documento do convite, quando legível, manda mais que o do link.
  const papel = dadosConvite?.papel && PAPEIS[dadosConvite.papel] && dadosConvite.papel !== 'dono'
    ? dadosConvite.papel
    : convite.papel;

  await setDoc(
    doc(db, 'usuarios', usuario.uid),
    {
      nome: nomeUsuario || usuario.displayName || '',
      email: usuario.email || convite.email || '',
      empresaId: convite.empresaId,
      papel,
      ativo: true,
      conviteId: convite.conviteId,
      criadoEm: serverTimestamp(),
    },
    { merge: true }
  );

  try {
    await updateDoc(doc(db, 'empresas', convite.empresaId, 'convites', convite.conviteId), {
      status: 'aceito',
      aceitoPor: usuario.uid,
      aceitoEm: serverTimestamp(),
    });
  } catch (erro) {
    console.warn('Não foi possível marcar o convite como aceito:', erro?.code);
  }

  limparConviteDaUrl();
  return papel;
}
