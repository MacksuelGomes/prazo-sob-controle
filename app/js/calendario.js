// Módulo Calendário — grade mensal com prazos (dataFatal) e pautas (dataHora).

import { onSnapshot } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  colecaoEmpresa,
  esc,
  fmtData,
  fmtDataHora,
  hojeISO,
  estadoVazio,
  badge,
  cabecalhoModulo,
} from './ui.js';
import { TIPOS_PAUTA } from './pautas.js';

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
const DIAS_SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

export function montarCalendario(container, ctx) {
  let prazos = [];
  let pautas = [];
  const agora = new Date();
  let ano = agora.getFullYear();
  let mes = agora.getMonth();
  let diaSelecionado = hojeISO();

  container.innerHTML = `
    ${cabecalhoModulo({
      titulo: 'Calendário',
      apoio: 'Prazos na data fatal e pautas no dia do compromisso. Clique num dia para ver os itens.',
      podeEscrever: false,
    })}
    <div class="calendario-topo">
      <button type="button" class="botao-mini" data-acao="mes-anterior">← Mês anterior</button>
      <h2 id="calendario-titulo" class="calendario-titulo"></h2>
      <button type="button" class="botao-mini" data-acao="mes-seguinte">Mês seguinte →</button>
    </div>
    <div class="calendario-legenda">
      <span><i class="ponto ponto-prazo"></i> Prazo</span>
      <span><i class="ponto ponto-vencido"></i> Prazo vencido</span>
      <span><i class="ponto ponto-pauta"></i> Pauta</span>
    </div>
    <div id="calendario-grade"></div>
    <h2 class="subtitulo" id="calendario-dia-titulo"></h2>
    <div id="calendario-dia"></div>`;

  const gradeEl = container.querySelector('#calendario-grade');
  const tituloEl = container.querySelector('#calendario-titulo');
  const diaTituloEl = container.querySelector('#calendario-dia-titulo');
  const diaEl = container.querySelector('#calendario-dia');

  function itensDoDia(iso) {
    return {
      prazos: prazos.filter((p) => p.dataFatal === iso),
      pautas: pautas.filter((p) => String(p.dataHora || '').slice(0, 10) === iso),
    };
  }

  function renderizar() {
    tituloEl.textContent = `${MESES[mes]} de ${ano}`;
    const primeiro = new Date(ano, mes, 1);
    const deslocamento = (primeiro.getDay() + 6) % 7; // segunda = 0
    const diasNoMes = new Date(ano, mes + 1, 0).getDate();
    const hoje = hojeISO();

    let celulas = DIAS_SEMANA.map((d) => `<div class="calendario-semana">${d}</div>`).join('');
    for (let i = 0; i < deslocamento; i += 1) {
      celulas += '<div class="calendario-dia vazio-dia"></div>';
    }
    for (let dia = 1; dia <= diasNoMes; dia += 1) {
      const iso = `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      const { prazos: prazosDia, pautas: pautasDia } = itensDoDia(iso);
      const vencidos = prazosDia.filter(
        (p) => p.status !== 'concluido' && iso < hoje
      ).length;
      const classes = [
        'calendario-dia',
        iso === hoje ? 'hoje' : '',
        iso === diaSelecionado ? 'selecionado' : '',
        vencidos ? 'com-vencido' : '',
      ].join(' ');
      celulas += `
        <button type="button" class="${classes}" data-dia="${iso}"
          aria-label="${dia} de ${MESES[mes]}: ${prazosDia.length} prazos, ${pautasDia.length} pautas">
          <span class="calendario-numero">${dia}</span>
          <span class="calendario-pontos">
            ${prazosDia.length ? `<i class="ponto ${vencidos ? 'ponto-vencido' : 'ponto-prazo'}"></i>` : ''}
            ${pautasDia.length ? '<i class="ponto ponto-pauta"></i>' : ''}
          </span>
          ${prazosDia.length + pautasDia.length
            ? `<span class="calendario-contagem">${prazosDia.length + pautasDia.length}</span>`
            : ''}
        </button>`;
    }
    gradeEl.innerHTML = `<div class="calendario-grade">${celulas}</div>`;

    diaTituloEl.textContent = `Dia ${fmtData(diaSelecionado)}${diaSelecionado === hoje ? ' (hoje)' : ''}`;
    const { prazos: prazosDia, pautas: pautasDia } = itensDoDia(diaSelecionado);
    if (prazosDia.length === 0 && pautasDia.length === 0) {
      diaEl.innerHTML = estadoVazio('Nada neste dia.', 'Nenhum prazo fatal nem pauta marcados.');
      return;
    }
    const hoje2 = hojeISO();
    diaEl.innerHTML = `<ul class="lista">
      ${pautasDia
        .sort((a, b) => String(a.dataHora).localeCompare(String(b.dataHora)))
        .map(
          (pauta) => `
        <li class="item">
          <div class="item-corpo">
            <p class="item-titulo">${esc(TIPOS_PAUTA[pauta.tipo] || 'Compromisso')} ${badge('pauta', 'badge-neutra')}</p>
            <p class="item-meta"><span><strong>${fmtDataHora(pauta.dataHora)}</strong></span>
            ${pauta.localOuLink ? `<span>${esc(pauta.localOuLink)}</span>` : ''}</p>
          </div>
        </li>`
        )
        .join('')}
      ${prazosDia
        .map((prazo) => {
          const vencido = prazo.status !== 'concluido' && prazo.dataFatal < hoje2;
          return `
        <li class="item ${vencido ? 'urgencia-vencido' : ''}">
          <div class="item-corpo">
            <p class="item-titulo">${esc(prazo.tipo || 'Prazo')}
              ${badge(vencido ? 'vencido' : 'prazo fatal', vencido ? 'badge-status-pendente' : 'badge-destaque')}
            </p>
            <p class="item-meta"><span>Data interna: ${fmtData(prazo.dataInterna)}</span>
            <span>Status: ${esc(prazo.status || 'pendente')}</span></p>
          </div>
        </li>`;
        })
        .join('')}
    </ul>`;
  }

  container.addEventListener('click', (evento) => {
    const botaoMes = evento.target.closest('[data-acao]');
    if (botaoMes) {
      if (botaoMes.dataset.acao === 'mes-anterior') {
        mes -= 1;
        if (mes < 0) { mes = 11; ano -= 1; }
      }
      if (botaoMes.dataset.acao === 'mes-seguinte') {
        mes += 1;
        if (mes > 11) { mes = 0; ano += 1; }
      }
      renderizar();
      return;
    }
    const dia = evento.target.closest('[data-dia]');
    if (dia) {
      diaSelecionado = dia.dataset.dia;
      renderizar();
    }
  });

  const cancelarPrazos = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'prazos'),
    (snap) => {
      prazos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizar();
    },
    (erro) => console.error(erro)
  );
  const cancelarPautas = onSnapshot(
    colecaoEmpresa(ctx.empresaId, 'pautas'),
    (snap) => {
      pautas = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderizar();
    },
    (erro) => console.error(erro)
  );

  renderizar();
  return () => {
    cancelarPrazos();
    cancelarPautas();
  };
}
