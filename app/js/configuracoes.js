// Módulo Configurações — dados da empresa, feriados/suspensões, plano e sair.

import { SEGMENTOS, atualizarEmpresa, rotuloSegmento, rotuloPapel } from './empresa.js';
import { feriadosNacionais } from './prazo-calculo.js';
import { esc, fmtData, hojeISO, toast, cabecalhoModulo, registrarHistorico } from './ui.js';

export function montarConfiguracoes(container, ctx) {
  const podeEditar = ['dono', 'admin'].includes(ctx.perfil.papel);
  const opcoesSegmento = SEGMENTOS.map(
    (s) =>
      `<option value="${s.valor}" ${ctx.empresa.segmento === s.valor ? 'selected' : ''}>${esc(s.rotulo)}</option>`
  ).join('');

  // Feriados extras/suspensões da empresa (recesso forense, feriado local):
  // entram no cálculo de dias úteis junto com os feriados nacionais.
  let feriadosExtras = (ctx.empresa.feriadosExtras || [])
    .map((f) => (typeof f === 'string' ? { data: f, nome: '' } : { data: f.data || '', nome: f.nome || '' }))
    .filter((f) => f.data)
    .sort((a, b) => a.data.localeCompare(b.data));

  const hoje = hojeISO();
  const proximosNacionais = feriadosNacionais(Number(hoje.slice(0, 4)))
    .filter((f) => f.data >= hoje)
    .slice(0, 5);

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Configurações',
      apoio: 'Dados do ambiente da empresa e da sua conta.',
      podeEscrever: false,
    })}
    <form id="form-configuracoes" class="bloco-form">
      <label for="config-nome">Nome da empresa</label>
      <input id="config-nome" type="text" value="${esc(ctx.empresa.nome || '')}" ${podeEditar ? '' : 'disabled'}>
      <label for="config-segmento">Segmento</label>
      <select id="config-segmento" ${podeEditar ? '' : 'disabled'}>${opcoesSegmento}</select>
      ${podeEditar
        ? '<p class="dica">Trocar o segmento muda os rótulos dos módulos (processos, clientes, imóveis, pacientes).</p>'
        : '<p class="dica">Só dono e admin alteram os dados da empresa.</p>'}

      <h2 class="subtitulo">Feriados e suspensões da empresa</h2>
      <p class="dica">A calculadora de prazos já pula fins de semana e feriados nacionais.
        Cadastre aqui o que é local: recesso forense, feriado municipal, suspensão de expediente.
        ${proximosNacionais.length
          ? `Próximos feriados nacionais: ${proximosNacionais.map((f) => `${fmtData(f.data)} (${esc(f.nome)})`).join(' · ')}.`
          : ''}</p>
      <div id="config-feriados-lista"></div>
      ${podeEditar ? `
      <div class="feriado-adicionar">
        <input id="config-feriado-data" type="date" aria-label="Data do feriado ou suspensão">
        <input id="config-feriado-nome" type="text" placeholder="Nome (ex.: recesso forense)" aria-label="Nome do feriado ou suspensão">
        <button type="button" class="botao-mini botao-mini-destaque" data-acao="adicionar-feriado">Adicionar</button>
      </div>
      <p class="dica">As alterações da lista só valem depois de salvar.</p>` : ''}

      <label>Plano atual</label>
      <p class="config-plano"><strong>${esc(ctx.empresa.plano || 'essencial')}</strong>
        <span class="apoio">· ${esc(rotuloSegmento(ctx.empresa.segmento))}</span></p>
      <label>Sua conta</label>
      <p class="config-plano">${esc(ctx.perfil.nome || '')} · ${esc(ctx.perfil.email || '')}
        <span class="apoio">· papel ${esc(rotuloPapel(ctx.perfil.papel))}</span></p>
      ${podeEditar ? '<button type="submit" class="botao botao-primario">Salvar alterações</button>' : ''}
    </form>
    <div class="config-sair">
      <button type="button" class="botao botao-secundario" data-acao="sair">Sair da conta</button>
    </div>`;

  const listaEl = container.querySelector('#config-feriados-lista');

  function renderizarFeriados() {
    if (feriadosExtras.length === 0) {
      listaEl.innerHTML = '<p class="dica">Nenhum feriado local cadastrado.</p>';
      return;
    }
    listaEl.innerHTML = `<ul class="lista-feriados">${feriadosExtras
      .map(
        (f, indice) => `
        <li>
          <span><strong>${fmtData(f.data)}</strong>${f.nome ? ` · ${esc(f.nome)}` : ''}</span>
          ${podeEditar ? `<button type="button" class="botao-mini botao-mini-perigo" data-acao="remover-feriado" data-indice="${indice}">Remover</button>` : ''}
        </li>`
      )
      .join('')}</ul>`;
  }
  renderizarFeriados();

  container.querySelector('#form-configuracoes').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!podeEditar) return;
    const nome = container.querySelector('#config-nome').value.trim();
    const segmento = container.querySelector('#config-segmento').value;
    if (!nome) {
      toast('Informe o nome da empresa.', 'erro');
      return;
    }
    try {
      await atualizarEmpresa(ctx.empresaId, { nome, segmento, feriadosExtras });
      registrarHistorico(ctx, {
        acao: 'atualizou',
        entidade: 'empresa',
        entidadeId: ctx.empresaId,
        descricao: `${nome} · ${rotuloSegmento(segmento)} · ${feriadosExtras.length} feriado(s) local(is)`,
      });
      toast('Configurações salvas.');
      await ctx.recarregarEmpresa();
    } catch (erro) {
      console.error(erro);
      toast('Não foi possível salvar. Tente de novo.', 'erro');
    }
  });

  container.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-acao="sair"]')) ctx.sair();
    if (!podeEditar) return;
    if (evento.target.closest('[data-acao="adicionar-feriado"]')) {
      const dataEl = container.querySelector('#config-feriado-data');
      const nomeEl = container.querySelector('#config-feriado-nome');
      if (!dataEl.value) {
        toast('Informe a data do feriado ou suspensão.', 'erro');
        dataEl.focus();
        return;
      }
      if (feriadosExtras.some((f) => f.data === dataEl.value)) {
        toast('Essa data já está na lista.', 'erro');
        return;
      }
      feriadosExtras = [...feriadosExtras, { data: dataEl.value, nome: nomeEl.value.trim() }]
        .sort((a, b) => a.data.localeCompare(b.data));
      dataEl.value = '';
      nomeEl.value = '';
      renderizarFeriados();
    }
    const remover = evento.target.closest('[data-acao="remover-feriado"]');
    if (remover) {
      feriadosExtras = feriadosExtras.filter((_, i) => i !== Number(remover.dataset.indice));
      renderizarFeriados();
    }
  });

  return () => {};
}
