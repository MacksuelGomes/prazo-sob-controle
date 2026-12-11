// Módulo Importação em massa — CSV de cadastros e prazos, parse no navegador.
// Sem bibliotecas: separador ; ou , detectado pelo cabeçalho, aspas suportadas.

import {
  doc,
  collection,
  writeBatch,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';
import { rotuloCadastro } from './empresa.js';
import {
  esc,
  somarDias,
  validarCNJ,
  toast,
  estadoVazio,
  cabecalhoModulo,
  registrarHistorico,
} from './ui.js';

// Parser CSV simples com suporte a aspas e quebra de linha dentro de aspas.
export function parseCSV(texto) {
  const linhasBrutas = [];
  let linha = [];
  let campo = '';
  let emAspas = false;
  const separador = detectarSeparador(texto);
  for (let i = 0; i < texto.length; i += 1) {
    const c = texto[i];
    if (emAspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i += 1; }
        else emAspas = false;
      } else campo += c;
    } else if (c === '"') {
      emAspas = true;
    } else if (c === separador) {
      linha.push(campo.trim());
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i += 1;
      linha.push(campo.trim());
      campo = '';
      if (linha.some((v) => v !== '')) linhasBrutas.push(linha);
      linha = [];
    } else {
      campo += c;
    }
  }
  linha.push(campo.trim());
  if (linha.some((v) => v !== '')) linhasBrutas.push(linha);
  if (linhasBrutas.length === 0) return { cabecalho: [], linhas: [] };
  const cabecalho = linhasBrutas[0].map((h) => h.toLowerCase().trim());
  const linhas = linhasBrutas.slice(1).map((valores) => {
    const objeto = {};
    cabecalho.forEach((chave, indice) => { objeto[chave] = valores[indice] || ''; });
    return objeto;
  });
  return { cabecalho, linhas };
}

function detectarSeparador(texto) {
  const primeiraLinha = texto.split(/\r?\n/)[0] || '';
  return primeiraLinha.includes(';') ? ';' : ',';
}

// Aceita yyyy-mm-dd ou dd/mm/yyyy; devolve ISO ou ''.
function normalizarData(valor) {
  const texto = String(valor || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  const br = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return '';
}

export function montarImportacao(container, ctx) {
  const rotulos = rotuloCadastro(ctx.empresa.segmento);
  const juridico = ctx.empresa.segmento === 'juridico';
  let tipo = 'cadastros';
  let analise = null; // { validas: [dados], puladas: [{linha, motivo}] }

  const modeloCadastros = juridico
    ? 'titulo;identificador;partes;fase;proximoAto\nReclamação Silva x Empresa X;0000000-00.0000.0.00.0000;Silva x Empresa X;conhecimento;aguardar audiência'
    : 'titulo;identificador;partes;fase;proximoAto\nExemplo de cadastro;123;Envolvidos aqui;situação atual;próximo passo';
  const modeloPrazos =
    'tipo;dataFatal;margemInternaDias;observacao\nContestação;2027-01-15;3;exemplo — apague esta linha';

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Importação em massa',
      apoio: `Traga sua carteira atual de uma vez: ${rotulos.plural.toLowerCase()} e prazos por planilha CSV.`,
      podeEscrever: false,
    })}
    ${ctx.podeEscrever ? '' : '<div class="aviso">Seu papel é de leitura: você pode ver os modelos, mas não importar.</div>'}
    <div class="toolbar">
      <label class="toolbar-rotulo" for="importacao-tipo">Importar</label>
      <select id="importacao-tipo">
        <option value="cadastros">${esc(rotulos.plural)}</option>
        <option value="prazos">Prazos</option>
      </select>
      <label class="botao-mini botao-arquivo" for="importacao-arquivo">Escolher arquivo CSV</label>
      <input type="file" id="importacao-arquivo" accept=".csv,text/csv" hidden ${ctx.podeEscrever ? '' : 'disabled'}>
    </div>
    <h2 class="subtitulo">Modelo de planilha</h2>
    <p class="apoio">Copie o modelo, preencha no Excel ou Google Sheets e salve como CSV (separador ; ou ,).
    Datas em AAAA-MM-DD ou DD/MM/AAAA.${juridico ? ' O número CNJ é validado linha a linha.' : ''}</p>
    <pre class="modelo-csv" id="importacao-modelo"></pre>
    <button type="button" class="botao-mini" data-acao="baixar-modelo">Baixar modelo CSV</button>
    <div id="importacao-previa"></div>`;

  const modeloEl = container.querySelector('#importacao-modelo');
  const previaEl = container.querySelector('#importacao-previa');
  const arquivoEl = container.querySelector('#importacao-arquivo');

  function modeloAtual() {
    return tipo === 'cadastros' ? modeloCadastros : modeloPrazos;
  }

  function mostrarModelo() {
    modeloEl.textContent = modeloAtual();
    previaEl.innerHTML = '';
    analise = null;
  }

  function analisar(linhas) {
    const validas = [];
    const puladas = [];
    linhas.forEach((linha, indice) => {
      const numero = indice + 2; // linha 1 é o cabeçalho
      if (tipo === 'cadastros') {
        if (!linha.titulo) {
          puladas.push({ linha: numero, motivo: 'sem título' });
          return;
        }
        let identificador = linha.identificador || '';
        if (juridico) {
          const validacao = validarCNJ(identificador);
          if (!validacao.valido) {
            puladas.push({ linha: numero, motivo: validacao.erro });
            return;
          }
          identificador = validacao.formatado;
        }
        validas.push({
          titulo: linha.titulo,
          identificador,
          partes: linha.partes || '',
          fase: linha.fase || '',
          proximoAto: linha.proximoato || linha.proximoAto || '',
          responsavelUid: ctx.perfil.uid,
          tipo: ctx.empresa.segmento,
        });
      } else {
        const dataFatal = normalizarData(linha.datafatal || linha.dataFatal);
        if (!linha.tipo) {
          puladas.push({ linha: numero, motivo: 'sem tipo de prazo' });
          return;
        }
        if (!dataFatal) {
          puladas.push({ linha: numero, motivo: 'dataFatal inválida (use AAAA-MM-DD ou DD/MM/AAAA)' });
          return;
        }
        const margem = Math.max(0, parseInt(linha.margeminternadias, 10) || 3);
        validas.push({
          tipo: linha.tipo,
          dataFatal,
          margemInternaDias: margem,
          dataInterna: somarDias(dataFatal, -margem),
          observacao: linha.observacao || '',
          cadastroId: '',
          responsavelUid: ctx.perfil.uid,
          status: 'pendente',
        });
      }
    });
    return { validas, puladas };
  }

  function mostrarPrevia() {
    if (!analise) return;
    const { validas, puladas } = analise;
    const amostra = validas.slice(0, 5);
    previaEl.innerHTML = `
      <h2 class="subtitulo">Prévia da importação</h2>
      <p class="apoio"><strong>${validas.length}</strong> linhas prontas para importar ·
      <strong>${puladas.length}</strong> serão puladas.</p>
      ${amostra.length ? `<ul class="lista">${amostra
        .map(
          (item) => `<li class="item"><div class="item-corpo">
            <p class="item-titulo">${esc(item.titulo || item.tipo)}</p>
            <p class="item-meta">${esc(item.identificador || item.dataFatal || '')}</p>
          </div></li>`
        )
        .join('')}</ul>
      ${validas.length > 5 ? `<p class="apoio">…e mais ${validas.length - 5} linhas.</p>` : ''}` : ''}
      ${puladas.length ? `<div class="aviso"><strong>Linhas puladas:</strong>
        <ul class="lista-simples">${puladas
          .slice(0, 10)
          .map((p) => `<li>Linha ${p.linha}: ${esc(p.motivo)}</li>`)
          .join('')}</ul>
        ${puladas.length > 10 ? `<p>…e mais ${puladas.length - 10}.</p>` : ''}</div>` : ''}
      ${validas.length && ctx.podeEscrever
        ? `<button type="button" class="botao botao-primario botao-importar" data-acao="importar">
             Importar ${validas.length} ${tipo === 'cadastros' ? rotulos.plural.toLowerCase() : 'prazos'}
           </button>`
        : ''}`;
  }

  async function importar() {
    if (!analise || analise.validas.length === 0) return;
    const colecao = tipo === 'cadastros' ? 'cadastros' : 'prazos';
    const loteMaximo = 450; // limite do batch do Firestore é 500
    let importados = 0;
    for (let i = 0; i < analise.validas.length; i += loteMaximo) {
      const lote = writeBatch(db);
      analise.validas.slice(i, i + loteMaximo).forEach((dados) => {
        const ref = doc(collection(db, 'empresas', ctx.empresaId, colecao));
        lote.set(ref, { ...dados, criadoEm: serverTimestamp(), criadoPor: ctx.perfil.uid });
        importados += 1;
      });
      await lote.commit();
    }
    registrarHistorico(ctx, {
      acao: 'importou',
      entidade: colecao,
      descricao: `${importados} registros via CSV (${analise.puladas.length} pulados)`,
    });
    previaEl.innerHTML = `
      <div class="vazio">
        <p><strong>Importação concluída.</strong></p>
        <p>${importados} registros importados · ${analise.puladas.length} linhas puladas.
        Veja o resultado no módulo ${tipo === 'cadastros' ? esc(rotulos.plural) : 'Prazos'}.</p>
      </div>`;
    toast(`${importados} registros importados.`);
    analise = null;
    arquivoEl.value = '';
  }

  container.querySelector('#importacao-tipo').addEventListener('change', (evento) => {
    tipo = evento.target.value;
    mostrarModelo();
  });

  arquivoEl.addEventListener('change', async () => {
    const arquivo = arquivoEl.files?.[0];
    if (!arquivo) return;
    try {
      const texto = await arquivo.text();
      const { linhas } = parseCSV(texto);
      if (linhas.length === 0) {
        previaEl.innerHTML = estadoVazio('Arquivo vazio.', 'Confira se o CSV tem cabeçalho e pelo menos uma linha.');
        return;
      }
      analise = analisar(linhas);
      mostrarPrevia();
    } catch (erro) {
      console.error(erro);
      previaEl.innerHTML = estadoVazio('Não foi possível ler o arquivo.', 'Salve como CSV e tente de novo.');
    }
  });

  container.addEventListener('click', async (evento) => {
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    if (botao.dataset.acao === 'baixar-modelo') {
      const blob = new Blob([modeloAtual()], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `modelo-${tipo}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    }
    if (botao.dataset.acao === 'importar') {
      botao.disabled = true;
      try {
        await importar();
      } catch (erro) {
        console.error(erro);
        toast('A importação falhou. Tente de novo.', 'erro');
        botao.disabled = false;
      }
    }
  });

  mostrarModelo();
  return () => {};
}
