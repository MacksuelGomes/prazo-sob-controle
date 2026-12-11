// Cálculo de prazo jurídico em dias úteis — Prazo sob Controle
// Módulo puro (sem Firebase/DOM): datas ISO yyyy-mm-dd entram e saem.
//
// Regras aplicadas (sugestão, sempre com conferência humana):
// - CPC art. 219/224 e CLT art. 775: contagem em dias úteis, excluído o
//   dia do começo e incluído o do vencimento; se o vencimento cair em dia
//   não útil, prorroga para o próximo dia útil.
// - Dias corridos: mesma exclusão do dia inicial e prorrogação do final.
// - Feriados nacionais fixos e móveis (Carnaval, Sexta-feira Santa e
//   Corpus Christi são feriados forenses — Lei 5.010/66, art. 62).
// - Recesso forense, suspensões e feriados locais NÃO são automáticos:
//   cada empresa cadastra os seus em Configurações (feriadosExtras),
//   porque variam por tribunal/município e nem todo segmento é judicial.

export const REGRAS_CALCULO = {
  uteis: 'Dias úteis (CPC/CLT)',
  corridos: 'Dias corridos',
};

const FERIADOS_FIXOS = [
  ['01-01', 'Confraternização Universal'],
  ['04-21', 'Tiradentes'],
  ['05-01', 'Dia do Trabalhador'],
  ['09-07', 'Independência do Brasil'],
  ['10-12', 'Nossa Senhora Aparecida'],
  ['11-02', 'Finados'],
  ['11-15', 'Proclamação da República'],
  ['11-20', 'Dia Nacional de Zumbi e da Consciência Negra'],
  ['12-25', 'Natal'],
];

// ---------- Utilidades de data ISO (sem fuso: meio-dia UTC interno) ----------

function paraData(iso) {
  const [ano, mes, dia] = String(iso || '').slice(0, 10).split('-').map(Number);
  if (!ano || !mes || !dia) return null;
  return new Date(Date.UTC(ano, mes - 1, dia, 12));
}

function paraISO(data) {
  const mes = String(data.getUTCMonth() + 1).padStart(2, '0');
  const dia = String(data.getUTCDate()).padStart(2, '0');
  return `${data.getUTCFullYear()}-${mes}-${dia}`;
}

function somarDiasCorridosISO(iso, dias) {
  const data = paraData(iso);
  if (!data) return '';
  data.setUTCDate(data.getUTCDate() + dias);
  return paraISO(data);
}

// Domingo de Páscoa pelo computus gregoriano (algoritmo anônimo).
function pascoaISO(ano) {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

// ---------- Feriados ----------

const cacheFeriados = new Map();

// Feriados nacionais do ano: [{ data: 'yyyy-mm-dd', nome }], ordenados.
export function feriadosNacionais(ano) {
  if (cacheFeriados.has(ano)) return cacheFeriados.get(ano);
  const pascoa = pascoaISO(ano);
  const lista = [
    ...FERIADOS_FIXOS.map(([mesDia, nome]) => ({ data: `${ano}-${mesDia}`, nome })),
    { data: somarDiasCorridosISO(pascoa, -48), nome: 'Carnaval (segunda-feira)' },
    { data: somarDiasCorridosISO(pascoa, -47), nome: 'Carnaval (terça-feira)' },
    { data: somarDiasCorridosISO(pascoa, -2), nome: 'Sexta-feira Santa' },
    { data: somarDiasCorridosISO(pascoa, 60), nome: 'Corpus Christi' },
  ].sort((a, b) => a.data.localeCompare(b.data));
  cacheFeriados.set(ano, lista);
  return lista;
}

// Normaliza feriadosExtras da empresa: aceita [{data, nome}] ou ['yyyy-mm-dd'].
function mapaExtras(feriadosExtras) {
  const mapa = new Map();
  for (const item of feriadosExtras || []) {
    const data = typeof item === 'string' ? item : item?.data;
    if (data) mapa.set(String(data).slice(0, 10), (typeof item === 'object' && item.nome) || 'Feriado/suspensão da empresa');
  }
  return mapa;
}

// Nome do feriado na data (nacional ou da empresa), ou '' se não for feriado.
export function nomeFeriado(iso, feriadosExtras = []) {
  const data = String(iso || '').slice(0, 10);
  if (!paraData(data)) return '';
  const extra = mapaExtras(feriadosExtras).get(data);
  if (extra) return extra;
  const ano = Number(data.slice(0, 4));
  return feriadosNacionais(ano).find((f) => f.data === data)?.nome || '';
}

export function isDiaUtil(iso, feriadosExtras = []) {
  const data = paraData(iso);
  if (!data) return false;
  const diaSemana = data.getUTCDay();
  if (diaSemana === 0 || diaSemana === 6) return false;
  return !nomeFeriado(iso, feriadosExtras);
}

// A própria data se for dia útil; senão o próximo dia útil (prorrogação).
export function proximoDiaUtil(iso, feriadosExtras = []) {
  let atual = String(iso || '').slice(0, 10);
  if (!paraData(atual)) return '';
  while (!isDiaUtil(atual, feriadosExtras)) atual = somarDiasCorridosISO(atual, 1);
  return atual;
}

// Soma dias úteis. Por padrão exclui o dia inicial (CPC art. 224):
// somarDiasUteis('2026-12-24', 1) conta 28/12 como o 1º dia útil
// (25/12 é Natal, 26-27/12 fim de semana). dias negativo anda para trás.
export function somarDiasUteis(dataInicio, dias, { incluirInicio = false, feriadosExtras = [] } = {}) {
  let atual = String(dataInicio || '').slice(0, 10);
  if (!paraData(atual) || !Number.isFinite(dias)) return '';
  const passo = dias < 0 ? -1 : 1;
  let restantes = Math.abs(Math.trunc(dias));
  if (incluirInicio && restantes > 0 && isDiaUtil(atual, feriadosExtras)) restantes -= 1;
  while (restantes > 0) {
    atual = somarDiasCorridosISO(atual, passo);
    if (isDiaUtil(atual, feriadosExtras)) restantes -= 1;
  }
  return atual;
}

// Calcula a data fatal sugerida a partir da disponibilização/publicação.
// Retorna { dataFatal, prorrogado, regra } ou null se entrada inválida.
// prorrogado = o vencimento bruto caiu em dia não útil e foi empurrado.
export function calcularPrazo({ dataBase, dias, regra = 'uteis', feriadosExtras = [] } = {}) {
  const base = String(dataBase || '').slice(0, 10);
  const quantidade = Math.trunc(Number(dias));
  if (!paraData(base) || !Number.isFinite(quantidade) || quantidade <= 0) return null;
  if (regra === 'corridos') {
    const bruto = somarDiasCorridosISO(base, quantidade);
    const dataFatal = proximoDiaUtil(bruto, feriadosExtras);
    return { dataFatal, prorrogado: dataFatal !== bruto, regra };
  }
  // Dias úteis: o resultado já cai em dia útil por construção.
  const dataFatal = somarDiasUteis(base, quantidade, { feriadosExtras });
  return { dataFatal, prorrogado: false, regra: 'uteis' };
}

// Texto curto da origem do cálculo, para lista/detalhe do prazo.
// origem: { dataBase, dias, regra }
export function descreverOrigemCalculo(origem) {
  if (!origem?.dataBase || !origem?.dias) return '';
  const [ano, mes, dia] = String(origem.dataBase).slice(0, 10).split('-');
  const base = dia && mes && ano ? `${dia}/${mes}/${ano}` : origem.dataBase;
  const rotulo = REGRAS_CALCULO[origem.regra] || REGRAS_CALCULO.uteis;
  return `Calculado: ${origem.dias} ${origem.regra === 'corridos' ? 'dias corridos' : 'dias úteis'} de ${base} (${rotulo})`;
}
