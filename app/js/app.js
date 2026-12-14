// Dux Jurídico — ponto de entrada e roteador do app.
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
  redefinirSenha,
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
import { montarFinanceiro } from './financeiro.js';
import { montarRelatorios } from './relatorios.js';
import {
  conviteDaUrl,
  limparConviteDaUrl,
  detalhesDoConvite,
  aceitarConvite,
} from './convite.js';
import { montarConfiguracoes } from './configuracoes.js';
import { estadoAssinatura } from './plano.js';
import { esc, fecharModal } from './ui.js';

const $ = (id) => document.getElementById(id);

const telas = {
  carregando: $('tela-carregando'),
  acesso: $('tela-acesso'),
  convite: $('tela-convite'),
  empresa: $('tela-empresa'),
  app: $('tela-app'),
};

let usuarioAtual = null;
let perfilAtual = null;
let empresaAtual = null;
let membrosAtuais = [];
let moduloAtual = 'painel';
let desmontarModulo = null;
// Grupo do menu aberto no acordeão (só na sessão). null = ainda não
// escolhido, abre o grupo do módulo ativo; '' = todos fechados.
let grupoAberto = null;
let menuAberto = false;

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
    { chave: 'financeiro', rotulo: 'Financeiro', montar: montarFinanceiro, completo: true, grupo: 'Completo' },
    { chave: 'relatorios', rotulo: 'Relatórios', montar: montarRelatorios, completo: true, grupo: 'Completo' },
    ...Object.entries(MODULOS_COMPLETO).map(([chave, modulo]) => ({
      chave,
      rotulo: modulo.titulo,
      montar: montarCompleto(chave),
      completo: true,
      grupo: 'Completo',
    })),
    { chave: 'configuracoes', rotulo: 'Configurações', montar: montarConfiguracoes, grupo: 'Configurações' },
  ].filter(
    (modulo) => !modulo.somenteJuridico || empresaAtual?.segmento === 'juridico'
  );
}

function mostrarTela(nome) {
  Object.entries(telas).forEach(([chave, el]) => {
    el.hidden = chave !== nome;
  });
  document.body.classList.toggle('logado', nome === 'app');
  if (nome !== 'app') fecharMenu();
}

function mostrarErro(id, mensagem) {
  const el = $(id);
  el.textContent = mensagem || '';
  el.hidden = !mensagem;
}

function mostrarSucesso(id, mensagem) {
  const el = $(id);
  if (!el) return;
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
  const assinatura = estadoAssinatura(empresaAtual);
  const somenteLeituraAssinatura = ['trial_expirado', 'inadimplente', 'cancelado'].includes(assinatura.status);
  return {
    assinatura,
    empresaId: perfilAtual.empresaId,
    empresa: empresaAtual,
    perfil: perfilAtual,
    usuario: usuarioAtual,
    membros: membrosAtuais,
    podeEscrever: perfilAtual.papel !== 'leitura' && perfilAtual.ativo !== false && !somenteLeituraAssinatura,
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
  // O grupo do módulo ativo fica aberto no acordeão.
  grupoAberto = modulo.grupo;
  atualizarAcordeao();
  const container = $('modulo-conteudo');
  container.innerHTML = '';
  const assinatura = estadoAssinatura(empresaAtual);
  if (['trial_expirado', 'inadimplente', 'cancelado'].includes(assinatura.status)) {
    container.innerHTML = '<div class="aviso"><strong>Assinatura pendente:</strong> o ambiente está em somente leitura. Seus dados continuam visíveis e exportáveis; regularize em Configurações &gt; Plano para voltar a editar.</div>';
  } else if (assinatura.status === 'trial' && assinatura.diasRestantes !== null && assinatura.diasRestantes <= 3) {
    container.innerHTML = `<div class="aviso"><strong>Beta gratuito:</strong> restam ${assinatura.diasRestantes} dia(s). Veja os planos em Configurações &gt; Plano.</div>`;
  }
  desmontarModulo = modulo.montar(container, contexto(), params) || null;
  window.scrollTo({ top: 0 });
}

// ---------- Navegação: grupos em acordeão ----------
// Um grupo aberto por vez, para o menu não ficar enorme de primeira.
// Vale para a lateral do desktop e para a gaveta do celular (mesmo DOM).

function slugGrupo(grupo) {
  return grupo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
}

function grupoDoModuloAtual() {
  const modulo = definicaoModulos().find((m) => m.chave === moduloAtual);
  return modulo ? modulo.grupo : null;
}

function renderizarNavegacao() {
  const nav = $('navegacao');
  if (grupoAberto === null) grupoAberto = grupoDoModuloAtual();

  // Agrupa preservando a ordem de definição dos módulos.
  const grupos = [];
  definicaoModulos().forEach((modulo) => {
    let grupo = grupos.find((g) => g.nome === modulo.grupo);
    if (!grupo) {
      grupo = { nome: modulo.grupo, modulos: [] };
      grupos.push(grupo);
    }
    grupo.modulos.push(modulo);
  });

  nav.innerHTML = grupos
    .map((grupo) => {
      const slug = slugGrupo(grupo.nome);
      const aberto = grupo.nome === grupoAberto;
      const itens = grupo.modulos
        .map(
          (modulo) => `
          <button type="button" class="nav-item ${modulo.chave === moduloAtual ? 'ativo' : ''}"
            data-modulo="${modulo.chave}" ${modulo.chave === moduloAtual ? 'aria-current="page"' : ''}>
            <span>${esc(modulo.rotulo)}</span>
            ${modulo.completo ? '<span class="nav-selo">Completo</span>' : ''}
          </button>`
        )
        .join('');
      return `
      <div class="nav-grupo-bloco ${aberto ? 'aberto' : ''}" data-grupo="${esc(grupo.nome)}">
        <button type="button" class="nav-grupo-cabecalho" data-grupo-cabecalho="${esc(grupo.nome)}"
          aria-expanded="${aberto}" aria-controls="nav-painel-${slug}">
          <span>${esc(grupo.nome)}</span>
          <svg class="nav-grupo-seta" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <div class="nav-grupo-painel" id="nav-painel-${slug}" role="group" aria-label="${esc(grupo.nome)}">
          <div class="nav-grupo-itens">${itens}</div>
        </div>
      </div>`;
    })
    .join('');
}

// Reflete grupoAberto no DOM sem remontar o menu (animação suave).
function atualizarAcordeao() {
  document.querySelectorAll('#navegacao .nav-grupo-bloco').forEach((bloco) => {
    const aberto = bloco.dataset.grupo === grupoAberto;
    bloco.classList.toggle('aberto', aberto);
    const cabecalho = bloco.querySelector('[data-grupo-cabecalho]');
    if (cabecalho) cabecalho.setAttribute('aria-expanded', String(aberto));
  });
}

function alternarGrupo(nome) {
  grupoAberto = grupoAberto === nome ? '' : nome;
  atualizarAcordeao();
}

// ---------- Menu do celular: gaveta lateral ----------

function abrirMenu() {
  menuAberto = true;
  document.body.classList.add('menu-aberto');
  $('menu-fundo').hidden = false;
  $('botao-menu').setAttribute('aria-expanded', 'true');
  $('botao-menu').setAttribute('aria-label', 'Fechar menu');
  $('botao-fechar-menu').focus();
}

function fecharMenu(devolverFoco = false) {
  if (!menuAberto) return;
  menuAberto = false;
  document.body.classList.remove('menu-aberto');
  $('menu-fundo').hidden = true;
  $('botao-menu').setAttribute('aria-expanded', 'false');
  $('botao-menu').setAttribute('aria-label', 'Abrir menu');
  if (devolverFoco) $('botao-menu').focus();
}

$('botao-menu').addEventListener('click', () => {
  if (menuAberto) fecharMenu(true);
  else abrirMenu();
});
$('botao-fechar-menu').addEventListener('click', () => fecharMenu(true));
$('menu-fundo').addEventListener('click', () => fecharMenu(true));
document.addEventListener('keydown', (evento) => {
  if (evento.key === 'Escape' && menuAberto) fecharMenu(true);
});
window.addEventListener('resize', () => {
  if (window.innerWidth > 860) fecharMenu();
});

$('navegacao').addEventListener('click', (evento) => {
  const cabecalho = evento.target.closest('[data-grupo-cabecalho]');
  if (cabecalho) {
    alternarGrupo(cabecalho.dataset.grupoCabecalho);
    return;
  }
  const item = evento.target.closest('[data-modulo]');
  if (item) {
    fecharMenu();
    navegar(item.dataset.modulo);
  }
});

async function recarregarEmpresa() {
  empresaAtual = await buscarEmpresa(perfilAtual.empresaId);
  membrosAtuais = await listarMembros(perfilAtual.empresaId).catch(() => membrosAtuais);
  preencherCabecalho();
  renderizarNavegacao();
  navegar(moduloAtual);
}

function preencherCabecalho() {
  $('app-empresa').textContent = empresaAtual?.nome || 'Meu escritório';
  $('app-empresa-movel').textContent = empresaAtual?.nome || 'Meu escritório';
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
  mostrarSucesso('sucesso-acesso', '');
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

$('botao-esqueci-senha').addEventListener('click', async () => {
  mostrarErro('erro-acesso', '');
  mostrarSucesso('sucesso-acesso', '');
  const email = $('login-email').value.trim();
  if (!email) {
    mostrarErro('erro-acesso', 'Informe o e-mail acima para receber o link de redefinição de senha.');
    $('login-email').focus();
    return;
  }
  const botao = $('botao-esqueci-senha');
  botao.disabled = true;
  try {
    await redefinirSenha(email);
    // Mensagem neutra de propósito: não confirma se o e-mail tem conta.
    mostrarSucesso(
      'sucesso-acesso',
      'Se houver uma conta com esse e-mail, enviamos um link para redefinir a senha. Confira sua caixa de entrada e o spam.'
    );
  } catch (erro) {
    mostrarErro('erro-acesso', mensagemDeErro(erro));
  } finally {
    botao.disabled = false;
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
  // Foco jurídico: o campo é oculto e já vem com "juridico".
  // Se um dia voltar a ser <select>, repovoa com todos os segmentos.
  const campo = $('empresa-segmento');
  if (campo.tagName !== 'SELECT') {
    campo.value = 'juridico';
    return;
  }
  campo.innerHTML = '';
  SEGMENTOS.forEach(({ valor, rotulo }) => {
    const opcao = document.createElement('option');
    opcao.value = valor;
    opcao.textContent = rotulo;
    campo.appendChild(opcao);
  });
  campo.value = 'juridico';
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
    mostrarErro('erro-empresa', 'Não foi possível criar o escritório. Tente de novo.');
  } finally {
    travarFormulario(form, false);
  }
});

$('botao-sair-empresa').addEventListener('click', () => sair());
$('botao-sair-app').addEventListener('click', () => sair());

// ---------- Aceitar convite ----------

let conviteAtual = conviteDaUrl();

async function mostrarAceiteConvite() {
  $('convite-nome').value = usuarioAtual?.displayName || '';
  mostrarErro('erro-convite', '');
  mostrarTela('convite');
  // Nome da empresa/papel podem não ser legíveis antes do aceite
  // (regras atuais); nesse caso fica o texto genérico.
  const { nomeEmpresa } = await detalhesDoConvite(conviteAtual);
  const papel = rotuloPapel(conviteAtual.papel);
  $('convite-descricao').textContent = nomeEmpresa
    ? `Você foi convidado para entrar em ${nomeEmpresa} como ${papel}. ` +
      'Ao aceitar, você passa a ver processos, prazos e pautas desse escritório.'
    : `Você foi convidado para entrar num escritório no Dux Jurídico como ${papel}. ` +
      'Ao aceitar, você passa a ver processos, prazos e pautas desse escritório.';
}

$('form-convite').addEventListener('submit', async (evento) => {
  evento.preventDefault();
  if (!usuarioAtual || !conviteAtual) return;
  const form = evento.target;
  mostrarErro('erro-convite', '');
  travarFormulario(form, true);
  try {
    await aceitarConvite(usuarioAtual, conviteAtual, {
      nomeUsuario: $('convite-nome').value.trim(),
    });
    conviteAtual = null;
    await rotear(usuarioAtual);
  } catch (erro) {
    console.error(erro);
    mostrarErro('erro-convite', erro?.message || 'Não foi possível aceitar o convite. Tente de novo.');
  } finally {
    travarFormulario(form, false);
  }
});

$('botao-criar-empresa-convite').addEventListener('click', () => {
  conviteAtual = null;
  limparConviteDaUrl();
  $('empresa-usuario-nome').value = usuarioAtual?.displayName || '';
  mostrarTela('empresa');
});

$('botao-sair-convite').addEventListener('click', () => sair());

// ---------- Roteamento por estado de autenticação ----------

async function rotear(usuario) {
  usuarioAtual = usuario;

  if (!usuario) {
    perfilAtual = null;
    empresaAtual = null;
    conviteAtual = conviteDaUrl();
    $('aviso-convite').hidden = !conviteAtual;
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
    if (conviteAtual) {
      await mostrarAceiteConvite();
      return;
    }
    $('empresa-usuario-nome').value = usuario.displayName || '';
    mostrarTela('empresa');
    return;
  }

  // Já tem empresa: convite no link não troca o ambiente sozinho.
  if (conviteAtual) {
    conviteAtual = null;
    limparConviteDaUrl();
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
