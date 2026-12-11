// Utilidades compartilhadas de interface — Prazo sob Controle
// Formatação, datas, validação CNJ, modal de formulário, confirmação e toast.

import {
  collection,
  addDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { db } from './firebase-config.js';

// ---------- Referências de coleções da empresa ----------

export function colecaoEmpresa(empresaId, nome) {
  return collection(db, 'empresas', empresaId, nome);
}

// ---------- Texto ----------

export function esc(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function resumir(texto, limite = 90) {
  const limpo = String(texto || '').replace(/\s+/g, ' ').trim();
  return limpo.length > limite ? `${limpo.slice(0, limite - 1)}…` : limpo;
}

// ---------- Datas (strings ISO yyyy-mm-dd / datetime-local) ----------

export function hojeISO() {
  const agora = new Date();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${agora.getFullYear()}-${mes}-${dia}`;
}

export function somarDias(iso, dias) {
  if (!iso) return '';
  const [ano, mes, dia] = iso.split('-').map(Number);
  const data = new Date(ano, mes - 1, dia);
  data.setDate(data.getDate() + dias);
  const m = String(data.getMonth() + 1).padStart(2, '0');
  const d = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${m}-${d}`;
}

// Diferença em dias entre uma data ISO e hoje (negativo = passou).
export function diasAte(iso) {
  if (!iso) return null;
  const [ano, mes, dia] = String(iso).slice(0, 10).split('-').map(Number);
  const alvo = new Date(ano, mes - 1, dia);
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return Math.round((alvo - hoje) / 86400000);
}

export function fmtData(iso) {
  if (!iso) return '—';
  const [ano, mes, dia] = String(iso).slice(0, 10).split('-');
  if (!ano || !mes || !dia) return String(iso);
  return `${dia}/${mes}/${ano}`;
}

export function fmtDataHora(valor) {
  if (!valor) return '—';
  const texto = String(valor);
  const [data, hora] = texto.split('T');
  return hora ? `${fmtData(data)} às ${hora.slice(0, 5)}` : fmtData(data);
}

export function rotuloDiasRestantes(iso) {
  const dias = diasAte(iso);
  if (dias === null) return '';
  if (dias < 0) return dias === -1 ? 'venceu ontem' : `venceu há ${-dias} dias`;
  if (dias === 0) return 'vence hoje';
  if (dias === 1) return 'vence amanhã';
  return `em ${dias} dias`;
}

// ---------- Número CNJ ----------
// Formato: NNNNNNN-DD.AAAA.J.TR.OOOO (20 dígitos).
// Dígito verificador: DD = 98 - ((base de 18 dígitos + "00") mod 97).

export function apenasDigitos(valor) {
  return String(valor || '').replace(/\D/g, '');
}

export function formatarCNJ(valor) {
  const d = apenasDigitos(valor);
  if (d.length !== 20) return String(valor || '').trim();
  return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d[13]}.${d.slice(14, 16)}.${d.slice(16, 20)}`;
}

export function validarCNJ(valor) {
  const d = apenasDigitos(valor);
  if (d.length !== 20) {
    return { valido: false, erro: 'Número CNJ deve ter 20 dígitos: 0000000-00.0000.0.00.0000.' };
  }
  const base = d.slice(0, 7) + d.slice(9); // 18 dígitos, sem o verificador
  const resto = Number(BigInt(`${base}00`) % 97n);
  const esperado = String(98 - resto).padStart(2, '0');
  if (d.slice(7, 9) !== esperado) {
    return { valido: false, erro: `Dígito verificador do CNJ inválido (esperado ${esperado}). Confira o número.` };
  }
  return { valido: true, formatado: formatarCNJ(d) };
}

// ---------- Toast ----------

let toastTimer = null;

export function toast(mensagem, tipo = 'sucesso') {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = mensagem;
  el.className = `toast toast-${tipo} visivel`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visivel'), 3600);
}

// ---------- Modal genérico ----------

function abrirModal(conteudoHtml) {
  fecharModal();
  const fundo = document.createElement('div');
  fundo.id = 'modal-fundo';
  fundo.className = 'modal-fundo';
  fundo.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${conteudoHtml}</div>`;
  fundo.addEventListener('mousedown', (evento) => {
    if (evento.target === fundo) fecharModal();
  });
  document.body.appendChild(fundo);
  const primeiro = fundo.querySelector('input, select, textarea, button');
  if (primeiro) primeiro.focus();
  return fundo;
}

export function fecharModal() {
  document.getElementById('modal-fundo')?.remove();
}

// Confirmação (excluir etc.). Resolve true/false.
export function confirmar({ titulo, texto, textoConfirmar = 'Confirmar' }) {
  return new Promise((resolve) => {
    const fundo = abrirModal(`
      <h2>${esc(titulo)}</h2>
      <p class="apoio">${esc(texto)}</p>
      <div class="modal-acoes">
        <button type="button" class="botao botao-secundario" data-acao="cancelar">Cancelar</button>
        <button type="button" class="botao botao-perigo" data-acao="confirmar">${esc(textoConfirmar)}</button>
      </div>`);
    fundo.querySelector('[data-acao="cancelar"]').addEventListener('click', () => {
      fecharModal();
      resolve(false);
    });
    fundo.querySelector('[data-acao="confirmar"]').addEventListener('click', () => {
      fecharModal();
      resolve(true);
    });
  });
}

// Formulário em modal a partir de especificação de campos:
// campos: [{ nome, rotulo, tipo, valor, obrigatorio, opcoes:[{valor,rotulo}],
//            dica, placeholder, linhas, min, passo }]
// aoSalvar(valores) pode lançar Error com mensagem amigável (modal continua
// aberto) ou retornar false para manter aberto sem erro.
export function abrirFormulario({ titulo, campos, textoSalvar = 'Salvar', aoSalvar }) {
  const camposHtml = campos
    .map((campo) => {
      const id = `campo-${campo.nome}`;
      const valor = campo.valor ?? '';
      let controle;
      if (campo.tipo === 'select') {
        const opcoes = (campo.opcoes || [])
          .map(
            (op) =>
              `<option value="${esc(op.valor)}" ${String(op.valor) === String(valor) ? 'selected' : ''}>${esc(op.rotulo)}</option>`
          )
          .join('');
        controle = `<select id="${id}" name="${campo.nome}">${opcoes}</select>`;
      } else if (campo.tipo === 'arquivo') {
        controle = `<input id="${id}" name="${campo.nome}" type="file"
          ${campo.aceitar ? `accept="${esc(campo.aceitar)}"` : ''}>`;
      } else if (campo.tipo === 'textarea') {
        controle = `<textarea id="${id}" name="${campo.nome}" rows="${campo.linhas || 4}" placeholder="${esc(campo.placeholder || '')}">${esc(valor)}</textarea>`;
      } else {
        controle = `<input id="${id}" name="${campo.nome}" type="${campo.tipo || 'text'}"
          value="${esc(valor)}" placeholder="${esc(campo.placeholder || '')}"
          ${campo.min !== undefined ? `min="${campo.min}"` : ''}
          ${campo.passo !== undefined ? `step="${campo.passo}"` : ''}>`;
      }
      return `
        <label for="${id}">${esc(campo.rotulo)}${campo.obrigatorio ? ' *' : ''}</label>
        ${controle}
        ${campo.dica ? `<p class="dica">${esc(campo.dica)}</p>` : ''}`;
    })
    .join('');

  const fundo = abrirModal(`
    <h2>${esc(titulo)}</h2>
    <form id="form-modal" novalidate>
      ${camposHtml}
      <p class="erro" id="erro-modal" role="alert" hidden></p>
      <div class="modal-acoes">
        <button type="button" class="botao botao-secundario" data-acao="cancelar">Cancelar</button>
        <button type="submit" class="botao botao-primario">${esc(textoSalvar)}</button>
      </div>
    </form>`);

  const form = fundo.querySelector('#form-modal');
  const erroEl = fundo.querySelector('#erro-modal');

  fundo.querySelector('[data-acao="cancelar"]').addEventListener('click', fecharModal);

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    erroEl.hidden = true;
    const valores = {};
    for (const campo of campos) {
      const el = form.elements[campo.nome];
      // Campo de arquivo devolve o File (ou null), não texto.
      let valor = campo.tipo === 'arquivo'
        ? (el?.files?.[0] || null)
        : el ? el.value : '';
      if (typeof valor === 'string') valor = valor.trim();
      if (campo.obrigatorio && !valor) {
        erroEl.textContent = `Preencha: ${campo.rotulo}.`;
        erroEl.hidden = false;
        el?.focus();
        return;
      }
      valores[campo.nome] = valor;
    }
    const botoes = form.querySelectorAll('button');
    botoes.forEach((b) => { b.disabled = true; });
    try {
      const resultado = await aoSalvar(valores);
      if (resultado !== false) fecharModal();
    } catch (erro) {
      console.error(erro);
      erroEl.textContent = erro?.message || 'Não foi possível salvar. Tente de novo.';
      erroEl.hidden = false;
    } finally {
      botoes.forEach((b) => { b.disabled = false; });
    }
  });

  return fundo;
}

// ---------- Peças de lista ----------

export function estadoVazio(titulo, texto) {
  return `<div class="vazio"><p><strong>${esc(titulo)}</strong></p><p>${esc(texto)}</p></div>`;
}

export function badge(texto, classe = '') {
  return `<span class="badge ${classe}">${esc(texto)}</span>`;
}

// Opções de responsável a partir da lista de membros da empresa.
export function opcoesResponsavel(membros, { incluirVazio = true } = {}) {
  const opcoes = membros
    .filter((m) => m.ativo !== false)
    .map((m) => ({ valor: m.uid, rotulo: m.nome || m.email || m.uid }));
  return incluirVazio ? [{ valor: '', rotulo: 'Sem responsável' }, ...opcoes] : opcoes;
}

export function nomeMembro(membros, uid) {
  if (!uid) return 'Sem responsável';
  const membro = membros.find((m) => m.uid === uid);
  return membro ? membro.nome || membro.email : 'Membro removido';
}

// Cabeçalho padrão de módulo: título, apoio, busca/filtro e botão novo.
export function cabecalhoModulo({ titulo, apoio, rotuloNovo, podeEscrever }) {
  return `
    <div class="modulo-cabecalho">
      <div>
        <h1>${esc(titulo)}</h1>
        ${apoio ? `<p class="apoio">${esc(apoio)}</p>` : ''}
      </div>
      ${podeEscrever && rotuloNovo
        ? `<button type="button" class="botao botao-primario botao-novo" data-acao="novo">${esc(rotuloNovo)}</button>`
        : ''}
    </div>`;
}


// ---------- Moeda e momento ----------

export function fmtMoeda(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero) || valor === '' || valor === null || valor === undefined) return '—';
  return numero.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function fmtMomento(valor) {
  if (!valor) return 'agora';
  const data = typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
  if (Number.isNaN(data.getTime())) return '';
  return data.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

// Cabeçalho compacto para módulo embutido numa aba da ficha do cadastro.
export function cabecalhoEmbutido({ titulo, rotuloNovo, podeEscrever }) {
  return `
    <div class="aba-cabecalho">
      <h2>${esc(titulo)}</h2>
      ${podeEscrever && rotuloNovo
        ? `<button type="button" class="botao botao-primario botao-novo" data-acao="novo">${esc(rotuloNovo)}</button>`
        : ''}
    </div>`;
}

// ---------- Histórico e auditoria ----------
// Registro leve de quem fez o quê. Nunca bloqueia a ação principal:
// se o log falhar, a operação já concluída continua válida.
export function registrarHistorico(ctx, { acao, entidade, entidadeId = '', descricao = '', cadastroId = '' }) {
  if (!ctx?.empresaId || !ctx?.perfil) return;
  addDoc(colecaoEmpresa(ctx.empresaId, 'historico'), {
    uid: ctx.perfil.uid,
    nome: ctx.perfil.nome || ctx.perfil.email || '',
    acao,
    entidade,
    entidadeId,
    descricao,
    cadastroId: cadastroId || '',
    criadoEm: serverTimestamp(),
  }).catch((erro) => console.warn('Histórico não registrado:', erro));
}

// ---------- Arquivo e CSV ----------

export function fmtTamanho(bytes) {
  const numero = Number(bytes);
  if (!Number.isFinite(numero) || numero < 0) return '';
  if (numero < 1024) return `${numero} B`;
  if (numero < 1024 * 1024) return `${(numero / 1024).toFixed(0)} KB`;
  return `${(numero / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

function celulaCSV(valor) {
  const texto = String(valor ?? '');
  return /[";\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

// Baixa uma planilha CSV (separador ;, abre direto no Excel/Sheets pt-BR).
export function baixarCSV(nomeArquivo, cabecalho, linhas) {
  const conteudo = [cabecalho, ...linhas]
    .map((linha) => linha.map(celulaCSV).join(';'))
    .join('\r\n');
  const blob = new Blob([`﻿${conteudo}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
