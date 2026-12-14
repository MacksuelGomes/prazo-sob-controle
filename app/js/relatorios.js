// Módulo Relatórios — números da operação, sem achismo.
// Lê cadastros e prazos da empresa; exporta CSV para reunião/prestação
// de contas. Módulo do plano Completo, liberado no beta.

import {
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  writeBatch,
  Timestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { rotuloCadastro } from './empresa.js';
import { STATUS_PRAZO } from './prazos.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  hojeISO,
  somarDias,
  diasAte,
  rotuloDiasRestantes,
  estadoVazio,
  badge,
  nomeMembro,
  cabecalhoModulo,
  baixarCSV,
  confirmar,
  registrarHistorico,
  toast,
} from './ui.js';

// Subcoleções de empresas/{empresaId} que entram no backup JSON.
// Lista fechada (whitelist): a restauração ignora qualquer outra
// coleção que venha no arquivo. Membros (usuarios/) e os arquivos
// anexos do cofre NÃO entram: o backup guarda os registros e os
// metadados dos documentos, não contas de acesso nem binários.
export const COLECOES_BACKUP = [
  'cadastros',
  'prazos',
  'pautas',
  'documentos',
  'publicacoes',
  'financeiro',
  'historico',
  'configuracoes',
  'convites',
];

const FORMATO_BACKUP = 'dux-juridico-backup';
const TAMANHO_MAX_BACKUP = 25 * 1024 * 1024;

// Backup/restauração só para quem gere a empresa. Se o ctx um dia
// trouxer um flag próprio (ehGestor/podeGerenciar), ele manda; senão
// vale o papel do perfil: dono, admin ou gestor ativos.
function podeGerirBackup(ctx) {
  if (ctx?.perfil?.ativo === false) return false;
  if (typeof ctx?.ehGestor === 'boolean') return ctx.ehGestor;
  if (typeof ctx?.podeGerenciar === 'boolean') return ctx.podeGerenciar;
  return ['dono', 'admin', 'gestor'].includes(ctx?.perfil?.papel);
}

// Timestamp/Date viram marcador { __duxTipo:'timestamp', iso } para
// voltarem como Timestamp na restauração, sem virar texto comum.
function serializar(valor) {
  if (valor === null || valor === undefined) return valor ?? null;
  if (valor instanceof Timestamp || typeof valor?.toDate === 'function') {
    return { __duxTipo: 'timestamp', iso: valor.toDate().toISOString() };
  }
  if (valor instanceof Date) return { __duxTipo: 'timestamp', iso: valor.toISOString() };
  if (Array.isArray(valor)) return valor.map(serializar);
  if (typeof valor === 'object') {
    const saida = {};
    for (const [chave, item] of Object.entries(valor)) {
      if (item !== undefined) saida[chave] = serializar(item);
    }
    return saida;
  }
  return valor;
}

const CHAVES_PERIGOSAS = new Set(['__proto__', 'constructor', 'prototype']);

function desserializar(valor) {
  if (Array.isArray(valor)) return valor.map(desserializar);
  if (valor && typeof valor === 'object') {
    if (valor.__duxTipo === 'timestamp' && typeof valor.iso === 'string') {
      const data = new Date(valor.iso);
      if (!Number.isNaN(data.getTime())) return Timestamp.fromDate(data);
    }
    const saida = {};
    for (const [chave, item] of Object.entries(valor)) {
      if (!CHAVES_PERIGOSAS.has(chave)) saida[chave] = desserializar(item);
    }
    return saida;
  }
  return valor;
}

function idValido(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 1500 && !id.includes('/');
}

// Normaliza o conteúdo do arquivo para
// { colecoes: { nome: [{id, dados}] }, ignoradas: [nomes], empresa }.
// Aceita o formato exportado aqui e, por tolerância, coleções como
// mapa { id: dados }. Lança Error com mensagem amigável se inválido.
export function analisarBackup(conteudo) {
  if (!conteudo || typeof conteudo !== 'object' || Array.isArray(conteudo)) {
    throw new Error('Arquivo inválido: o backup precisa ser um JSON do Dux Jurídico.');
  }
  if (conteudo.formato && conteudo.formato !== FORMATO_BACKUP) {
    throw new Error('Arquivo inválido: este JSON não é um backup do Dux Jurídico.');
  }
  const bruto = conteudo.colecoes && typeof conteudo.colecoes === 'object'
    ? conteudo.colecoes
    : conteudo;
  const colecoes = {};
  const ignoradas = [];
  let total = 0;
  for (const [nome, itens] of Object.entries(bruto)) {
    if (!COLECOES_BACKUP.includes(nome)) {
      if (Array.isArray(itens) || (itens && typeof itens === 'object')) ignoradas.push(nome);
      continue;
    }
    const porId = new Map();
    const lista = Array.isArray(itens)
      ? itens
      : Object.entries(itens || {}).map(([id, dados]) => ({ id, dados }));
    for (const item of lista) {
      const id = item?.id;
      const dados = item?.dados && typeof item.dados === 'object' && !Array.isArray(item.dados)
        ? item.dados
        : null;
      if (!idValido(id) || !dados) {
        throw new Error(`Backup inválido: registro sem id/dados válidos na coleção "${nome}".`);
      }
      const { id: _idInterno, ...semId } = dados;
      porId.set(id, { id, dados: semId }); // id repetido: o último vence
    }
    colecoes[nome] = [...porId.values()];
    total += colecoes[nome].length;
  }
  if (total === 0) throw new Error('Backup vazio: nenhuma coleção conhecida com registros.');
  return {
    colecoes,
    ignoradas,
    total,
    empresa: conteudo.empresa && typeof conteudo.empresa === 'object' ? conteudo.empresa : null,
    empresaIdOrigem: typeof conteudo.empresaId === 'string' ? conteudo.empresaId : '',
    exportadoEm: typeof conteudo.exportadoEm === 'string' ? conteudo.exportadoEm : '',
  };
}

function instante(valor) {
  if (!valor) return null;
  const data = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

function diasSemMovimento(cadastro) {
  const base = instante(cadastro.atualizadoEm) || instante(cadastro.criadoEm);
  if (!base) return null;
  return Math.floor((Date.now() - base.getTime()) / 86400000);
}

export function montarRelatorios(container, ctx) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  const gestor = podeGerirBackup(ctx);
  let cadastros = [];
  let prazos = [];
  let carregou = { cadastros: false, prazos: false };

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Relatórios',
      apoio: 'Prazos por status e responsável, cadastros por fase, próximos 30 dias e o que está parado. Liberado no beta para todos os planos.',
      podeEscrever: false,
    })}
    <p>${badge('Plano Completo', 'badge-destaque')} ${badge('liberado no beta', 'badge-neutra')}</p>
    <div class="painel-atalhos">
      <button type="button" class="botao botao-secundario" data-acao="csv-prazos">Exportar prazos (CSV)</button>
      <button type="button" class="botao botao-secundario" data-acao="csv-cadastros">Exportar ${esc(rotulos.plural.toLowerCase())} (CSV)</button>
    </div>
    ${gestor ? `
    <h2 class="subtitulo">Backup completo (JSON)</h2>
    <p class="apoio">Exporta os dados da empresa e todas as subcoleções
      (${COLECOES_BACKUP.join(', ')}) com os IDs originais, para guardar ou
      restaurar depois. Membros/acessos e os arquivos anexos do cofre não
      entram no arquivo. Guarde o backup em local seguro: ele contém os
      dados da operação.</p>
    <div class="painel-atalhos">
      <button type="button" class="botao botao-secundario" data-acao="backup-exportar">Exportar backup (JSON)</button>
      <label class="botao botao-secundario" for="backup-arquivo">Restaurar/importar backup…</label>
      <input type="file" id="backup-arquivo" accept=".json,application/json" hidden ${ctx.podeEscrever ? '' : 'disabled'}>
    </div>
    <p class="dica" id="backup-status" role="status"></p>
    ${ctx.podeEscrever ? '' : '<p class="dica">Seu papel é de leitura: dá para exportar, mas não restaurar.</p>'}` : ''}
    <div id="relatorios-conteudo"><p class="carregando">Carregando…</p></div>`;

  const conteudoEl = container.querySelector('#relatorios-conteudo');

  function tituloCadastro(cadastroId) {
    if (!cadastroId) return '';
    return cadastros.find((c) => c.id === cadastroId)?.titulo || '(cadastro excluído)';
  }

  function tabelaContagem(linhas, rotuloColuna) {
    if (linhas.length === 0) return estadoVazio('Sem dados ainda.', 'Cadastre para ver os números aqui.');
    return `
      <div class="tabela-rolavel">
        <table class="tabela-simples">
          <thead><tr><th>${esc(rotuloColuna)}</th><th class="num">Quantidade</th></tr></thead>
          <tbody>
            ${linhas.map(([rotulo, qtd]) => `
              <tr><td>${esc(rotulo)}</td><td class="num">${qtd}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  function renderizar() {
    if (!carregou.cadastros || !carregou.prazos) return;
    const hoje = hojeISO();
    const limite30 = somarDias(hoje, 30);

    // Prazos por status
    const porStatus = Object.entries(STATUS_PRAZO).map(([status, rotulo]) => [
      rotulo,
      prazos.filter((p) => (p.status || 'pendente') === status).length,
    ]);
    const vencidosAbertos = prazos.filter(
      (p) => p.status !== 'concluido' && p.dataFatal && p.dataFatal < hoje
    ).length;

    // Prazos abertos por responsável
    const abertos = prazos.filter((p) => p.status !== 'concluido');
    const porResponsavel = new Map();
    abertos.forEach((p) => {
      const nome = nomeMembro(ctx.membros, p.responsavelUid);
      const atual = porResponsavel.get(nome) || { total: 0, vencidos: 0, pendentes: 0 };
      atual.total += 1;
      if (p.dataFatal && p.dataFatal < hoje) atual.vencidos += 1;
      if ((p.status || 'pendente') === 'pendente') atual.pendentes += 1;
      porResponsavel.set(nome, atual);
    });
    const linhasResponsavel = [...porResponsavel.entries()]
      .sort((a, b) => b[1].total - a[1].total);

    // Cadastros por fase
    const porFase = new Map();
    cadastros.forEach((c) => {
      const fase = c.fase || 'Sem fase';
      porFase.set(fase, (porFase.get(fase) || 0) + 1);
    });
    const linhasFase = [...porFase.entries()].sort((a, b) => b[1] - a[1]);

    // Próximos 30 dias
    const proximos = abertos
      .filter((p) => p.dataFatal && p.dataFatal <= limite30)
      .sort((a, b) => String(a.dataFatal).localeCompare(String(b.dataFatal)));

    // Parados: sem próximo ato ou sem movimentação há 30+ dias
    // (arquivados ficam de fora).
    const parados = cadastros
      .filter((c) => String(c.fase || '').toLowerCase() !== 'arquivado')
      .map((c) => ({ cadastro: c, dias: diasSemMovimento(c) }))
      .filter(({ cadastro, dias }) =>
        !String(cadastro.proximoAto || '').trim() || (dias !== null && dias >= 30))
      .sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0));

    conteudoEl.innerHTML = `
      <dl class="contadores">
        <div class="contador"><dt>${esc(rotulos.plural)}</dt><dd>${cadastros.length}</dd></div>
        <div class="contador"><dt>Prazos abertos</dt><dd>${abertos.length}</dd></div>
        <div class="contador ${vencidosAbertos > 0 ? 'contador-alerta' : ''}"><dt>Vencidos abertos</dt><dd>${vencidosAbertos}</dd></div>
        <div class="contador"><dt>Próximos 30 dias</dt><dd>${proximos.length}</dd></div>
        <div class="contador ${parados.length > 0 ? 'contador-alerta' : ''}"><dt>Parados</dt><dd>${parados.length}</dd></div>
      </dl>

      <div class="relatorio-grade">
        <section>
          <h2 class="subtitulo">Prazos por status</h2>
          ${tabelaContagem(porStatus, 'Status')}
        </section>
        <section>
          <h2 class="subtitulo">${esc(rotulos.plural)} por fase</h2>
          ${tabelaContagem(linhasFase, 'Fase')}
        </section>
      </div>

      <h2 class="subtitulo">Prazos abertos por responsável</h2>
      ${linhasResponsavel.length === 0
        ? estadoVazio('Nenhum prazo aberto.', 'Quando houver prazos em aberto, a carga de cada pessoa aparece aqui.')
        : `<div class="tabela-rolavel"><table class="tabela-simples">
            <thead><tr><th>Responsável</th><th class="num">Abertos</th><th class="num">Aguardando conferência</th><th class="num">Vencidos</th></tr></thead>
            <tbody>${linhasResponsavel.map(([nome, dados]) => `
              <tr><td>${esc(nome)}</td><td class="num">${dados.total}</td>
              <td class="num">${dados.pendentes}</td><td class="num">${dados.vencidos}</td></tr>`).join('')}
            </tbody></table></div>`}

      <h2 class="subtitulo">Prazos dos próximos 30 dias</h2>
      ${proximos.length === 0
        ? estadoVazio('Nada vencendo nos próximos 30 dias.', 'Prazos abertos com data fatal nesse período aparecem aqui, do mais urgente ao mais distante.')
        : `<ul class="lista">${proximos.map((p) => {
            const dias = diasAte(p.dataFatal);
            const classe = dias !== null && dias < 0 ? 'urgencia-vencido' : dias !== null && dias <= 1 ? 'urgencia-proximo' : 'urgencia-ok';
            return `
            <li class="item ${classe}">
              <div class="item-corpo">
                <p class="item-titulo">${esc(p.tipo || 'Prazo')}
                  ${badge(STATUS_PRAZO[p.status || 'pendente'] || p.status, `badge-status-${p.status || 'pendente'}`)}</p>
                <p class="item-meta">
                  <span><strong>Fatal: ${fmtData(p.dataFatal)}</strong> (${esc(rotuloDiasRestantes(p.dataFatal))})</span>
                  ${p.cadastroId ? `<span>${esc(rotulos.singular)}: ${esc(tituloCadastro(p.cadastroId))}</span>` : ''}
                  <span>Responsável: ${esc(nomeMembro(ctx.membros, p.responsavelUid))}</span>
                </p>
              </div>
            </li>`;
          }).join('')}</ul>`}

      <h2 class="subtitulo">${esc(rotulos.plural)} parados</h2>
      <p class="apoio">Sem próximo ato definido ou sem movimentação há 30 dias ou mais (arquivados fora da conta).</p>
      ${parados.length === 0
        ? estadoVazio('Nada parado.', 'Todo cadastro tem próximo ato e movimentação recente.')
        : `<ul class="lista">${parados.map(({ cadastro, dias }) => `
            <li class="item urgencia-proximo">
              <div class="item-corpo">
                <p class="item-titulo">${esc(cadastro.titulo || 'Cadastro')}
                  ${cadastro.fase ? badge(cadastro.fase, 'badge-neutra') : ''}</p>
                <p class="item-meta">
                  ${cadastro.identificador ? `<span class="mono">${esc(cadastro.identificador)}</span>` : ''}
                  <span>${String(cadastro.proximoAto || '').trim() ? `Próximo ato: ${esc(cadastro.proximoAto)}` : '<strong>Sem próximo ato</strong>'}</span>
                  <span>${dias === null ? 'Sem registro de movimentação' : `Sem movimentação há ${dias} dias`}</span>
                  <span>Responsável: ${esc(nomeMembro(ctx.membros, cadastro.responsavelUid))}</span>
                </p>
              </div>
            </li>`).join('')}</ul>`}`;
  }

  const backupStatusEl = container.querySelector('#backup-status');
  function statusBackup(texto) {
    if (backupStatusEl) backupStatusEl.textContent = texto;
  }

  async function exportarBackup(botao) {
    if (!gestor) return;
    botao.disabled = true;
    statusBackup('Gerando backup… lendo todas as subcoleções da empresa.');
    try {
      const falhas = [];
      let empresaDados = null;
      try {
        const snap = await getDoc(doc(db, 'empresas', ctx.empresaId));
        empresaDados = snap.exists() ? snap.data() : { ...(ctx.empresa || {}) };
      } catch (erro) {
        console.error(erro);
        falhas.push('empresa');
        empresaDados = { ...(ctx.empresa || {}) };
      }
      const resultados = await Promise.allSettled(
        COLECOES_BACKUP.map((nome) => getDocs(colecaoEmpresa(ctx.empresaId, nome)))
      );
      const colecoes = {};
      let total = 0;
      resultados.forEach((resultado, indice) => {
        const nome = COLECOES_BACKUP[indice];
        if (resultado.status === 'fulfilled') {
          colecoes[nome] = resultado.value.docs.map((d) => ({ id: d.id, dados: serializar(d.data()) }));
          total += colecoes[nome].length;
        } else {
          console.error(resultado.reason);
          colecoes[nome] = [];
          falhas.push(nome);
        }
      });
      const { id: _empresaIdInterno, ...empresaSemId } = empresaDados || {};
      const backup = {
        formato: FORMATO_BACKUP,
        versao: 1,
        exportadoEm: new Date().toISOString(),
        empresaId: ctx.empresaId,
        completo: falhas.length === 0,
        falhas,
        empresa: serializar(empresaSemId),
        colecoes,
      };
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `dux-backup-${hojeISO()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      registrarHistorico(ctx, {
        acao: 'exportou',
        entidade: 'backup',
        descricao: `${total} registros${falhas.length ? ` · parcial, sem: ${falhas.join(', ')}` : ' · completo'}`,
      });
      if (falhas.length) {
        statusBackup(`Backup baixado, mas PARCIAL: não foi possível ler ${falhas.join(', ')}. Confira as permissões e exporte de novo.`);
        toast('Backup parcial baixado. Veja o aviso na tela.', 'erro');
      } else {
        statusBackup(`Backup completo baixado: ${total} registros de ${COLECOES_BACKUP.length} subcoleções.`);
        toast('Backup completo baixado.');
      }
    } catch (erro) {
      console.error(erro);
      statusBackup('Não foi possível gerar o backup agora. Tente de novo.');
      toast('Não foi possível gerar o backup.', 'erro');
    } finally {
      botao.disabled = false;
    }
  }

  async function restaurarBackup(arquivo) {
    if (!gestor || !ctx.podeEscrever || !arquivo) return;
    if (arquivo.size > TAMANHO_MAX_BACKUP) {
      toast('Arquivo grande demais para um backup (limite de 25 MB).', 'erro');
      return;
    }
    let analise;
    try {
      analise = analisarBackup(JSON.parse(await arquivo.text()));
    } catch (erro) {
      console.error(erro);
      statusBackup(erro?.message || 'Não foi possível ler o arquivo de backup.');
      toast('Arquivo de backup inválido.', 'erro');
      return;
    }
    const resumoColecoes = COLECOES_BACKUP
      .filter((nome) => analise.colecoes[nome]?.length)
      .map((nome) => `${nome}: ${analise.colecoes[nome].length}`)
      .join(' · ');
    const outraEmpresa = analise.empresaIdOrigem && analise.empresaIdOrigem !== ctx.empresaId;
    const ok = await confirmar({
      titulo: 'Restaurar este backup?',
      texto:
        `${analise.total} registros (${resumoColecoes}) serão gravados na empresa atual, ` +
        'sobrescrevendo registros com o mesmo ID. Registros que não estão no backup NÃO são apagados. ' +
        'Membros/acessos e arquivos anexos não são restaurados.' +
        (outraEmpresa ? ' Atenção: este backup foi exportado de OUTRA empresa.' : '') +
        (analise.ignoradas.length ? ` Coleções ignoradas por segurança: ${analise.ignoradas.join(', ')}.` : ''),
      textoConfirmar: 'Restaurar backup',
    });
    if (!ok) {
      statusBackup('Restauração cancelada. Nada foi alterado.');
      return;
    }
    statusBackup(`Restaurando ${analise.total} registros… não feche a página.`);
    let gravados = 0;
    try {
      const operacoes = [];
      for (const nome of COLECOES_BACKUP) {
        for (const item of analise.colecoes[nome] || []) {
          operacoes.push({ nome, id: item.id, dados: desserializar(item.dados) });
        }
      }
      // Lotes de até 400 (limite do batch é 500). Se um lote falhar,
      // os anteriores já foram gravados: o aviso diz quanto entrou.
      for (let i = 0; i < operacoes.length; i += 400) {
        const lote = writeBatch(db);
        for (const op of operacoes.slice(i, i + 400)) {
          lote.set(doc(db, 'empresas', ctx.empresaId, op.nome, op.id), op.dados);
        }
        await lote.commit();
        gravados += Math.min(400, operacoes.length - i);
        statusBackup(`Restaurando… ${gravados}/${operacoes.length} registros gravados.`);
      }
      // Dados da empresa: só campos seguros, fora do lote (regras de
      // dono/admin podem barrar gestor; isso não desfaz o resto).
      // Plano, status e dono nunca vêm do arquivo.
      let empresaAviso = '';
      if (analise.empresa) {
        const seguros = {};
        const dadosEmpresa = desserializar(analise.empresa);
        if (typeof dadosEmpresa.nome === 'string' && dadosEmpresa.nome.trim()) {
          seguros.nome = dadosEmpresa.nome.trim();
        }
        if (['juridico', 'contabil', 'imobiliario', 'clinica', 'outro'].includes(dadosEmpresa.segmento)) {
          seguros.segmento = dadosEmpresa.segmento;
        }
        if (Array.isArray(dadosEmpresa.feriadosExtras)) {
          seguros.feriadosExtras = dadosEmpresa.feriadosExtras;
        }
        if (Object.keys(seguros).length) {
          try {
            await writeBatch(db)
              .set(doc(db, 'empresas', ctx.empresaId), seguros, { merge: true })
              .commit();
            if (ctx.recarregarEmpresa) await ctx.recarregarEmpresa().catch(() => {});
          } catch (erro) {
            console.error(erro);
            empresaAviso = ' Os dados da empresa (nome/segmento/feriados) não foram restaurados — confira em Configurações.';
          }
        }
      }
      registrarHistorico(ctx, {
        acao: 'restaurou',
        entidade: 'backup',
        descricao: `${gravados} registros restaurados de arquivo${outraEmpresa ? ' de outra empresa' : ''}`,
      });
      statusBackup(`Restauração concluída: ${gravados} registros gravados.${empresaAviso}`);
      toast('Backup restaurado.');
    } catch (erro) {
      console.error(erro);
      statusBackup(
        `A restauração parou com ${gravados}/${analise.total} registros gravados. ` +
        'Confira as permissões e tente de novo: restaurar o mesmo arquivo por cima é seguro (mesmos IDs).'
      );
      toast('Restauração incompleta. Veja o aviso na tela.', 'erro');
    }
  }

  const arquivoBackupEl = container.querySelector('#backup-arquivo');
  arquivoBackupEl?.addEventListener('change', async () => {
    const arquivo = arquivoBackupEl.files?.[0];
    arquivoBackupEl.value = ''; // permite escolher o mesmo arquivo de novo
    await restaurarBackup(arquivo);
  });

  container.addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    if (botao.dataset.acao === 'backup-exportar') {
      exportarBackup(botao);
      return;
    }
    if (botao.dataset.acao === 'csv-prazos') {
      if (prazos.length === 0) { toast('Nenhum prazo para exportar.', 'erro'); return; }
      baixarCSV(
        `prazos-${hojeISO()}.csv`,
        ['Tipo', 'Cadastro', 'Data fatal', 'Data interna', 'Margem (dias)', 'Status', 'Responsável', 'Conferido por', 'Observação'],
        [...prazos]
          .sort((a, b) => String(a.dataFatal || '').localeCompare(String(b.dataFatal || '')))
          .map((p) => [
            p.tipo || '',
            tituloCadastro(p.cadastroId),
            fmtData(p.dataFatal),
            fmtData(p.dataInterna),
            p.margemInternaDias ?? '',
            STATUS_PRAZO[p.status || 'pendente'] || p.status || '',
            nomeMembro(ctx.membros, p.responsavelUid),
            p.conferidoPor ? nomeMembro(ctx.membros, p.conferidoPor) : '',
            p.observacao || '',
          ])
      );
      toast('Planilha de prazos baixada.');
    }
    if (botao.dataset.acao === 'csv-cadastros') {
      if (cadastros.length === 0) { toast('Nenhum cadastro para exportar.', 'erro'); return; }
      baixarCSV(
        `cadastros-${hojeISO()}.csv`,
        ['Título', 'Identificador', 'Cliente', 'Parte contrária', 'Envolvidos', 'Tribunal', 'Vara', 'Classe', 'Assunto', 'Fase', 'Distribuição', 'Valor da causa', 'Próximo ato', 'Responsável'],
        [...cadastros]
          .sort((a, b) => String(a.titulo || '').localeCompare(String(b.titulo || '')))
          .map((c) => [
            c.titulo || '',
            c.identificador || '',
            c.cliente || '',
            c.parteContraria || '',
            c.partes || '',
            c.tribunal || '',
            c.vara || '',
            c.classe || '',
            c.assunto || '',
            c.fase || '',
            fmtData(c.dataDistribuicao),
            c.valorCausa ?? '',
            c.proximoAto || '',
            nomeMembro(ctx.membros, c.responsavelUid),
          ])
      );
      toast('Planilha de cadastros baixada.');
    }
  });

  const cancelarCadastros = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'cadastros'),
    (snap) => {
      cadastros = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      carregou.cadastros = true;
      renderizar();
    },
    (erro) => {
      console.error(erro);
      conteudoEl.innerHTML = estadoVazio('Não foi possível carregar.', 'Recarregue a página e tente de novo.');
    }
  );
  const cancelarPrazos = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'prazos'),
    (snap) => {
      prazos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      carregou.prazos = true;
      renderizar();
    },
    (erro) => console.error(erro)
  );

  return () => {
    cancelarCadastros();
    cancelarPrazos();
  };
}
