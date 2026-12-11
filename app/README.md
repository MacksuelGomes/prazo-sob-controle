# Prazo sob Controle — app (MVP)

Front-end do sistema SaaS multiempresa, em HTML + JavaScript vanilla
(ES6 Modules) + Firebase (Auth e Firestore via CDN). Sem build, sem npm:
são arquivos estáticos.

Arquitetura e modelo de dados: `../09-arquitetura-saas-multiempresa.md`.

## Estrutura

```
app/
  index.html            telas: login/cadastro, criar empresa, painel
  css/app.css           identidade azul-marinho, dourado e branco
  js/firebase-config.js configuração do Firebase (colar a real aqui)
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
cadastro), Prazos (margem interna, conferir registrado),
Pautas (checklist de preparo), Publicações (só jurídico; triagem vira
prazo/pauta/ciência), Documentos (validade), Calendário mensal, Equipe
(papéis e convites com link copiável e aceite pelo link),
Importação CSV (cadastros e prazos, com prévia e linhas puladas),
Histórico/auditoria, Alertas (preferências salvas + resumo do dia na
tela; envio por e-mail depende de backend) e Configurações.
Financeiro e Relatórios são módulos reais do plano Completo, liberados
no beta; Portal do cliente e IA de triagem são telas do Completo,
ainda sem funcionalidade. Ver seção abaixo.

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
- **Upload em Documentos:** arquivo opcional sobe para o Firebase
  Storage em `empresas/{empresaId}/documentos/{docId}/{arquivo}` e o
  documento guarda `arquivoUrl`, `arquivoNome`, `arquivoTamanho` e
  `arquivoCaminho`. Excluir o documento tenta remover o arquivo.
  **Pré-requisito:** ativar o Storage no console (Storage → Começar)
  e publicar as regras abaixo; sem isso o app mostra o erro e não
  salva fingindo sucesso.
- **Financeiro** (Completo, liberado no beta): `empresas/{id}/financeiro`
  com a receber/a pagar, vencidos, recebido/pago no mês, baixa e filtros.
- **Relatórios** (Completo, liberado no beta): prazos por status e por
  responsável, cadastros por fase, próximos 30 dias, parados (sem
  próximo ato ou sem movimentação há 30+ dias, via `atualizadoEm`) e
  exportação CSV de prazos e cadastros.
- Portal do cliente e IA de triagem seguem como telas do Completo.

### Limitação atual das regras e texto sugerido para publicar

Com as regras hoje publicadas, quem foi convidado ainda não é membro,
então não lê `empresas/{id}/convites/{conviteId}`: por isso papel e
e-mail viajam no link, e um link adulterado poderia pedir papel maior
(nunca `dono`, que o app recusa). Para fechar isso no servidor,
publique as regras abaixo no console (Firestore → Regras e
Storage → Regras). Elas mantêm o isolamento por empresa, deixam o
convidado ler o próprio convite pelo e-mail da conta, validam o
aceite contra o documento do convite e liberam o Storage só para
membros da empresa.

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

**Storage** (ativar o Storage antes, em Storage → Começar):

```
rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    function perfil() {
      return firestore.get(/databases/(default)/documents/usuarios/$(request.auth.uid)).data;
    }
    match /empresas/{empresaId}/{caminho=**} {
      allow read: if request.auth != null
        && perfil().empresaId == empresaId && perfil().ativo != false;
      allow write: if request.auth != null
        && perfil().empresaId == empresaId && perfil().ativo != false
        && perfil().papel != 'leitura';
    }
  }
}
```
