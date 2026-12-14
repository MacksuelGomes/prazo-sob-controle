// Planos, trial e limite de usuários — Dux Jurídico.
// Módulo puro (sem Firebase/DOM): recebe o documento da empresa
// (empresas/{empresaId}) e devolve a situação do plano, para a tela de
// Configurações, o módulo Equipe e a criação de empresa usarem a mesma
// regra.
//
// Modelo de dados em empresas/{empresaId}:
//   plano         'essencial' | 'equipe' | 'completo'
//   status        'trial' | 'ativo' | 'trial_expirado' | 'inadimplente'
//                 | 'suspenso' | 'cancelado'
//   trialInicioEm início do trial (Timestamp do Firestore)
//   trialFimEm    fim do trial (Timestamp do Firestore)
//
// Cobrança ainda é manual: não há checkout nem gateway aqui. Contratar
// ou fazer upgrade é por e-mail (EMAIL_CONTRATACAO) e a ativação muda
// plano/status no documento da empresa, fora do app do cliente.
//
// Empresas antigas (criadas antes do trial) têm plano/status sem
// trialInicioEm/trialFimEm: são tratadas como assinatura ativa, sem
// inventar uma data de expiração retroativa.

export const TRIAL_DIAS = 14;

// Canal público de contratação manual (mesmo e-mail dos Termos de Uso).
export const EMAIL_CONTRATACAO = 'contato@ascensaoempreendedora.com.br';

// Preços conforme a página pública (index.html, seção Plano Fundador):
// mensalidade depois do período fundador; fundador é valor único pelos
// 3 primeiros meses e só existe para Essencial e Equipe.
export const PLANOS = {
  essencial: {
    chave: 'essencial',
    rotulo: 'Essencial',
    limiteUsuarios: 2,
    precoMensal: 79,
    precoFundador: 197,
  },
  equipe: {
    chave: 'equipe',
    rotulo: 'Equipe',
    limiteUsuarios: 5,
    precoMensal: 129,
    precoFundador: 297,
  },
  completo: {
    chave: 'completo',
    rotulo: 'Completo',
    limiteUsuarios: 10,
    precoMensal: 199,
    precoFundador: null,
  },
};

export const ORDEM_PLANOS = ['essencial', 'equipe', 'completo'];

const ROTULOS_STATUS = {
  trial: 'Trial gratuito',
  trial_expirado: 'Trial encerrado',
  ativo: 'Assinatura ativa',
  inadimplente: 'Pagamento pendente',
  suspenso: 'Suspenso',
  cancelado: 'Cancelado',
};

const DIA_MS = 24 * 60 * 60 * 1000;

// Plano desconhecido/ausente cai para o Essencial (menor limite).
export function normalizarPlano(valor) {
  return PLANOS[valor] ? valor : 'essencial';
}

// Aceita a chave do plano ('equipe') ou o documento da empresa.
export function infoPlano(planoOuEmpresa) {
  const chave =
    typeof planoOuEmpresa === 'string'
      ? planoOuEmpresa
      : planoOuEmpresa?.plano;
  return PLANOS[normalizarPlano(chave)];
}

export function rotuloPlano(planoOuEmpresa) {
  return infoPlano(planoOuEmpresa).rotulo;
}

export function limiteUsuarios(planoOuEmpresa) {
  return infoPlano(planoOuEmpresa).limiteUsuarios;
}

// Próximo plano na ordem de upgrade; null se já é o Completo.
export function proximoPlano(planoOuEmpresa) {
  const indice = ORDEM_PLANOS.indexOf(infoPlano(planoOuEmpresa).chave);
  const proxima = ORDEM_PLANOS[indice + 1];
  return proxima ? PLANOS[proxima] : null;
}

export function rotuloPrecoMensal(planoOuEmpresa) {
  return `R$ ${infoPlano(planoOuEmpresa).precoMensal}/mês`;
}

export function rotuloStatus(status) {
  return ROTULOS_STATUS[status] || status || '—';
}

// Converte Timestamp do Firestore ({ toDate() } ou { seconds }), Date,
// ISO string ou epoch em Date; null se não der para interpretar.
export function paraData(valor) {
  if (!valor) return null;
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime()) ? null : valor;
  }
  if (typeof valor.toDate === 'function') {
    const data = valor.toDate();
    return data instanceof Date && !Number.isNaN(data.getTime()) ? data : null;
  }
  if (typeof valor.seconds === 'number') {
    return new Date(valor.seconds * 1000);
  }
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? null : data;
}

// 'AAAA-MM-DD' no fuso local (para fmtData de ui.js sem deslocar o dia).
export function dataISOlocal(data) {
  if (!data) return '';
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${mes}-${dia}`;
}

// Fim do trial: trialFimEm; se faltar, trialInicioEm + 14 dias; se a
// empresa está em trial sem as duas datas, criadoEm + 14 dias.
export function dataFimTrial(empresa) {
  if (!empresa) return null;
  const fim = paraData(empresa.trialFimEm);
  if (fim) return fim;
  const inicio = paraData(empresa.trialInicioEm);
  if (inicio) return new Date(inicio.getTime() + TRIAL_DIAS * DIA_MS);
  if (empresa.status === 'trial') {
    const criadoEm = paraData(empresa.criadoEm);
    if (criadoEm) return new Date(criadoEm.getTime() + TRIAL_DIAS * DIA_MS);
  }
  return null;
}

// Dias restantes do trial (arredonda para cima: faltando 1 hora, resta
// 1 dia). Negativo/zero = já terminou. Null fora do trial ou sem data.
export function diasRestantesTrial(empresa, agora = new Date()) {
  if (!empresa || empresa.status !== 'trial') return null;
  const fim = dataFimTrial(empresa);
  if (!fim) return null;
  return Math.ceil((fim.getTime() - agora.getTime()) / DIA_MS);
}

// Situação completa para exibição. O status gravado não muda sozinho:
// trial vencido aparece como 'trial_expirado' só nesta leitura derivada,
// até a contratação manual atualizar o documento.
export function estadoAssinatura(empresa, agora = new Date()) {
  const plano = infoPlano(empresa);
  const fimTrial = dataFimTrial(empresa);
  const statusGravado = empresa?.status || 'ativo';
  const diasRestantes = diasRestantesTrial(empresa, agora);
  const trialExpirado =
    statusGravado === 'trial_expirado' ||
    (statusGravado === 'trial' && fimTrial !== null && agora >= fimTrial);
  const status = trialExpirado ? 'trial_expirado' : statusGravado;
  return {
    plano: plano.chave,
    rotuloPlano: plano.rotulo,
    limiteUsuarios: plano.limiteUsuarios,
    precoMensal: plano.precoMensal,
    precoFundador: plano.precoFundador,
    status,
    statusGravado,
    rotuloStatus: rotuloStatus(status),
    emTrial: status === 'trial',
    trialExpirado,
    diasRestantes: status === 'trial' ? diasRestantes : null,
    trialFimEm: fimTrial,
    trialFimISO: dataISOlocal(fimTrial),
    proximoPlano: proximoPlano(plano.chave),
  };
}

// Campos de plano/trial de uma empresa recém-criada: Essencial em trial
// de 14 dias, sem cartão. As datas vão como Date (o Firestore grava
// como Timestamp).
export function camposTrialNovaEmpresa(agora = new Date()) {
  return {
    plano: 'essencial',
    status: 'trial',
    trialInicioEm: new Date(agora.getTime()),
    trialFimEm: new Date(agora.getTime() + TRIAL_DIAS * DIA_MS),
  };
}

// Uso de vagas: membros ativos (ativo !== false, como no resto do app)
// + convites pendentes. Membro desativado e convite aceito/cancelado
// não ocupam vaga; aceitar um convite não muda o total.
export function contarUsoEquipe(membros = [], convites = []) {
  const ativos = membros.filter((m) => m.ativo !== false).length;
  const convitesPendentes = convites.filter(
    (c) => (c.status || 'pendente') === 'pendente'
  ).length;
  return { ativos, convitesPendentes, total: ativos + convitesPendentes };
}

export function verificarLimiteEquipe(empresa, membros = [], convites = []) {
  const plano = infoPlano(empresa);
  const uso = contarUsoEquipe(membros, convites);
  const restantes = Math.max(plano.limiteUsuarios - uso.total, 0);
  return {
    plano: plano.chave,
    rotuloPlano: plano.rotulo,
    limite: plano.limiteUsuarios,
    ...uso,
    restantes,
    atingiuLimite: uso.total >= plano.limiteUsuarios,
    podeConvidar: uso.total < plano.limiteUsuarios,
    proximoPlano: proximoPlano(plano.chave),
  };
}

// Mensagem de upgrade quando o limite barra um convite/reativação.
export function mensagemLimiteEquipe(empresa, membros = [], convites = []) {
  const uso = verificarLimiteEquipe(empresa, membros, convites);
  const base =
    `Limite do plano ${uso.rotuloPlano} atingido: ${uso.total} de ` +
    `${uso.limite} usuários (membros ativos + convites pendentes).`;
  if (!uso.proximoPlano) {
    return (
      `${base} Este já é o maior plano: desative um membro ou cancele ` +
      'um convite pendente para liberar uma vaga.'
    );
  }
  return (
    `${base} Para convidar mais pessoas, faça upgrade para o plano ` +
    `${uso.proximoPlano.rotulo} (até ${uso.proximoPlano.limiteUsuarios} ` +
    'usuários) — instruções em Configurações, na seção Plano.'
  );
}
