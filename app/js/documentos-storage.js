// Guarda de arquivos dos documentos — Supabase Storage via fetch,
// sem SDK. Caminho de cada arquivo no bucket privado "documentos":
//   {empresaId}/{docId}/{nome do arquivo}
// O registro no Firestore guarda esse caminho em arquivoCaminho;
// não há URL pública — baixar exige a anon key nas policies.
//
// Limitação do beta: as policies são do papel anon (o login do app
// é do Firebase, não do Supabase), então quem tiver a anon key e
// souber o caminho exato consegue ler o arquivo. Em produção,
// migrar para URLs assinadas geradas por backend (ou outro cofre
// com regra por empresa) — ver README.

import { supabaseConfig } from './supabase-config.js';

const { url, anonKey, bucket } = supabaseConfig;

function cabecalhos(extra = {}) {
  return {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
    ...extra,
  };
}

// Codifica segmento a segmento para preservar as barras do caminho.
function urlObjeto(caminho) {
  const codificado = caminho.split('/').map(encodeURIComponent).join('/');
  return `${url}/storage/v1/object/${bucket}/${codificado}`;
}

async function erroDeResposta(resposta, acao) {
  let detalhe = '';
  try {
    const corpo = await resposta.json();
    detalhe = corpo?.message || corpo?.error || '';
  } catch {
    // Resposta sem JSON: segue só com o status.
  }
  console.error(`Supabase Storage (${acao}):`, resposta.status, detalhe);
  if (resposta.status === 401 || resposta.status === 403) {
    return new Error(
      'O cofre de documentos recusou o acesso. Tente de novo; se continuar, ' +
      'avise o suporte — o documento não foi alterado.'
    );
  }
  if (resposta.status === 413) {
    return new Error('Arquivo grande demais para o cofre de documentos. Reduza o tamanho e tente de novo.');
  }
  if (resposta.status === 404) {
    return new Error('Arquivo não encontrado no cofre de documentos. Ele pode já ter sido removido.');
  }
  return new Error('Não foi possível concluir a operação no cofre de documentos. Tente de novo.');
}

function erroDeRede(erro, acao) {
  console.error(`Supabase Storage (${acao}):`, erro);
  return new Error(
    'Sem conexão com o cofre de documentos. Confira a internet e tente de novo; ' +
    'nada foi salvo fingindo sucesso.'
  );
}

// Sobe o arquivo e devolve o caminho guardado no bucket.
// x-upsert permite trocar o anexo do mesmo documento.
export async function uploadArquivo(empresaId, docId, file) {
  const caminho = `${empresaId}/${docId}/${file.name}`;
  let resposta;
  try {
    resposta = await fetch(urlObjeto(caminho), {
      method: 'POST',
      headers: cabecalhos({
        'Content-Type': file.type || 'application/octet-stream',
        'x-upsert': 'true',
      }),
      body: file,
    });
  } catch (erro) {
    throw erroDeRede(erro, 'upload');
  }
  if (!resposta.ok) throw await erroDeResposta(resposta, 'upload');
  return caminho;
}

// Baixa o arquivo (bucket privado: sem URL pública) e entrega ao
// navegador como download com o nome original.
export async function baixarArquivo(caminho, nome) {
  let resposta;
  try {
    resposta = await fetch(urlObjeto(caminho), { headers: cabecalhos() });
  } catch (erro) {
    throw erroDeRede(erro, 'download');
  }
  if (!resposta.ok) throw await erroDeResposta(resposta, 'download');
  const blob = await resposta.blob();
  const urlTemporaria = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = urlTemporaria;
  link.download = nome || caminho.split('/').pop() || 'documento';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Dá tempo de o navegador iniciar o download antes de revogar.
  setTimeout(() => URL.revokeObjectURL(urlTemporaria), 60_000);
}

// Remove o arquivo do bucket. Quem chama trata como best-effort.
export async function excluirArquivo(caminho) {
  let resposta;
  try {
    resposta = await fetch(`${url}/storage/v1/object/${bucket}`, {
      method: 'DELETE',
      headers: cabecalhos({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ prefixes: [caminho] }),
    });
  } catch (erro) {
    throw erroDeRede(erro, 'exclusão');
  }
  if (!resposta.ok) throw await erroDeResposta(resposta, 'exclusão');
}
