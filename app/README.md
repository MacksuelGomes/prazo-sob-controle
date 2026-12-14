# Dux Jurídico — app (MVP)

> Prazo sob controle. Produto Ascensão Empreendedora. Identificadores técnicos (repositório, Firebase, Supabase) mantêm o nome interno `prazo-sob-controle`.

Front-end do sistema SaaS multiempresa, em HTML + JavaScript vanilla
(ES6 Modules) + Firebase (Auth e Firestore via CDN) e Supabase Storage
(guarda dos arquivos anexos, via fetch). Sem build, sem npm:
são arquivos estáticos.

Arquitetura e modelo de dados: `../09-arquitetura-saas-multiempresa.md`.

## Estrutura

```
app/
  index.html            telas: login/cadastro, criar empresa, painel
  css/app.css           identidade azul-marinho, dourado e branco
  js/firebase-config.js configuração do Firebase (colar a real aqui)
  js/supabase-config.js configuração do cofre de documentos (Supabase)
  js/documentos-storage.js upload/download/exclusão dos anexos
  js/auth.js            login, cadastro, Google, sair
  js/empresa.js         perfil do usuário e criação da empresa
  js/painel.js          contadores de prazos e pautas
  js/app.js             troca de telas conforme o estado de login
```

## 1. Conectar o Firebase

1. No [Console do Firebase](https://console.firebase.google.com), abra o
   projeto e vá em **Configurações do projeto → Seus aplicativos**.
2. Adicione um **app da Web** (ícone `</>`) e copie o objeto
   `firebaseConfig` que o console mostra.
3. Abra `js/firebase-config.js` e substitua os valores `PENDENTE...`
   pelos valores reais. Só esse arquivo muda.
4. No console, ative em **Authentication → Sign-in method**:
   **E-mail/senha** e **Google**.
5. Crie o **Cloud Firestore** e publique as regras de segurança
   (isolamento por empresa — ver seção 4 da arquitetura).
6. Em **Authentication → Settings → Authorized domains**, confirme que
   o domínio onde o app vai rodar está autorizado (localhost já vem).

Enquanto a configuração for o placeholder, o app abre com o aviso
"Configuração pendente" e os formulários desabilitados, sem quebrar.

## 2. Rodar localmente

Módulos ES6 não abrem direto do arquivo (`file://`); sirva a pasta:

```bash
cd app
python3 -m http.server 8000
```

Depois abra <http://localhost:8000>.

## 3. Fluxo do MVP

1. **Sem login:** tela de entrar / criar conta (e-mail e senha ou Google).
2. **Logado sem empresa:** tela de criar empresa (nome e segmento).
   Cria `empresas/{id}` e `usuarios/{uid}` com papel `dono`, numa
   escrita só.
3. **Logado com empresa:** painel com nome da empresa, papel do usuário
   e contadores de `empresas/{id}/prazos` e `empresas/{id}/pautas`
   (vencidos, vencem hoje, próximos 7 dias, pautas da semana).

## Limitações conhecidas do MVP

- Contadores leem as coleções inteiras de prazos/pautas da empresa;
  com volume alto, trocar por consultas `where()` em `dataFatal`/`dataHora`.
- Um usuário pertence a uma empresa (troca de empresa é fase 2).
- Envio de e-mail (alertas/convites) depende de backend; hoje o
  convite é por link copiável e o resumo do dia é só na tela.

## Módulos (área logada)

Painel (contadores em tempo real), Cadastros (rótulo por segmento; CNJ
validado no jurídico; formulário completo do processo — cliente, parte
contrária, tribunal, vara, classe, assunto, fase, distribuição, valor
da causa — lista com busca, filtro por fase e ordenação por próximo
prazo, e ficha do cadastro com abas internas estilo Projuris: Resumo,
Prazos, Pautas, Publicações, Documentos e Histórico filtrados pelo
cadastro), Prazos (margem interna, conferir registrado e calculadora de
dias úteis CPC/CLT — feriados nacionais fixos e móveis, sugestão com
conferência humana obrigatória, origem do cálculo gravada no prazo;
feriados locais/recesso em Configurações, campo `feriadosExtras` da
empresa), Pautas (checklist de preparo), Publicações (só jurídico; triagem vira
prazo/pauta/ciência), Documentos (validade), Calendário mensal, Equipe
(papéis e convites com link copiável e aceite pelo link),
Importação CSV (cadastros e prazos, com prévia e linhas puladas),
Histórico/auditoria, Alertas (preferências salvas + resumo do dia na
tela; envio por e-mail depende de backend) e Configurações.
Financeiro e Relatórios são módulos reais do plano Completo, liberados
no beta; Portal do cliente (resumo compartilhável) e triagem assistida
local também funcionam — ver atualização de 14/12/2026 no fim.

Papel `leitura` não vê botões de escrita (as regras do Firestore também
bloqueiam). Toda criação/edição/exclusão/conferência grava em
`empresas/{empresaId}/historico`.

## Convites, upload, Financeiro e Relatórios

- **Convite por link:** no módulo Equipe, cada convite pendente mostra um
  link copiável `#convite={empresaId}/{conviteId}&papel=...&email=...`.
  Quem abre o link entra/cria conta com o e-mail convidado e aceita na
  tela de aceite; o aceite cria `usuarios/{uid}` já ligado à empresa e
  marca o convite como aceito (best-effort). Nenhum e-mail é enviado
  pelo sistema.
- **Guarda de documentos:** o arquivo anexo opcional fica guardado no
  Supabase Storage (plano gratuito; o Firebase Storage exigia o plano
  Blaze, recusado em 11/12/2026 pelo pré-pagamento de R$ 570), bucket
  privado `documentos`, caminho `{empresaId}/{docId}/{arquivo}`. O
  registro guarda `arquivoCaminho`, `arquivoNome` e `arquivoTamanho`;
  não há URL pública — "Abrir arquivo" baixa via fetch com a anon key
  e entrega como download. `arquivoUrl` continua aceitando link
  externo (Drive etc.) como alternativa, sem arquivo guardado.
  Trocar o anexo, substituir por link ou excluir o documento tenta
  remover o arquivo antigo (best-effort). Configuração em
  `js/supabase-config.js` (a anon key é pública por design; nunca usar
  a service_role key no front).
  **Limitação do beta:** as policies do bucket são do papel `anon`
  (SELECT/INSERT/UPDATE/DELETE), porque o login do app é do Firebase,
  não do Supabase — quem tiver a anon key e souber o caminho exato
  consegue ler o arquivo. Em produção, migrar para URLs assinadas
  geradas por backend com checagem de empresa/papel, ou para um cofre
  com regra por empresa (ex.: Firebase Storage no Blaze, quando a
  receita pagar).
- **Financeiro** (Completo, liberado no beta): `empresas/{id}/financeiro`
  com a receber/a pagar, vencidos, recebido/pago no mês, baixa e filtros.
- **Relatórios** (Completo, liberado no beta): prazos por status e por
  responsável, cadastros por fase, próximos 30 dias, parados (sem
  próximo ato ou sem movimentação há 30+ dias, via `atualizadoEm`) e
  exportação CSV de prazos e cadastros.
- Portal do cliente e triagem assistida: ver atualização de 14/12/2026.

### Limitação atual das regras e texto sugerido para publicar

Com as regras hoje publicadas, quem foi convidado ainda não é membro,
então não lê `empresas/{id}/convites/{conviteId}`: por isso papel e
e-mail viajam no link, e um link adulterado poderia pedir papel maior
(nunca `dono`, que o app recusa). Para fechar isso no servidor,
publique as regras abaixo no console (Firestore → Regras). Elas
mantêm o isolamento por empresa, deixam o convidado ler o próprio
convite pelo e-mail da conta e validam o aceite contra o documento
do convite.

**Firestore:**

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function logado() { return request.auth != null; }
    function perfil() {
      return get(/databases/$(database)/documents/usuarios/$(request.auth.uid)).data;
    }
    function membro(empresaId) {
      return logado() && perfil().empresaId == empresaId && perfil().ativo != false;
    }
    function podeEscrever(empresaId) {
      return membro(empresaId) && perfil().papel != 'leitura';
    }
    function gestor(empresaId) {
      return membro(empresaId) && perfil().papel in ['dono', 'admin'];
    }
    // Aceite válido: existe convite pendente para o e-mail da conta,
    // na empresa e com o papel que o perfil está pedindo.
    function aceiteValido() {
      let convite = get(/databases/$(database)/documents/empresas/$(request.resource.data.empresaId)/convites/$(request.resource.data.conviteId)).data;
      return convite.status == 'pendente'
        && convite.email == request.auth.token.email
        && convite.papel == request.resource.data.papel;
    }
    function donoDaEmpresa() {
      return get(/databases/$(database)/documents/empresas/$(request.resource.data.empresaId)).data.donoUid == request.auth.uid;
    }

    match /usuarios/{uid} {
      allow read: if logado() && (request.auth.uid == uid
        || resource.data.empresaId == perfil().empresaId);
      allow create: if logado() && request.auth.uid == uid
        && ((request.resource.data.papel == 'dono' && donoDaEmpresa())
            || aceiteValido());
      allow update: if logado() && (
        gestor(resource.data.empresaId)
        || (request.auth.uid == uid
            && request.resource.data.empresaId == resource.data.empresaId
            && request.resource.data.papel == resource.data.papel)
        || (request.auth.uid == uid && aceiteValido()));
      allow delete: if gestor(resource.data.empresaId);
    }

    match /empresas/{empresaId} {
      allow read: if membro(empresaId);
      allow create: if logado() && request.resource.data.donoUid == request.auth.uid;
      allow update: if gestor(empresaId);
      allow delete: if membro(empresaId) && perfil().papel == 'dono';

      match /convites/{conviteId} {
        // O convidado lê o próprio convite pelo e-mail da conta.
        allow get: if membro(empresaId)
          || (logado() && resource.data.email == request.auth.token.email);
        allow list: if membro(empresaId);
        allow create, delete: if gestor(empresaId);
        allow update: if gestor(empresaId)
          || (logado() && resource.data.email == request.auth.token.email
              && request.resource.data.status == 'aceito'
              && request.resource.data.aceitoPor == request.auth.uid);
      }

      match /{documento=**} {
        allow read: if membro(empresaId);
        allow write: if podeEscrever(empresaId);
      }
    }
  }
}
```


## Atualização 14/12/2026 — auditoria priorizada (sem custo externo)

Implementado e publicado no front:
- Trial de 14 dias em empresa nova, planos/limites 2/5/10, limite de
  equipe contando membros ativos + convites pendentes, seção Plano em
  Configurações e somente leitura quando trial expira/inadimplente/cancelado.
  Contratação continua manual (sem gateway/checkout).
- Portal do cliente como resumo compartilhável por cadastro (copiar,
  imprimir/baixar HTML); acesso online do cliente ainda exige backend/regras.
- Triagem assistida local por regras (sem IA externa): classifica,
  extrai CNJ/data/prazo, sugere destino e grava sugestão vs. decisão.
- Importação de publicações em lote com extração de CNJ e vínculo automático.
- Prazos recorrentes, conflito de agenda em pautas, alertas escalonados
  na tela com copiar/mailto, onboarding no Painel e backup JSON completo
  com restauração em Relatórios (anexos do cofre não entram no JSON).
- Documentos: limite de 20 MB, bloqueio de executáveis e caminho com
  sufixo aleatório. `firestore.rules` e a Edge Function
  `supabase/functions/documentos-assinados/` estão versionados.

Bloqueios externos (não fingir pronto):
1. E-mail: conta Resend, DNS SPF/DKIM, secrets, deploy/agendamento e teste.
2. Cobrança: gateway, checkout, webhook, inadimplência/cancelamento automáticos
   e enforcement de plano/limites nas regras/backend.
3. Segurança: publicar `firestore.rules` no console/CLI e deploy da função
   de URL assinada + trocar policies anon do Supabase.
4. Captura automática de publicações, portal online do cliente, IA externa,
   push/WhatsApp e multi-empresa dependem de integração/backend/regras.
