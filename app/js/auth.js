// Autenticação — Prazo sob Controle
// Login e cadastro por e-mail/senha e login com Google (Firebase Auth).

import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signInWithPopup,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signOut,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { auth } from './firebase-config.js';

// Observa o estado de login. callback recebe o usuário ou null.
export function observarAuth(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}

export async function entrarComEmail(email, senha) {
  const credencial = await signInWithEmailAndPassword(auth, email, senha);
  return credencial.user;
}

export async function cadastrarComEmail(nome, email, senha) {
  const credencial = await createUserWithEmailAndPassword(auth, email, senha);
  if (nome) {
    await updateProfile(credencial.user, { displayName: nome });
  }
  return credencial.user;
}

export async function entrarComGoogle() {
  const provedor = new GoogleAuthProvider();
  const credencial = await signInWithPopup(auth, provedor);
  return credencial.user;
}

// Envia o e-mail de redefinição de senha do Firebase Auth.
export async function redefinirSenha(email) {
  await sendPasswordResetEmail(auth, email);
}

export async function sair() {
  await signOut(auth);
}

// Traduz os códigos de erro mais comuns do Firebase Auth para pt-BR.
export function mensagemDeErro(erro) {
  const mensagens = {
    'auth/invalid-email': 'E-mail inválido. Confira e tente de novo.',
    'auth/missing-password': 'Informe a senha.',
    'auth/weak-password': 'Senha muito fraca. Use pelo menos 6 caracteres.',
    'auth/email-already-in-use': 'Este e-mail já tem conta. Faça login.',
    'auth/user-not-found': 'Conta não encontrada para este e-mail.',
    'auth/wrong-password': 'Senha incorreta.',
    'auth/invalid-credential': 'E-mail ou senha incorretos.',
    'auth/too-many-requests': 'Muitas tentativas. Aguarde um pouco e tente de novo.',
    'auth/popup-closed-by-user': 'A janela do Google foi fechada antes de concluir.',
    'auth/popup-blocked': 'O navegador bloqueou a janela do Google. Libere pop-ups e tente de novo.',
    'auth/network-request-failed': 'Falha de conexão. Verifique sua internet.',
    'auth/missing-email': 'Informe o e-mail para receber o link de redefinição.',
  };
  return mensagens[erro?.code] || 'Algo deu errado. Tente de novo em instantes.';
}
