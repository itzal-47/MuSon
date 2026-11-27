# MuSon

## Descrição

MuSon é uma aplicação web de descoberta e streaming de música angolana e lusófona. O código inclui áreas para ouvintes, artistas e produtores, além de ferramentas de moderação e administração. O público-alvo inferido do produto são ouvintes e criadores musicais angolanos e lusófonos; essa segmentação é uma **suposição** baseada nos textos e funcionalidades da aplicação.

Entre as funcionalidades implementadas estão reprodução e fila de faixas, pesquisa, charts, rádio por província, perfis e publicação de música, playlists colaborativas, comentários, gostos, seguidores, notificações, estatísticas, verificação de artistas, suporte, moderação e subscrições Premium com confirmação manual de pagamento. A aplicação também tem cache offline de faixas e uma base de PWA. O estado de produção dessas funcionalidades não é confirmado apenas pelo código.

Este README está na raiz do projeto da aplicação.

## Tecnologias

- React 18, TypeScript e Vite 5.
- Tailwind CSS 3 e Lucide React.
- React Router para navegação numa SPA.
- Supabase JS para autenticação, Postgres, Storage e políticas RLS.
- Vitest e jsdom para testes unitários.
- Vercel para alojamento e routing da SPA; o middleware também serve metadados Open Graph a bots de redes sociais.

## Estrutura de pastas

```text
./
├── .bolt/                 # Configuração e prompt do template Bolt
├── public/                # Manifest, service worker e ícones
├── src/
│   ├── components/        # Navegação, leitor, modais e componentes partilhados
│   ├── context/           # Autenticação, leitor, configurações e estado de modais
│   ├── hooks/             # Hooks de interação social e notificações
│   ├── lib/               # Cliente Supabase e lógica de domínio
│   ├── screens/           # Ecrãs e rotas da aplicação
│   └── types/              # Tipos da base de dados
├── supabase/migrations/   # 18 migrations SQL versionadas
├── middleware.ts          # Pré-visualizações Open Graph para bots
├── vite.config.ts
└── vercel.json
```

## Como correr localmente

1. Instala uma versão compatível de Node.js e npm.
2. Configura as variáveis de ambiente indicadas abaixo no projeto Vite.
3. Na raiz do projeto, instala as dependências e inicia o servidor:

   ```bash
   npm install
   npm run dev
   ```

4. Abre o endereço local mostrado pelo Vite. Para compilar, usa `npm run build`; para pré-visualizar a compilação, `npm run preview`.

O frontend precisa de um projeto Supabase configurado com as migrations aplicadas. Sem credenciais válidas, as chamadas de autenticação e dados não funcionarão. O middleware da Vercel também lê as mesmas variáveis no ambiente do servidor.

## Variáveis de ambiente

Define apenas estas variáveis no ambiente local e na Vercel:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

`VITE_SUPABASE_ANON_KEY` é usada pelo cliente no browser e não deve ser confundida com uma chave `service_role`. O acesso aos dados deve continuar limitado pelas políticas RLS.

## Base de dados

As migrations em `supabase/migrations/` definem as tabelas, políticas RLS, funções, triggers e buckets usados pela aplicação. As áreas principais são:

- Contas e catálogo: `profiles`, `artist_profiles`, `producer_profiles`, `albums`, `tracks`.
- Reprodução e estatísticas: `track_plays`, `listening_streaks`, estado de reprodução e retenção.
- Comunidade: `follows`, `track_likes`, `track_comments`, `reports`, `notifications`, playlists, colaboradores e faixas de playlists.
- Administração e suporte: `admins`, pedidos de verificação, `admin_logs`, `featured_content`, `support_tickets`, configurações da plataforma e `error_logs`.
- Premium: planos, pedidos de pagamento, concessões e campos de estado Premium no perfil.

As migrations ativam RLS nas tabelas da aplicação e incluem políticas de leitura pública onde necessário, políticas por proprietário e verificações de administrador. Funções SQL com privilégios elevados cobrem operações administrativas, limites de publicação e denúncias, notificações e confirmação de pagamentos. Os buckets públicos de Storage são `avatars`, `capas`, `audio-tracks` e `track-covers`; as migrations permitem leitura pública e restringem escrita ao caminho do utilizador autenticado.

Para preparar uma instância, configura primeiro o projeto e a autenticação no Supabase, aplica as migrations pela ordem dos nomes dos ficheiros e cria manualmente o primeiro administrador na tabela `admins`. As migrations devem ser revistas e aplicadas com as ferramentas do Supabase; este README não executa alterações à base de dados.

## Deploy

O deploy previsto é na Vercel. Define esta pasta como raiz do projeto Vercel, configura as duas variáveis de ambiente acima para os ambientes necessários e usa os scripts `npm run build` e `npm run preview` para validação local. `vercel.json` reescreve rotas da SPA para `index.html`; o middleware trata os caminhos `/artista/:id` e `/playlist/:id` para bots de partilha.

### Objetivo de produto: mobile-first (roadmap)

O estado atual já usa viewport móvel, navegação inferior fixa, conteúdo estreito centrado e alguns diálogos em formato de folha inferior. Também inclui `manifest.json`, ícones, registo de service worker e cache offline para recursos e faixas. Isto constitui uma base parcial de PWA, mas não confirma por si só instalação ou funcionamento offline fiável em todos os dispositivos.

O mobile-first é um objetivo de evolução, não uma garantia de que todas as páginas e interações estejam ajustadas. O próximo trabalho deve rever alvos de toque, safe areas, formulários e teclado virtual, acessibilidade do zoom, comportamento dos modais em ecrãs pequenos e estratégia de cache. A recomendação inicial é melhorar a web responsiva existente e consolidar a PWA; considerar Capacitor depois, se surgirem requisitos nativos concretos como integração profunda com o sistema, distribuição em lojas ou comportamento de áudio em segundo plano que a web não satisfaça.
