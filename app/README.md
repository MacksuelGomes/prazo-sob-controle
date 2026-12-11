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
- Convites, cadastros, lançamento de prazos/pautas e alertas são as
  próximas etapas do cronograma da arquitetura.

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
(papéis e convites registrados — aceite automático é a próxima etapa),
Importação CSV (cadastros e prazos, com prévia e linhas puladas),
Histórico/auditoria, Alertas (preferências salvas + resumo do dia na
tela; envio por e-mail depende de backend) e Configurações.
Financeiro, Relatórios, Portal do cliente e IA de triagem são telas do
plano Completo, ainda sem funcionalidade.

Papel `leitura` não vê botões de escrita (as regras do Firestore também
bloqueiam). Toda criação/edição/exclusão/conferência grava em
`empresas/{empresaId}/historico`.
