// ============================================================
// Configuração do Firebase — Prazo sob Controle
// ------------------------------------------------------------
// Projeto Firebase "Prazo sob Controle" (prazo-sob-controle),
// criado em 11/12/2026. Estes valores são identificadores
// públicos do app web; a segurança vem das regras do Firestore.
//
// Enquanto os valores começarem com "PENDENTE", o app mostra
// o aviso de "configuração pendente" em vez de tentar conectar.
// ============================================================

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

export const firebaseConfig = {
  apiKey: 'AIzaSyAZreSBTIbIykDi_Aq8fV9kIeg4mmhZKeg',
  authDomain: 'prazo-sob-controle.firebaseapp.com',
  projectId: 'prazo-sob-controle',
  storageBucket: 'prazo-sob-controle.firebasestorage.app',
  messagingSenderId: '825254352888',
  appId: '1:825254352888:web:67b4350d4b0787a9b2a80d',
};

// true enquanto a configuração real não foi colada acima.
export const configPendente = Object.values(firebaseConfig).some(
  (valor) => typeof valor === 'string' && valor.startsWith('PENDENTE')
);

// Só inicializa com configuração real; com o placeholder,
// auth/db ficam null e a interface mostra o aviso amigável.
let app = null;
let auth = null;
let db = null;
let storage = null;

if (!configPendente) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  storage = getStorage(app);
}

export { app, auth, db, storage };
