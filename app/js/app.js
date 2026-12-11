// Prazo sob Controle — ponto de entrada e roteador do app.
// Telas conforme o estado de autenticação:
//   sem login            -> login / cadastro
//   logado sem empresa   -> criar empresa
//   logado com empresa   -> área logada com navegação por módulos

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
  listarMembros,
  rotuloSegmento,
  rotuloPapel,
  rotuloCadastro,
} from './empresa.js';
import { montarPainel } from './painel.js';
import { montarCadastros } from './cadastros.js';
import { montarPrazos } from './prazos.js';
import { montarPautas } from './pautas.js';
import { montarPublicacoes } from './publicacoes.js';
import { montarDocumentos } from './documentos.js';
import { montarCalendario } from './calendario.js';
import { montarEquipe } from './equipe.js';
import { montarImportacao } from './importacao.js';
import { montarHistorico, montarAlertas } from './historico.js';
import { montarCompleto, MODULOS_COMPLETO } from './completo.js';
import { montarConfiguracoes } from './configuracoes.js';
import { esc, fecharModal } from './ui.js';

const $ = (id) => document.getElementById(id);

const telas = {
  carregando: $('tela-carregando'),
  acesso: $('tela-acesso'),
  empresa: $('tela-empresa'),
  app: $('tela-app'),
};

let usuarioAtual = null;
let perfilAtual = null;
let empresaAtual = null;
let membrosAtuais = [];
let moduloAtual = 'painel';
let desmontarModulo = null;

// Definição dos módulos da navegação. `somenteJuridico` esconde o item
// fora do segmento jurídico; `completo` marca o selo do plano.
function definicaoModulos() {
  const rotulos = rotuloCadastro(empresaAtual?.segmento);
  return [
    { chave: 'painel', rotulo: 'Painel', montar: montarPainel, grupo: 'Operação' },
    { chave: 'calendario', rotulo: 'Calendário', montar: montarCalendario, grupo: 'Operação' },
    { chave: 'cadastros', rotulo: rotulos.plural, montar: montarCadastros, grupo: 'Operação' },
    { chave: 'prazos', rotulo: 'Prazos', montar: montarPrazos, grupo: 'Operação' },
    { chave: 'pautas', rotulo: 'Pautas', montar: montarPautas, grupo: 'Operação' },
    { chave: 'publicacoes', rotulo: 'Publicações', montar: montarPublicacoes, somenteJuridico: true, grupo: 'Operação' },
    { chave: 'documentos', rotulo: 'Documentos', montar: montarDocumentos, grupo: 'Operação' },
    { chave: 'equipe', rotulo: 'Equipe', montar: montarEquipe, grupo: 'Gestão' },
    { chave: 'importacao', rotulo: 'Importação', montar: montarImportacao, grupo: 'Gestão' },
    { chave: 'historico', rotulo: 'Histórico', montar: montarHistorico, grupo: 'Gestão' },
    { chave: 'alertas', rotulo: 'Alertas', montar: montarAlertas, grupo: 'Gestão' },
    ...Object.entries(MODULOS_COMPLETO).map(([chave, modulo]) => ({
      chave,
      rotulo: modulo.titulo,
      montar: montarCompleto(chave),
      completo: true,
      grupo: 'Completo',
    })),
    { chave: 'configuracoes', rotulo: 'Configurações', montar: montarConfiguracoes, grupo: 'rodape' },
  ].filter(
    (modulo) => !modulo.somenteJuridico || empresaAtual?.segmento === 'juridico'
  );
}

function mostrarTela(nome) {
  Object.entries(telas).forEach(([chave, el]) => {
    el.hidden = chave !== nome;
  });
  document.body.classList.toggle('logado', nome === 'app');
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

// ---------- Contexto compartilhado com os módulos ----------

function contexto() {
  return {
    empresaId: perfilAtual.empresaId,
    empresa: empresaAtual,
    perfil: perfilAtual,
    usuario: usuarioAtual,
    membros: membrosAtuais,
    podeEscrever: perfilAtual.papel !== 'leitura' && perfilAtual.ativo !== false,
    navegar,
    sair,
    recarregarEmpresa,
  };
}

function navegar(chave, params = {}) {
  const modulos = definicaoModulos();
  const modulo = modulos.find((m) => m.chave === chave) || modulos[0];
  moduloAtual = modulo.chave;
  fecharModal();
  if (desmontarModulo) {
    try { desmontarModulo(); } catch (erro) { console.warn(erro); }
    desmontarModulo = null;
  }
  document.querySelectorAll('#navegacao .nav-item').forEach((item) => {
    const ativo = item.dataset.modulo === modulo.chave;
    item.classList.toggle('ativo', ativo);
    if (ativo) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  const container = $('modulo-conteudo');
  container.innerHTML = '';
  desmontarModulo = modulo.montar(container, contexto(), params) || null;
  window.scrollTo({ top: 0 });
}

function renderizarNavegacao() {
  const nav = $('navegacao');
  let grupoAtual = null;
  nav.innerHTML = definicaoModulos()
    .map((modulo) => {
      const cabecalho =
        modulo.grupo && modulo.grupo !== 'rodape' && modulo.grupo !== grupoAtual
          ? `<p class="nav-grupo" aria-hidden="true">${esc(modulo.grupo)}</p>`
          : '';
      grupoAtual = modulo.grupo;
      return `${cabecalho}
      <button type="button" class="nav-item ${modulo.grupo === 'rodape' ? 'nav-rodape' : ''} ${modulo.chave === moduloAtual ? 'ativo' : ''}"
        data-modulo="${modulo.chave}" ${modulo.chave === moduloAtual ? 'aria-current="page"' : ''}>
        <span>${esc(modulo.rotulo)}</span>
        ${modulo.completo ? '<span class="nav-selo">Completo</span>' : ''}
      </button>`;
    })
    .join('');
}

$('navegacao').addEventListener('click', (evento) => {
  const item = evento.target.closest('[data-modulo]');
  if (item) navegar(item.dataset.modulo);
});

async function recarregarEmpresa() {
  empresaAtual = await buscarEmpresa(perfilAtual.empresaId);
  membrosAtuais = await listarMembros(perfilAtual.empresaId).catch(() => membrosAtuais);
  preencherCabecalho();
  renderizarNavegacao();
  navegar(moduloAtual);
}

function preencherCabecalho() {
  $('app-empresa').textContent = empresaAtual?.nome || 'Minha empresa';
  $('app-segmento').textContent = rotuloSegmento(empresaAtual?.segmento);
  $('app-plano').textContent = `plano ${empresaAtual?.plano || 'essencial'}`;
  $('app-usuario').textContent =
    `${perfilAtual.nome || perfilAtual.email} · ${rotuloPapel(perfilAtual.papel)}`;
}

async function abrirApp() {
  mostrarTela('carregando');
  const [empresa, membros] = await Promise.all([
    buscarEmpresa(perfilAtual.empresaId),
    listarMembros(perfilAtual.empresaId).catch(() => []),
  ]);
  empresaAtual = empresa;
  membrosAtuais = membros;
  preencherCabecalho();
  renderizarNavegacao();
  mostrarTela('app');
  navegar('painel');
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
$('botao-sair-app').addEventListener('click', () => sair());

// ---------- Roteamento por estado de autenticação ----------

async function rotear(usuario) {
  usuarioAtual = usuario;

  if (!usuario) {
    perfilAtual = null;
    empresaAtual = null;
    if (desmontarModulo) {
      try { desmontarModulo(); } catch (erro) { console.warn(erro); }
      desmontarModulo = null;
    }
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
    $('empresa-usuario-nome').value = usuario.displayName || '';
    mostrarTela('empresa');
    return;
  }

  await abrirApp();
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
