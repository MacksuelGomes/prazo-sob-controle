// Dux Jurídico — modo demonstração local.
// Escritório, pessoas, processos e valores 100% fictícios. Nenhum dado
// sai do navegador: não usa Firebase, Firestore nem rede. As datas são
// relativas a hoje para a demo sempre mostrar vencido/hoje/próximos.

const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
const dia = (n, hora = 0, min = 0) => {
  const d = new Date(hoje); d.setDate(d.getDate() + n); d.setHours(hora, min, 0, 0); return d;
};
const fmt = (d) => d.toLocaleDateString('pt-BR');
const fmtHora = (d) => `${fmt(d)} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
const rel = (d) => {
  const n = Math.round((new Date(d).setHours(0,0,0,0) - hoje) / 864e5);
  if (n < 0) return n === -1 ? 'venceu ontem' : `venceu há ${-n} dias`;
  if (n === 0) return 'vence hoje';
  if (n === 1) return 'vence amanhã';
  return `em ${n} dias`;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const moeda = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const EQUIPE = [
  { nome: 'Helena Prado', papel: 'Dona', email: 'helena@pradoelins.exemplo' },
  { nome: 'Rafael Nunes', papel: 'Admin', email: 'rafael@pradoelins.exemplo' },
  { nome: 'Beatriz Lins', papel: 'Gestora', email: 'beatriz@pradoelins.exemplo' },
  { nome: 'Thiago Melo', papel: 'Operador', email: 'thiago@pradoelins.exemplo' },
  { nome: 'Camila Duarte', papel: 'Leitura', email: 'camila@pradoelins.exemplo' },
];

const PROCESSOS = [
  { id: 'p1', cnj: '1001234-24.2025.5.06.0101', cliente: 'Distribuidora Vale Verde Ltda. (fictícia)', contraria: 'J. S. Ferreira (fictício)', tribunal: 'TRT da 6ª Região', vara: '2ª Vara do Trabalho do Recife', classe: 'Reclamação Trabalhista', assunto: 'horas extras e adicional noturno', fase: 'Conhecimento', valor: 184500, responsavel: 'Rafael Nunes', proximo: 'Juntar cartões de ponto e contestar' },
  { id: 'p2', cnj: '1002456-92.2025.8.17.2001', cliente: 'Construtora Horizonte S.A. (fictícia)', contraria: 'Condomínio Parque das Águas (fictício)', tribunal: 'TJPE', vara: '5ª Vara Cível da Capital', classe: 'Ação de Cobrança', assunto: 'medições de obra não pagas', fase: 'Conhecimento', valor: 642300, responsavel: 'Helena Prado', proximo: 'Réplica à contestação' },
  { id: 'p3', cnj: '0987654-37.2024.5.06.0302', cliente: 'Rede Farma Boa Praça (fictícia)', contraria: 'M. A. Santos (fictícia)', tribunal: 'TRT da 6ª Região', vara: '1ª Vara do Trabalho de Paulista', classe: 'Reclamação Trabalhista', assunto: 'verbas rescisórias', fase: 'Execução', valor: 96700, responsavel: 'Beatriz Lins', proximo: 'Manifestar sobre cálculos de liquidação' },
  { id: 'p4', cnj: '1003789-49.2026.8.17.3002', cliente: 'Clínica Vitta Diagnósticos (fictícia)', contraria: 'Operadora Saúde Plena (fictícia)', tribunal: 'TJPE', vara: '3ª Vara Cível de Olinda', classe: 'Ação Declaratória', assunto: 'glosas de faturamento', fase: 'Conhecimento', valor: 318900, responsavel: 'Thiago Melo', proximo: 'Especificar provas' },
  { id: 'p5', cnj: '0765432-98.2025.4.05.8300', cliente: 'Transportes Rota Sul Ltda. (fictícia)', contraria: 'União Federal', tribunal: 'TRF da 5ª Região', vara: '7ª Vara Federal de Pernambuco', classe: 'Execução Fiscal', assunto: 'contribuições previdenciárias', fase: 'Execução', valor: 905400, responsavel: 'Helena Prado', proximo: 'Embargos à execução' },
  { id: 'p6', cnj: '1004901-72.2026.5.06.0104', cliente: 'Indústria Têxtil Aurora (fictícia)', contraria: 'P. R. Almeida (fictício)', tribunal: 'TRT da 6ª Região', vara: '4ª Vara do Trabalho do Recife', classe: 'Reclamação Trabalhista', assunto: 'equiparação salarial', fase: 'Recurso', valor: 132800, responsavel: 'Rafael Nunes', proximo: 'Contrarrazões ao recurso ordinário' },
  { id: 'p7', cnj: '0543210-97.2023.8.17.1001', cliente: 'Imobiliária Serra Azul (fictícia)', contraria: 'Espólio de F. Costa (fictício)', tribunal: 'TJPE', vara: '2ª Vara de Sucessões da Capital', classe: 'Inventário', assunto: 'partilha de imóveis', fase: 'Cumprimento de sentença', valor: 1270000, responsavel: 'Beatriz Lins', proximo: 'Apresentar esboço de partilha' },
  { id: 'p8', cnj: '1005678-42.2026.8.17.4003', cliente: 'Colégio Novo Horizonte (fictício)', contraria: 'A. B. Ribeiro (fictícia)', tribunal: 'TJPE', vara: '1ª Vara Cível de Jaboatão', classe: 'Ação de Indenização', assunto: 'responsabilidade civil', fase: 'Pré-processual', valor: 85000, responsavel: '', proximo: 'Definir responsável e estratégia' },
];
const proc = (id) => PROCESSOS.find((p) => p.id === id);

const PRAZOS = [
  { tipo: 'Manifestação sobre cálculos', processo: 'p3', fatal: dia(-2), interna: dia(-4), responsavel: 'Beatriz Lins', status: 'conferido', conferidoPor: 'Helena Prado' },
  { tipo: 'Contestação', processo: 'p1', fatal: dia(0), interna: dia(-1), responsavel: 'Rafael Nunes', status: 'conferido', conferidoPor: 'Beatriz Lins' },
  { tipo: 'Réplica', processo: 'p2', fatal: dia(0), interna: dia(0), responsavel: 'Helena Prado', status: 'pendente' },
  { tipo: 'Especificação de provas', processo: 'p4', fatal: dia(2), interna: dia(0), responsavel: 'Thiago Melo', status: 'pendente' },
  { tipo: 'Contrarrazões', processo: 'p6', fatal: dia(4), interna: dia(2), responsavel: 'Rafael Nunes', status: 'conferido', conferidoPor: 'Helena Prado' },
  { tipo: 'Embargos à execução', processo: 'p5', fatal: dia(5), interna: dia(2), responsavel: 'Helena Prado', status: 'conferido', conferidoPor: 'Rafael Nunes' },
  { tipo: 'Esboço de partilha', processo: 'p7', fatal: dia(6), interna: dia(3), responsavel: 'Beatriz Lins', status: 'pendente' },
  { tipo: 'Análise inicial e estratégia', processo: 'p8', fatal: dia(3), interna: dia(1), responsavel: '', status: 'pendente' },
  { tipo: 'Juntada de documentos', processo: 'p2', fatal: dia(9), interna: dia(6), responsavel: 'Thiago Melo', status: 'conferido', conferidoPor: 'Beatriz Lins' },
  { tipo: 'Recurso de revista — preparo', processo: 'p6', fatal: dia(13), interna: dia(9), responsavel: 'Rafael Nunes', status: 'pendente' },
];

const PAUTAS = [
  { tipo: 'Audiência de instrução', processo: 'p1', quando: dia(1, 9, 30), responsavel: 'Rafael Nunes', local: '2ª Vara do Trabalho do Recife', checklist: [['Testemunhas intimadas', true], ['Cartões de ponto separados', true], ['Roteiro de perguntas', false]] },
  { tipo: 'Reunião com cliente', processo: 'p2', quando: dia(0, 15, 0), responsavel: 'Helena Prado', local: 'Escritório / videoconferência', checklist: [['Resumo do caso', true], ['Proposta de acordo', false]] },
  { tipo: 'Perícia contábil', processo: 'p3', quando: dia(3, 10, 0), responsavel: 'Beatriz Lins', local: '1ª Vara do Trabalho de Paulista', checklist: [['Quesitos protocolados', true], ['Assistente técnico avisado', true], ['Documentos para o perito', false]] },
  { tipo: 'Audiência de conciliação', processo: 'p4', quando: dia(6, 11, 0), responsavel: 'Thiago Melo', local: 'CEJUSC Olinda', checklist: [['Alçada de acordo definida', false]] },
];

const PUBLICACOES = [
  { processo: 'p4', quando: dia(-1), fonte: 'Diário de Justiça Eletrônico', texto: 'Intimação para especificação de provas no prazo legal.', triagem: 'prazo' },
  { processo: 'p8', quando: dia(0), fonte: 'Diário de Justiça Eletrônico', texto: 'Despacho inicial: emendar a inicial e indicar o valor da causa.', triagem: 'pendente' },
  { processo: 'p6', quando: dia(0), fonte: 'Diário Eletrônico da Justiça do Trabalho', texto: 'Recurso ordinário recebido; prazo para contrarrazões.', triagem: 'pendente' },
  { processo: 'p7', quando: dia(-3), fonte: 'Diário de Justiça Eletrônico', texto: 'Homologada a avaliação dos imóveis do espólio.', triagem: 'ciencia' },
];

const DOCUMENTOS = [
  { nome: 'Procuração — Distribuidora Vale Verde.pdf', processo: 'p1', validade: dia(24), tamanho: '412 KB' },
  { nome: 'Contrato de honorários — Construtora Horizonte.pdf', processo: 'p2', validade: null, tamanho: '688 KB' },
  { nome: 'Certidão negativa — Transportes Rota Sul.pdf', processo: 'p5', validade: dia(5), tamanho: '203 KB' },
  { nome: 'Laudo pericial contábil.pdf', processo: 'p3', validade: null, tamanho: '2,4 MB' },
  { nome: 'Apólice de seguro garantia.pdf', processo: 'p5', validade: dia(-6), tamanho: '1,1 MB' },
];

const FINANCEIRO = [
  { descricao: 'Honorários mensais — Vale Verde', processo: 'p1', valor: 6500, vencimento: dia(2), tipo: 'receber', status: 'aberto' },
  { descricao: 'Êxito parcial — Farma Boa Praça', processo: 'p3', valor: 11800, vencimento: dia(-3), tipo: 'receber', status: 'aberto' },
  { descricao: 'Honorários — Construtora Horizonte', processo: 'p2', valor: 9200, vencimento: dia(7), tipo: 'receber', status: 'aberto' },
  { descricao: 'Custas e diligências', processo: 'p5', valor: 1740, vencimento: dia(1), tipo: 'pagar', status: 'aberto' },
  { descricao: 'Assinatura de publicações', processo: null, valor: 389, vencimento: dia(4), tipo: 'pagar', status: 'aberto' },
  { descricao: 'Honorários recebidos — Serra Azul', processo: 'p7', valor: 15000, vencimento: dia(-5), tipo: 'receber', status: 'baixado' },
];

const abertos = PRAZOS.filter((p) => p.status !== 'concluido');
const badgeStatus = (s) => s === 'conferido'
  ? '<span class="badge badge-status-conferido">Conferido</span>'
  : '<span class="badge badge-status-pendente">Aguardando conferência</span>';
const urgencia = (d) => { const n = Math.round((new Date(d).setHours(0,0,0,0) - hoje) / 864e5); return n < 0 ? 'urgencia-vencido' : n <= 1 ? 'urgencia-proximo' : 'urgencia-ok'; };

function linhaPrazo(p) {
  const pr = proc(p.processo);
  return `<li class="item ${urgencia(p.fatal)}"><div class="item-corpo">
    <p class="item-titulo">${esc(p.tipo)} ${badgeStatus(p.status)}</p>
    <p class="item-meta"><span class="mono">${esc(pr.cnj)}</span> · ${esc(pr.cliente)}</span></p>
    <p class="item-meta">Data fatal: <strong>${fmt(p.fatal)}</strong> (${rel(p.fatal)}) · Margem interna: <strong>${fmt(p.interna)}</strong> · Responsável: <strong>${esc(p.responsavel || 'sem responsável')}</strong>${p.conferidoPor ? ` · Conferido por ${esc(p.conferidoPor)}` : ''}</p>
  </div></li>`;
}

const cabecalho = (titulo, apoio) => `<div class="modulo-cabecalho"><div><h1>${titulo}</h1><p class="apoio">${apoio}</p></div></div>`;

const TELAS = {
  painel() {
    const vencidos = abertos.filter((p) => p.fatal < hoje).length;
    const vencemHoje = abertos.filter((p) => +p.fatal === +hoje).length;
    const sete = abertos.filter((p) => p.fatal > hoje && p.fatal <= dia(7)).length;
    const risco = [
      [abertos.filter((p) => !p.responsavel).length, 'Prazos sem responsável', 'Sem dono, ninguém é cobrado.'],
      [abertos.filter((p) => p.status === 'pendente').length, 'Aguardando conferência', 'Data fatal ainda não conferida por outra pessoa.'],
      [abertos.filter((p) => p.interna < hoje && p.fatal >= hoje).length, 'Margem interna vencida', 'A margem passou, mas a data fatal ainda não: dá tempo de agir.'],
      [PUBLICACOES.filter((p) => p.triagem === 'pendente').length, 'Publicações aguardando triagem', 'Publicação sem destino pode esconder um prazo.'],
    ];
    return cabecalho('Painel', 'O que vence, o que travou e o que falta conferir — atualizado em tempo real.') + `
    <dl class="contadores">
      <div class="contador contador-alerta"><dt>Prazos vencidos</dt><dd>${vencidos}</dd></div>
      <div class="contador"><dt>Vencem hoje</dt><dd>${vencemHoje}</dd></div>
      <div class="contador"><dt>Próximos 7 dias</dt><dd>${sete}</dd></div>
      <div class="contador"><dt>Pautas da semana</dt><dd>${PAUTAS.length}</dd></div>
    </dl>
    <section class="risco"><h2 class="risco-titulo">Risco operacional</h2>
      <p class="apoio risco-apoio">O que pode virar problema se ninguém olhar hoje.</p>
      <ul class="risco-lista">${risco.map(([n, t, s]) => `<li><button type="button" class="risco-item ${n ? '' : 'risco-zero'}" data-ir="prazos">
        <span class="risco-numero">${n}</span><span class="risco-texto"><strong>${t}</strong><small>${s}</small></span></button></li>`).join('')}
      </ul></section>
    <h2 class="subtitulo">Vencem hoje e amanhã</h2>
    <ul class="lista">${abertos.filter((p) => p.fatal <= dia(1)).sort((a, b) => a.fatal - b.fatal).map(linhaPrazo).join('')}</ul>`;
  },
  processos() {
    return cabecalho('Processos', 'Ficha completa de cada processo, com próximo prazo fatal à vista.') + `
    <ul class="lista">${PROCESSOS.map((pr) => {
      const prox = abertos.filter((p) => p.processo === pr.id).sort((a, b) => a.fatal - b.fatal)[0];
      return `<li class="item item-clicavel" data-ir="ficha" tabindex="0"><div class="item-corpo">
        <p class="item-titulo">${esc(pr.cliente)} <span class="badge badge-neutra">${esc(pr.fase)}</span></p>
        <p class="item-meta"><span class="mono">${esc(pr.cnj)}</span> · ${esc(pr.classe)} · ${esc(pr.vara)}</p>
        <p class="item-meta">Responsável: <strong>${esc(pr.responsavel || 'sem responsável')}</strong>${prox ? ` · Próximo prazo fatal: <strong>${fmt(prox.fatal)}</strong> (${rel(prox.fatal)}) — ${esc(prox.tipo)}` : ''}</p>
      </div></li>`; }).join('')}</ul>`;
  },
  ficha() {
    const pr = proc('p1');
    const prazos = abertos.filter((p) => p.processo === 'p1');
    return `<nav class="trilha"><button type="button" class="botao-texto" data-ir="processos">Processos</button> <span>/</span> <span>${esc(pr.cliente)}</span></nav>
    <div class="detalhe-cabecalho"><div class="detalhe-titulo"><h1>${esc(pr.cliente)}</h1>
      <p class="item-meta"><span class="mono">${esc(pr.cnj)}</span> · ${esc(pr.classe)} · ${esc(pr.fase)}</p></div></div>
    <nav class="abas" role="tablist">${['Resumo', 'Prazos', 'Pautas', 'Publicações', 'Documentos', 'Histórico'].map((a, i) =>
      `<button type="button" role="tab" class="aba ${i === 0 ? 'aba-ativa' : ''}">${a}</button>`).join('')}</nav>
    <dl class="contadores detalhe-contadores">
      <div class="contador"><dt>Prazos abertos</dt><dd>${prazos.length}</dd></div>
      <div class="contador"><dt>Pautas futuras</dt><dd>1</dd></div>
      <div class="contador"><dt>Documentos</dt><dd>1</dd></div>
      <div class="contador"><dt>Publicações pendentes</dt><dd>0</dd></div>
    </dl>
    <div class="destaques">
      <div class="destaque"><h3>Próximo prazo fatal</h3><p><strong>Contestação — ${fmt(dia(0))} (${rel(dia(0))})</strong></p>
        <p class="apoio">Margem interna ${fmt(dia(-1))} · Responsável Rafael Nunes · Conferido por Beatriz Lins</p></div>
      <div class="destaque"><h3>Próxima pauta</h3><p><strong>Audiência de instrução — ${fmtHora(dia(1, 9, 30))}</strong></p>
        <p class="apoio">${esc(pr.vara)} · checklist de preparo em andamento</p></div>
    </div>
    <h2 class="subtitulo">Dados do processo</h2>
    <dl class="definicoes">
      <div><dt>Número CNJ</dt><dd class="mono">${esc(pr.cnj)}</dd></div>
      <div><dt>Cliente</dt><dd>${esc(pr.cliente)}</dd></div>
      <div><dt>Parte contrária</dt><dd>${esc(pr.contraria)}</dd></div>
      <div><dt>Tribunal</dt><dd>${esc(pr.tribunal)}</dd></div>
      <div><dt>Vara</dt><dd>${esc(pr.vara)}</dd></div>
      <div><dt>Assunto</dt><dd>${esc(pr.assunto)}</dd></div>
      <div><dt>Valor da causa</dt><dd>${moeda(pr.valor)}</dd></div>
      <div><dt>Responsável</dt><dd>${esc(pr.responsavel)}</dd></div>
      <div><dt>Próximo ato</dt><dd>${esc(pr.proximo)}</dd></div>
    </dl>
    <h2 class="subtitulo">Prazos deste processo</h2>
    <ul class="lista">${prazos.map(linhaPrazo).join('')}</ul>`;
  },
  prazos() {
    return cabecalho('Prazos', 'Data fatal, margem interna, responsável e conferência em dupla em cada prazo.') + `
    <ul class="lista">${[...abertos].sort((a, b) => a.fatal - b.fatal).map(linhaPrazo).join('')}</ul>`;
  },
  pautas() {
    return cabecalho('Pautas', 'Audiências, perícias e reuniões com checklist de preparo.') + `
    <ul class="lista">${PAUTAS.map((p) => `<li class="item ${urgencia(p.quando)}"><div class="item-corpo">
      <p class="item-titulo">${esc(p.tipo)}</p>
      <p class="item-meta"><strong>${fmtHora(p.quando)}</strong> · ${esc(p.local)} · Responsável: <strong>${esc(p.responsavel)}</strong></p>
      <p class="item-meta"><span class="mono">${esc(proc(p.processo).cnj)}</span> · ${esc(proc(p.processo).cliente)}</p>
      <div class="checklist">${p.checklist.map(([t, feito]) => `<label class="checklist-item"><input type="checkbox" ${feito ? 'checked' : ''} disabled> <span class="${feito ? 'feito' : ''}">${esc(t)}</span></label>`).join('')}</div>
    </div></li>`).join('')}</ul>`;
  },
  publicacoes() {
    const rotulo = { pendente: 'Aguardando triagem', prazo: 'Virou prazo', pauta: 'Virou pauta', ciencia: 'Ciência registrada' };
    return cabecalho('Publicações', 'Triagem manual assistida: a publicação vira prazo ou pauta sem redigitar.') + `
    <ul class="lista">${PUBLICACOES.map((p) => `<li class="item"><div class="item-corpo">
      <p class="item-titulo">${esc(p.fonte)} <span class="badge badge-triagem-${p.triagem}">${rotulo[p.triagem]}</span></p>
      <p class="item-texto">${esc(p.texto)}</p>
      <p class="item-meta">${fmt(p.quando)} · <span class="mono">${esc(proc(p.processo).cnj)}</span> · ${esc(proc(p.processo).cliente)}</p>
    </div></li>`).join('')}</ul>`;
  },
  documentos() {
    return cabecalho('Documentos', 'Arquivo guardado dentro do sistema, vinculado ao processo, com alerta de validade.') + `
    <ul class="lista">${DOCUMENTOS.map((d) => `<li class="item ${d.validade ? urgencia(d.validade) : ''}"><div class="item-corpo">
      <p class="item-titulo">${esc(d.nome)}</p>
      <p class="item-meta"><span class="mono">${esc(proc(d.processo).cnj)}</span> · ${esc(proc(d.processo).cliente)} · ${esc(d.tamanho)}${d.validade ? ` · Validade: <strong>${fmt(d.validade)}</strong> (${rel(d.validade)})` : ' · Sem validade'}</p>
    </div></li>`).join('')}</ul>`;
  },
  financeiro() {
    const receber = FINANCEIRO.filter((f) => f.tipo === 'receber' && f.status === 'aberto');
    const pagar = FINANCEIRO.filter((f) => f.tipo === 'pagar' && f.status === 'aberto');
    const soma = (l) => l.reduce((s, f) => s + f.valor, 0);
    return cabecalho('Financeiro', 'Honorários a receber e contas a pagar, ligados ao processo.') + `
    <dl class="contadores">
      <div class="contador"><dt>A receber</dt><dd>${moeda(soma(receber))}</dd></div>
      <div class="contador"><dt>A pagar</dt><dd>${moeda(soma(pagar))}</dd></div>
      <div class="contador contador-alerta"><dt>Vencidos</dt><dd>${FINANCEIRO.filter((f) => f.status === 'aberto' && f.vencimento < hoje).length}</dd></div>
    </dl>
    <ul class="lista">${FINANCEIRO.map((f) => `<li class="item ${f.status === 'baixado' ? 'item-passado' : urgencia(f.vencimento)}"><div class="item-corpo">
      <p class="item-titulo">${esc(f.descricao)} <span class="badge ${f.status === 'baixado' ? 'badge-status-concluido' : 'badge-neutra'}">${f.status === 'baixado' ? 'Baixado' : f.tipo === 'receber' ? 'A receber' : 'A pagar'}</span></p>
      <p class="item-meta"><strong>${moeda(f.valor)}</strong> · Vencimento ${fmt(f.vencimento)} (${rel(f.vencimento)})${f.processo ? ` · ${esc(proc(f.processo).cliente)}` : ''}</p>
    </div></li>`).join('')}</ul>`;
  },
  equipe() {
    return cabecalho('Equipe', 'Papéis de acesso: dono, admin, gestor, operador e leitura. Convite por link.') + `
    <ul class="lista">${EQUIPE.map((m) => `<li class="item"><div class="item-corpo">
      <p class="item-titulo">${esc(m.nome)} <span class="badge badge-neutra">${esc(m.papel)}</span></p>
      <p class="item-meta">${esc(m.email)}</p></div></li>`).join('')}</ul>`;
  },
  alertas() {
    const hojeLista = abertos.filter((p) => p.fatal <= dia(0));
    return cabecalho('Alertas', 'Resumo do dia por e-mail no horário escolhido, com o que não pode esperar.') + `
    <form class="bloco-form" onsubmit="return false">
      <label class="checklist-item"><input type="checkbox" checked disabled> Receber o resumo diário por e-mail</label>
      <label>Horário do resumo</label>
      <input type="time" value="08:00" disabled>
      <button type="button" class="botao botao-secundario" disabled>Enviar resumo de teste</button>
      <p class="dica">Na demonstração o envio fica desligado. No sistema, o resumo chega às 8h com vencidos, hoje, próximos 7 dias e pautas.</p>
    </form>
    <h2 class="subtitulo">Prévia do resumo de hoje</h2>
    <h3 class="resumo-titulo">Vencidos e vencem hoje <span class="badge badge-destaque">${hojeLista.length}</span></h3>
    <ul class="lista">${hojeLista.sort((a, b) => a.fatal - b.fatal).map(linhaPrazo).join('')}</ul>
    <h3 class="resumo-titulo">Risco operacional</h3>
    <p class="apoio">Sem responsável: <strong>${abertos.filter((p) => !p.responsavel).length}</strong> ·
      Aguardando conferência: <strong>${abertos.filter((p) => p.status === 'pendente').length}</strong> ·
      Publicações aguardando triagem: <strong>${PUBLICACOES.filter((p) => p.triagem === 'pendente').length}</strong></p>`;
  },
};

const GRUPOS = [
  ['Operação', [['painel', 'Painel'], ['processos', 'Processos'], ['prazos', 'Prazos'], ['pautas', 'Pautas'], ['publicacoes', 'Publicações'], ['documentos', 'Documentos']]],
  ['Gestão', [['equipe', 'Equipe'], ['alertas', 'Alertas']]],
  ['Completo', [['financeiro', 'Financeiro']]],
];

let atual = 'painel';
function renderNav() {
  document.getElementById('demo-nav').innerHTML = GRUPOS.map(([grupo, itens]) => {
    const aberto = itens.some(([k]) => k === atual) || (atual === 'ficha' && grupo === 'Operação');
    return `<div class="nav-grupo-bloco ${aberto ? 'aberto' : ''}">
      <button type="button" class="nav-grupo-cabecalho" aria-expanded="${aberto}"><span>${grupo}</span></button>
      <div class="nav-grupo-painel"><div class="nav-grupo-itens">
      ${itens.map(([k, r]) => `<button type="button" class="nav-item ${k === atual || (atual === 'ficha' && k === 'processos') ? 'ativo' : ''}" data-ir="${k}"><span>${r}</span>${grupo === 'Completo' ? '<span class="nav-selo">Completo</span>' : ''}</button>`).join('')}
      </div></div></div>`;
  }).join('');
}
function ir(chave) {
  atual = TELAS[chave] ? chave : 'painel';
  renderNav();
  document.getElementById('demo-conteudo').innerHTML = TELAS[atual]();
  history.replaceState(null, '', `#${atual}`);
  window.scrollTo({ top: 0 });
}
document.addEventListener('click', (e) => {
  const alvo = e.target.closest('[data-ir]');
  if (alvo) ir(alvo.dataset.ir);
});
ir(location.hash.replace('#', '') || 'painel');
