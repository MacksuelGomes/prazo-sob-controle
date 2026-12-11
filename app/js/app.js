// Prazo sob Controle — ponto de entrada do app.
// Troca de telas conforme o estado de autenticação:
//   sem login            -> login / cadastro
//   logado sem empresa   -> criar empresa
//   logado com empresa   -> painel

import { configPendente } from './firebase-config.js';
import {
  observarAuth,
  entrarComEmail,
  cadastrarComEmail,
  entrarComGoogle,
  sair,
  mensagemDeErro,
} from './auth.js';
import {
  SEGMENTOS,
  buscarPerfil,
  buscarEmpresa,
  criarEmpresa,
  rotuloSegmento,
  rotuloPapel,
} from './empresa.js';
import { carregarResumo } from './painel.js';

const $ = (id) => document.getElementById(id);

const telas = {
  carregando: $('tela-carregando'),
  acesso: $('tela-acesso'),
  empresa: $('tela-empresa'),
  painel: $('tela-painel'),
};

let usuarioAtual = null;
let perfilAtual = null;

function mostrarTela(nome) {
  Object.entries(telas).forEach(([chave, el]) => {
    el.hidden = chave !== nome;
  });
}

function mostrarErro(id, mensagem) {
  const el = $(id);
  el.textContent = mensagem || '';
  el.hidden = !mensagem;
}

function travarFormulario(form, travar) {
  form.querySelectorAll('button, input, select').forEach((el) => {
    el.disabled = travar;
  });
}

// ---------- Acesso: login / cadastro ----------

function alternarAcesso(modo) {
  const cadastro = modo === 'cadastro';
  $('form-login').hidden = cadastro;
  $('form-cadastro').hidden = !cadastro;
  $('aba-login').classList.toggle('ativa', !cadastro);
  $('aba-cadastro').classList.toggle('ativa', cadastro);
  mostrarErro('erro-acesso', '');
}

$('aba-login').addEventListener('click', () => alternarAcesso('login'));
$('aba-cadastro').addEventListener('click', () => alternarAcesso('cadastro'));

$('form-login').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const form = evento.target;
  mostrarErro('erro-acesso', '');
  travarFormulario(form, true);
  try {
    await entrarComEmail($('login-email').value.trim(), $('login-senha').value);
    // A troca de tela acontece no observarAuth.
  } catch (erro) {
    mostrarErro('erro-acesso', mensagemDeErro(erro));
  } finally {
    travarFormulario(form, false);
  }
});

$('form-cadastro').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const form = evento.target;
  mostrarErro('erro-acesso', '');
  travarFormulario(form, true);
  try {
    await cadastrarComEmail(
      $('cadastro-nome').value.trim(),
      $('cadastro-email').value.trim(),
      $('cadastro-senha').value
    );
  } catch (erro) {
    mostrarErro('erro-acesso', mensagemDeErro(erro));
  } finally {
    travarFormulario(form, false);
  }
});

$('botao-google').addEventListener('click', async () => {
  mostrarErro('erro-acesso', '');
  try {
    await entrarComGoogle();
  } catch (erro) {
    mostrarErro('erro-acesso', mensagemDeErro(erro));
  }
});

// ---------- Criar empresa ----------

function preencherSegmentos() {
  const select = $('empresa-segmento');
  select.innerHTML = '';
  SEGMENTOS.forEach(({ valor, rotulo }) => {
    const opcao = document.createElement('option');
    opcao.value = valor;
    opcao.textContent = rotulo;
    select.appendChild(opcao);
  });
}

$('form-empresa').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!usuarioAtual) return;
  const form = evento.target;
  mostrarErro('erro-empresa', '');
  travarFormulario(form, true);
  try {
    await criarEmpresa(usuarioAtual, {
      nomeEmpresa: $('empresa-nome').value.trim(),
      segmento: $('empresa-segmento').value,
      nomeUsuario: $('empresa-usuario-nome').value.trim(),
    });
    await rotear(usuarioAtual);
  } catch (erro) {
    console.error(erro);
    mostrarErro('erro-empresa', 'Não foi possível criar a empresa. Tente de novo.');
  } finally {
    travarFormulario(form, false);
  }
});

$('botao-sair-empresa').addEventListener('click', () => sair());
$('botao-sair-painel').addEventListener('click', () => sair());

// ---------- Painel ----------

async function abrirPainel(perfil) {
  mostrarTela('painel');
  $('painel-empresa').textContent = 'Carregando…';
  $('painel-usuario').textContent = '';
  mostrarErro('erro-painel', '');

  try {
    const [empresa, resumo] = await Promise.all([
      buscarEmpresa(perfil.empresaId),
      carregarResumo(perfil.empresaId),
    ]);

    $('painel-empresa').textContent = empresa?.nome || 'Minha empresa';
    $('painel-segmento').textContent = rotuloSegmento(empresa?.segmento);
    $('painel-usuario').textContent =
      `${perfil.nome || perfil.email} · ${rotuloPapel(perfil.papel)}`;

    $('contador-vencidos').textContent = resumo.vencidos;
    $('contador-hoje').textContent = resumo.vencemHoje;
    $('contador-sete-dias').textContent = resumo.proximosSeteDias;
    $('contador-pautas').textContent = resumo.pautasDaSemana;

    $('painel-vazio').hidden = !(resumo.totalPrazos === 0 && resumo.totalPautas === 0);
  } catch (erro) {
    console.error(erro);
    mostrarErro('erro-painel', 'Não foi possível carregar o painel. Recarregue a página.');
  }
}

// ---------- Roteamento por estado de autenticação ----------

async function rotear(usuario) {
  usuarioAtual = usuario;

  if (!usuario) {
    perfilAtual = null;
    mostrarTela('acesso');
    return;
  }

  mostrarTela('carregando');
  try {
    perfilAtual = await buscarPerfil(usuario.uid);
  } catch (erro) {
    console.error(erro);
    perfilAtual = null;
  }

  if (!perfilAtual || !perfilAtual.empresaId) {
    // Logado, mas ainda sem empresa: completa o cadastro.
    $('empresa-usuario-nome').value = usuario.displayName || '';
    mostrarTela('empresa');
    return;
  }

  await abrirPainel(perfilAtual);
}

// ---------- Início ----------

preencherSegmentos();

if (configPendente) {
  $('aviso-config').hidden = false;
  mostrarTela('acesso');
  document
    .querySelectorAll('#tela-acesso button, #tela-acesso input')
    .forEach((el) => {
      el.disabled = true;
    });
} else {
  observarAuth((usuario) => {
    rotear(usuario).catch((erro) => console.error(erro));
  });
}
