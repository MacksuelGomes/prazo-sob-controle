// Telas do plano Completo — explicação honesta, sem funcionalidade fingida.
// Enquanto o módulo não existe, a tela descreve o que ele fará.

import { esc, badge, cabecalhoModulo } from './ui.js';

export const MODULOS_COMPLETO = {
  financeiro: {
    titulo: 'Financeiro',
    apoio: 'Honorários, mensalidades e cobranças ligados aos cadastros.',
    itens: [
      'Contas a receber por cliente/cadastro, com vencimento e baixa',
      'Régua de cobrança por atraso, com rascunho de mensagem para revisão',
      'Honorários parcelados e êxito, com alerta de parcela vencendo',
      'Visão do mês: previsto, recebido e em atraso',
    ],
  },
  relatorios: {
    titulo: 'Relatórios',
    apoio: 'Números da operação para decidir sem achismo.',
    itens: [
      'Prazos por responsável, status e período',
      'Cadastros parados e sem próximo ato',
      'Produtividade da equipe: lançados, conferidos e concluídos',
      'Exportação em planilha para reunião e prestação de contas',
    ],
  },
  portal: {
    titulo: 'Portal do cliente',
    apoio: 'Seu cliente acompanha sem precisar ligar para o escritório.',
    itens: [
      'Acesso somente leitura, só aos cadastros daquele cliente',
      'Andamentos, próximas pautas e documentos compartilhados',
      'Pedido de documento com cobrança automática do que falta',
      'Menos ligação perguntando "como está meu caso?"',
    ],
  },
  'ia-triagem': {
    titulo: 'IA de triagem',
    apoio: 'A IA sugere, a pessoa decide. Nenhum prazo nasce sem conferência humana.',
    itens: [
      'Classifica a publicação, resume em duas linhas e sugere o destino',
      'Pré-preenche o lançamento de prazo ou pauta para só conferir',
      'Briefing do dia a partir do painel de urgências',
      'Você liga a sua própria conta de IA, com custo transparente',
    ],
  },
};

export function montarCompleto(chave) {
  return (container, ctx) => {
    const modulo = MODULOS_COMPLETO[chave];
    const planoCompleto = ctx.empresa.plano === 'completo';
    container.innerHTML = `
      ${cabecalhoModulo({
        titulo: modulo.titulo,
        apoio: modulo.apoio,
        podeEscrever: false,
      })}
      <p>${badge('Plano Completo', 'badge-destaque')}
      ${planoCompleto ? badge('em implantação', 'badge-neutra') : ''}</p>
      <div class="vazio">
        <p><strong>${planoCompleto
          ? 'Este módulo está em implantação para o seu plano.'
          : 'Este módulo faz parte do plano Completo.'}</strong></p>
        <p>${planoCompleto
          ? 'Assim que ficar pronto, ele aparece aqui funcionando — sem você precisar migrar nada.'
          : `Sua empresa está no plano ${esc(ctx.empresa.plano || 'essencial')}. Quando o Completo abrir, este módulo entra no mesmo ambiente, com os dados que você já cadastrou.`}</p>
      </div>
      <h2 class="subtitulo">O que ele fará</h2>
      <ul class="lista-simples lista-completa">
        ${modulo.itens.map((item) => `<li>${esc(item)}</li>`).join('')}
      </ul>`;
    return () => {};
  };
}
