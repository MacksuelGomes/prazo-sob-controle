// Módulo Configurações — dados da empresa, plano e sair.

import { SEGMENTOS, atualizarEmpresa, rotuloSegmento, rotuloPapel } from './empresa.js';
import { esc, toast, cabecalhoModulo, registrarHistorico } from './ui.js';

export function montarConfiguracoes(container, ctx) {
  const podeEditar = ['dono', 'admin'].includes(ctx.perfil.papel);
  const opcoesSegmento = SEGMENTOS.map(
    (s) =>
      `<option value="${s.valor}" ${ctx.empresa.segmento === s.valor ? 'selected' : ''}>${esc(s.rotulo)}</option>`
  ).join('');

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
      await atualizarEmpresa(ctx.empresaId, { nome, segmento });
      registrarHistorico(ctx, {
        acao: 'atualizou',
        entidade: 'empresa',
        entidadeId: ctx.empresaId,
        descricao: `${nome} · ${rotuloSegmento(segmento)}`,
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
  });

  return () => {};
}
