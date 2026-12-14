// Módulo Equipe — membros, papéis e convites.
// Membros: usuarios onde empresaId == empresa atual.
// Convites: empresas/{empresaId}/convites, com link copiável de aceite
// (#convite=empresaId/conviteId). Nenhum e-mail é enviado por aqui:
// quem convida manda o link pelo canal que quiser.
// Limite do plano (plano.js): membros ativos + convites pendentes
// (Essencial 2, Equipe 5, Completo 10). Convite novo e reativação de
// membro são barrados ao atingir o limite, com mensagem de upgrade.

import {
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { PAPEIS, rotuloPapel } from './empresa.js';
import { verificarLimiteEquipe, mensagemLimiteEquipe } from './plano.js';
import { linkDoConvite } from './convite.js';
import {
  colecaoEmpresa,
  esc,
  abrirFormulario,
  confirmar,
  toast,
  estadoVazio,
  badge,
  cabecalhoModulo,
  registrarHistorico,
} from './ui.js';

export function montarEquipe(container, ctx) {
  const podeGerenciar = ['dono', 'admin'].includes(ctx.perfil.papel);
  let membros = [];
  let convites = [];
  // Só barra convite/reativação depois que as duas listas chegam,
  // para não decidir com a tela ainda vazia.
  let carregouMembros = false;
  let carregouConvites = false;

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Equipe',
      apoio: 'Quem tem acesso ao ambiente da empresa e com qual papel.',
      rotuloNovo: podeGerenciar ? 'Convidar pessoa' : '',
      podeEscrever: podeGerenciar,
    })}
    <p class="apoio" id="equipe-uso">Carregando uso do plano…</p>
    <div id="equipe-lista"><p class="carregando">Carregando…</p></div>
    <h2 class="subtitulo">Convites pendentes</h2>
    <p class="apoio">
      Copie o link do convite e envie para a pessoa (WhatsApp, e-mail, do seu
      jeito — o sistema não envia e-mail). Ela abre o link, entra ou cria a
      conta com o e-mail convidado e aceita a entrada na empresa.
    </p>
    <div id="convites-lista"></div>`;

  const listaEl = container.querySelector('#equipe-lista');
  const convitesEl = container.querySelector('#convites-lista');
  const usoEl = container.querySelector('#equipe-uso');

  function usoDoPlano() {
    return verificarLimiteEquipe(ctx.empresa, membros, convites);
  }

  function renderizarUso() {
    if (!carregouMembros || !carregouConvites) return;
    const uso = usoDoPlano();
    const detalhe =
      `Plano ${uso.rotuloPlano}: ${uso.total} de ${uso.limite} usuários ` +
      `(${uso.ativos} ${uso.ativos === 1 ? 'membro ativo' : 'membros ativos'} + ` +
      `${uso.convitesPendentes} ${uso.convitesPendentes === 1 ? 'convite pendente' : 'convites pendentes'}).`;
    usoEl.textContent = uso.atingiuLimite
      ? `${detalhe} ${mensagemLimiteEquipe(ctx.empresa, membros, convites)}`
      : `${detalhe} ${uso.restantes === 1 ? 'Resta 1 vaga.' : `Restam ${uso.restantes} vagas.`}`;
  }

  function podeEditarMembro(membro) {
    if (!podeGerenciar) return false;
    if (membro.uid === ctx.perfil.uid) return false; // não muda o próprio papel
    if (membro.papel === 'dono') return false; // dono não é rebaixado por aqui
    return true;
  }

  function renderizarMembros() {
    if (membros.length === 0) {
      listaEl.innerHTML = estadoVazio('Nenhum membro encontrado.', 'Recarregue a página.');
      return;
    }
    const ordenados = [...membros].sort((a, b) =>
      (a.nome || a.email || '').localeCompare(b.nome || b.email || '')
    );
    listaEl.innerHTML = `<ul class="lista">${ordenados
      .map((membro) => {
        const editavel = podeEditarMembro(membro);
        const opcoesPapel = Object.entries(PAPEIS)
          .filter(([valor]) => valor !== 'dono')
          .map(
            ([valor, rotulo]) =>
              `<option value="${valor}" ${membro.papel === valor ? 'selected' : ''}>${rotulo}</option>`
          )
          .join('');
        return `
        <li class="item ${membro.ativo === false ? 'item-passado' : ''}" data-uid="${esc(membro.uid)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(membro.nome || membro.email || 'Membro')}
              ${membro.uid === ctx.perfil.uid ? badge('você', 'badge-neutra') : ''}
              ${membro.ativo === false ? badge('desativado', 'badge-status-pendente') : ''}
            </p>
            <p class="item-meta">
              <span>${esc(membro.email || '')}</span>
              <span>Papel: ${esc(rotuloPapel(membro.papel))}</span>
            </p>
          </div>
          ${editavel ? `
          <div class="item-acoes item-acoes-equipe">
            <select data-papel aria-label="Papel de ${esc(membro.nome || membro.email)}">${opcoesPapel}</select>
            <button type="button" class="botao-mini" data-acao="alternar-ativo">
              ${membro.ativo === false ? 'Reativar' : 'Desativar'}
            </button>
          </div>` : ''}
        </li>`;
      })
      .join('')}</ul>`;
  }

  function renderizarConvites() {
    const pendentes = convites.filter((c) => (c.status || 'pendente') === 'pendente');
    if (pendentes.length === 0) {
      convitesEl.innerHTML = estadoVazio('Nenhum convite pendente.', 'Convites criados aparecem aqui até a pessoa entrar.');
      return;
    }
    convitesEl.innerHTML = `<ul class="lista">${pendentes
      .map(
        (convite) => `
        <li class="item" data-id="${esc(convite.id)}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(convite.email)}</p>
            <p class="item-meta"><span>Papel ao entrar: ${esc(rotuloPapel(convite.papel))}</span></p>
            <div class="convite-link">
              <input type="text" readonly value="${esc(linkDoConvite(ctx.empresaId, convite))}"
                aria-label="Link do convite para ${esc(convite.email)}" data-link-convite>
              <button type="button" class="botao-mini" data-acao="copiar-link">Copiar link</button>
            </div>
          </div>
          ${podeGerenciar ? `
          <div class="item-acoes">
            <button type="button" class="botao-mini botao-mini-perigo" data-acao="cancelar-convite">Cancelar convite</button>
          </div>` : ''}
        </li>`
      )
      .join('')}</ul>`;
  }

  function abrirConvite() {
    if (!carregouMembros || !carregouConvites) {
      toast('Aguarde a equipe carregar para convidar.', 'erro');
      return;
    }
    if (usoDoPlano().atingiuLimite) {
      toast(mensagemLimiteEquipe(ctx.empresa, membros, convites), 'erro');
      return;
    }
    abrirFormulario({
      titulo: 'Convidar pessoa',
      textoSalvar: 'Registrar convite',
      campos: [
        { nome: 'email', rotulo: 'E-mail da pessoa', tipo: 'email', obrigatorio: true,
          placeholder: 'nome@empresa.com.br',
          dica: 'Ela precisa criar a conta com este mesmo e-mail.' },
        { nome: 'papel', rotulo: 'Papel ao entrar', tipo: 'select', valor: 'operador',
          opcoes: Object.entries(PAPEIS)
            .filter(([valor]) => valor !== 'dono')
            .map(([valor, rotulo]) => ({ valor, rotulo })) },
      ],
      aoSalvar: async (valores) => {
        // Reconfere na hora de gravar: outra pessoa pode ter ocupado a
        // última vaga enquanto o formulário estava aberto.
        if (usoDoPlano().atingiuLimite) {
          throw new Error(mensagemLimiteEquipe(ctx.empresa, membros, convites));
        }
        const email = valores.email.toLowerCase();
        if (membros.some((m) => (m.email || '').toLowerCase() === email)) {
          throw new Error('Esta pessoa já faz parte da equipe.');
        }
        if (convites.some((c) => c.email === email && (c.status || 'pendente') === 'pendente')) {
          throw new Error('Já existe convite pendente para este e-mail.');
        }
        await addDoc(colecaoEmpresa(ctx.empresaId, 'convites'), {
          email,
          papel: valores.papel,
          status: 'pendente',
          criadoEm: serverTimestamp(),
          criadoPor: ctx.perfil.uid,
        });
        registrarHistorico(ctx, { acao: 'convidou', entidade: 'convite', descricao: `${email} · ${rotuloPapel(valores.papel)}` });
        toast('Convite registrado. Copie o link na lista e envie para a pessoa.');
      },
    });
  }

  container.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const acao = botao.dataset.acao;
    if (acao === 'novo') {
      abrirConvite();
      return;
    }
    if (acao === 'alternar-ativo') {
      const uid = botao.closest('.item')?.dataset.uid;
      const membro = membros.find((m) => m.uid === uid);
      if (!membro) return;
      const desativar = membro.ativo !== false;
      // Reativar também ocupa vaga: membro desativado não conta no limite.
      if (!desativar && carregouMembros && carregouConvites && usoDoPlano().atingiuLimite) {
        toast(mensagemLimiteEquipe(ctx.empresa, membros, convites), 'erro');
        return;
      }
      if (desativar) {
        const ok = await confirmar({
          titulo: 'Desativar membro?',
          texto: `${membro.nome || membro.email} perde o acesso ao ambiente até ser reativado.`,
          textoConfirmar: 'Desativar',
        });
        if (!ok) return;
      }
      await updateDoc(doc(db, 'usuarios', uid), { ativo: !desativar });
      registrarHistorico(ctx, { acao: desativar ? 'desativou' : 'reativou', entidade: 'usuario', entidadeId: uid, descricao: membro.nome || membro.email || '' });
      toast(desativar ? 'Membro desativado.' : 'Membro reativado.');
    }
    if (acao === 'copiar-link') {
      const campo = botao.closest('.item')?.querySelector('[data-link-convite]');
      if (!campo) return;
      campo.select();
      try {
        await navigator.clipboard.writeText(campo.value);
        toast('Link do convite copiado.');
      } catch {
        document.execCommand?.('copy');
        toast('Link selecionado — copie e envie para a pessoa.');
      }
      return;
    }
    if (acao === 'cancelar-convite') {
      const id = botao.closest('.item')?.dataset.id;
      if (!id) return;
      await deleteDoc(doc(db, 'empresas', ctx.empresaId, 'convites', id));
      toast('Convite cancelado.');
    }
  });

  container.addEventListener('change', async (evento) => {
    const select = evento.target.closest('[data-papel]');
    if (!select) return;
    const uid = select.closest('.item')?.dataset.uid;
    if (!uid) return;
    await updateDoc(doc(db, 'usuarios', uid), { papel: select.value });
    const membro = membros.find((m) => m.uid === uid);
    registrarHistorico(ctx, { acao: 'alterou papel', entidade: 'usuario', entidadeId: uid, descricao: `${membro?.nome || membro?.email || ''} → ${rotuloPapel(select.value)}` });
    toast('Papel atualizado.');
  });

  const consultaMembros = query(
    collection(db, 'usuarios'),
    where('empresaId', '==', ctx.empresaId)
  );
  const cancelarMembros = onSnapshot(
    consultaMembros,
    (snap) => {
      membros = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
      carregouMembros = true;
      renderizarMembros();
      renderizarUso();
    },
    (erro) => {
      console.error(erro);
      listaEl.innerHTML = estadoVazio('Não foi possível carregar.', 'Recarregue a página e tente de novo.');
    }
  );
  const cancelarConvites = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'convites'),
    (snap) => {
      convites = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      carregouConvites = true;
      renderizarConvites();
      renderizarUso();
    },
    (erro) => console.error(erro)
  );

  return () => {
    cancelarMembros();
    cancelarConvites();
  };
}
