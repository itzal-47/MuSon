# MuSon — checklist da Fase 1 de segurança

Este documento descreve verificações locais e manuais. As migrations abaixo foram apenas criadas em ficheiros; nenhuma base Supabase foi consultada ou alterada nesta tarefa. A execução das verificações contra a base real é necessária antes de produção; resultados do ambiente remoto: **não confirmado**.

## Preparação

Usa duas contas de teste:

- **Conta A:** perfil `artista` e, para os pontos administrativos, conceder `admin` no Supabase antes do teste. Se não quiseres que A seja admin, usa uma terceira conta C para os passos assinalados “admin”.
- **Conta B:** perfil `ouvinte` normal, sem privilégios administrativos.

Confirma que A tem uma faixa publicada e que existem pelo menos dois planos ativos. Não uses dados reais de clientes.

## Testes manuais

| # | Ação exata | Resultado esperado |
|---|---|---|
| 1 | Inicia sessão como B, abre `Perfil → Editar perfil` e guarda nome, foto, bio ou província. | O perfil continua como `ouvinte`; as alterações públicas são guardadas. A edição não permite alterar o tipo de perfil. |
| 2 | Ainda como B, abre o perfil público de A a partir de uma faixa ou pesquisa. | Nome, foto, bio, tipo, província e selo verificado aparecem. A data de criação, Premium e motivo/estado de suspensão não aparecem. |
| 3 | Como B, abre `/upload` e tenta enviar uma faixa pela interface. Depois, usando o teste SQL em “Verificações de sessão”, tenta inserir uma linha de faixa com `artist_id` de B. | A UI não oferece o fluxo a B; a API recusa INSERT porque B é ouvinte. Como controlo, o mesmo INSERT com A deve passar se os campos obrigatórios e o storage estiverem válidos. |
| 4 | Como A (artista), publica uma faixa pela página `Publicar`. | A faixa é criada. |
| 5 | Como B, tenta editar e eliminar a faixa de A através do teste SQL em “Verificações de sessão”. Como A, edita e elimina uma faixa própria. | B não altera nem elimina a faixa de A. A pode gerir a própria faixa. Repete com uma sessão admin: o admin pode editar/remover a faixa. |
| 6 | Como B, abre `Premium`, seleciona um plano e confirma. | O pedido fica pendente. A referência antiga deixou de ser recolhida. O valor mostrado vem do plano ativo e o valor persistido deve ser igual ao preço atual desse plano. |
| 7 | Como B, tenta criar outro pedido pendente para o mesmo plano; depois tenta outro plano. | O primeiro duplicado é recusado com mensagem “Já existe um pedido pendente para este plano.” Outro plano pode gerar um segundo pedido pendente. |
| 8 | Como B, através do teste SQL abaixo, tenta inserir pedido atribuindo o `user_id` de A, `valor_kz = 1` e `estado = 'pago'`. | O trigger substitui utilizador pelo UID da sessão, preço pelo preço atual do plano e estado por `pendente`; a inserção respeita a unicidade por utilizador/plano. |
| 9 | Como B, abre a lista de pedidos no painel normal ou consulta pedidos próprios. Como A/admin, abre o painel de pagamentos. | B só vê os seus pedidos. Um admin vê pedidos de todas as contas e pode confirmar/cancelar pelas ações já existentes. Uma conta comum não consegue alterar o estado diretamente. |
| 10 | Termina sessão, abre um perfil de artista e escolhe “Denunciar”; depois inicia sessão como B e envia uma denúncia de teste. | Sem login, a app solicita login. Com login, a denúncia é criada. A policy da base também deve recusar INSERT anónimo. |
| 11 | Como B, abre o acesso ao suporte e envia um pedido; repete sem sessão. | Com sessão, a operação de suporte continua conforme o comportamento atual. Sem sessão, deve ser recusada. Suporte não foi alterado nesta fase; as policies existentes permitem INSERT do próprio utilizador autenticado. Fluxo exato da UI: **não confirmado** sem executar a app. |
| 12 | Como B, tenta chamar diretamente via SQL Editor `SELECT public.notify_admins(...)` (usa os argumentos de teste adequados ao enum instalado); depois cria uma denúncia como B. | A chamada RPC direta falha por falta de EXECUTE. O trigger legítimo da denúncia continua a criar a notificação de administrador. |
| 13 | Como admin, aprova/rejeita um pedido de verificação, confirma/cancela um pagamento e concede/remove Premium a uma conta de teste. | As RPC administrativas existentes continuam a funcionar e registam as mesmas alterações de antes. Como B, as mesmas ações falham. |

### Verificações de sessão com SQL Editor

Estas verificações usam apenas `SELECT`, num bloco de transação, e mudam a identidade JWT simulada só para a sessão local do SQL Editor. Substitui UUIDs por valores de teste. Se a versão/configuração do SQL Editor não permitir `SET LOCAL ROLE authenticated`, usa a aplicação e as ferramentas REST autenticadas. Não executar como `service_role` para validar RLS.

Como B, confirma que colunas privadas não são selecionáveis diretamente, mas que o RPC devolve apenas o estado de B:

```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'UUID-DA-CONTA-B';
SELECT id, username, display_name, tipo_perfil FROM public.profiles WHERE id = 'UUID-DA-CONTA-A';
ROLLBACK;
```

Executa a leitura direta em transação separada; a falha de permissão aborta a transação, como esperado:

```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'UUID-DA-CONTA-B';
SELECT premium_until, suspenso, suspenso_motivo FROM public.profiles WHERE id = 'UUID-DA-CONTA-B'; -- esperado: permission denied
ROLLBACK;
```

E executa o RPC em nova transação:

```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'UUID-DA-CONTA-B';
SELECT public.get_my_profile_private_state(); -- retorna apenas os dados privados de B
ROLLBACK;
```

Como B, testar tentativa de gravar valor/estado cliente-forjados (usar um `plano_id` ativo e trocar para outro plano ao repetir):

```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'UUID-DA-CONTA-B';
INSERT INTO public.payment_orders (user_id, plano_id, valor_kz, estado)
VALUES ('UUID-DA-CONTA-A', 'UUID-DE-PLANO-ATIVO', 1, 'pago')
RETURNING user_id, plano_id, valor_kz, estado;
ROLLBACK;
```

Esperado: `user_id` é B, valor vem de `subscription_plans.preco_kz` e estado é `pendente`. Para evitar a unicidade, usa uma combinação B/plano sem pedido pendente; a tentativa duplicada deve devolver erro `23505`.

Para testar INSERT de faixa como B/A, execute cada bloco em separado e faça `ROLLBACK`:

```sql
BEGIN;
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'UUID-DA-CONTA-B';
INSERT INTO public.tracks (artist_id, titulo) VALUES ('UUID-DA-CONTA-B', 'Teste B');
ROLLBACK;
```

Esperado: falha por RLS, pois B é ouvinte. Repete com UUID de A e um título de teste; deve ser aceite se a faixa satisfizer outras constraints instaladas.

## Consultas SQL de leitura do estado aplicado

Executar no SQL Editor depois de aplicar todas as migrations, como role administrativa. Todas as instruções abaixo são `SELECT` e não alteram dados.

### RLS e policies

```sql
SELECT c.relname AS tabela, c.relrowsecurity AS rls_ativa
FROM pg_catalog.pg_class c
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('profiles', 'tracks', 'subscription_plans', 'payment_orders')
ORDER BY c.relname;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('profiles', 'tracks', 'subscription_plans', 'payment_orders')
ORDER BY tablename, policyname;
```

### Colunas e grants

```sql
SELECT grantee, table_name, column_name, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name = 'profiles'
ORDER BY grantee, column_name, privilege_type;

SELECT grantee, table_name, privilege_type
FROM information_schema.table_privileges
WHERE table_schema = 'public'
  AND table_name IN ('profiles', 'payment_orders')
ORDER BY table_name, grantee, privilege_type;

SELECT has_column_privilege('anon', 'public.profiles', 'premium_until', 'SELECT') AS anon_le_premium,
       has_column_privilege('authenticated', 'public.profiles', 'premium_until', 'SELECT') AS utilizador_le_premium,
       has_column_privilege('authenticated', 'public.profiles', 'username', 'SELECT') AS utilizador_le_username,
       has_table_privilege('authenticated', 'public.payment_orders', 'UPDATE') AS utilizador_atualiza_pedidos;
```

Esperado: três primeiras respostas `false`, `false`, `true`; `utilizador_atualiza_pedidos` `false`.

### Índice, trigger e funções privilegiadas

```sql
SELECT indexname, indexdef
FROM pg_catalog.pg_indexes
WHERE schemaname = 'public' AND tablename = 'payment_orders'
  AND indexname = 'uq_payment_orders_one_pending_user_plan';

SELECT t.tgname, p.proname AS funcao, t.tgenabled
FROM pg_catalog.pg_trigger t
JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
JOIN pg_catalog.pg_proc p ON p.oid = t.tgfoid
WHERE n.nspname = 'public' AND NOT t.tgisinternal
  AND c.relname IN ('payment_orders', 'tracks', 'profiles', 'reports', 'verification_requests');

SELECT p.oid::regprocedure AS funcao,
       p.prosecdef AS security_definer,
       p.proconfig AS configuracao,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_executa,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_executa
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.prosecdef
ORDER BY funcao::text;
```

Esperado: índice parcial único por `estado = 'pendente'`; trigger `trg_prepare_payment_order`; todas as funções `SECURITY DEFINER` com `search_path` fixo; funções internas de trigger sem EXECUTE para `anon`/`authenticated`; apenas `is_admin` e RPC necessárias expostas conforme a lista da migration 022. `notify_admins` não pode ser executada diretamente por clientes.

## Verificação prévia de dados e preços

Antes da migration 019, esta consulta tem de devolver zero linhas:

```sql
SELECT user_id, plano_id, count(*) AS pedidos_pendentes
FROM public.payment_orders
WHERE estado = 'pendente'
GROUP BY user_id, plano_id
HAVING count(*) > 1;
```

Se devolver linhas, decide quais pedidos de teste manter e altera os restantes para `cancelado` manualmente antes de aplicar a migration. Não apagues dados sem revisão.

Antes da migration 019, revê também os montantes pendentes antigos. Antes dela, `valor_kz` era enviado pela app; a origem fiável dos valores já guardados é **não confirmado**. Não atualizei pedidos históricos automaticamente, porque isso poderia alterar o montante acordado num pedido ainda em análise. Confirma cada pendente contra o plano e a evidência de pagamento antes de o aprovar:

```sql
SELECT po.id, po.user_id, po.plano_id, po.estado, po.valor_kz AS valor_guardado,
       sp.preco_kz AS preco_atual, po.criado_em
FROM public.payment_orders po
JOIN public.subscription_plans sp ON sp.id = po.plano_id
WHERE po.estado = 'pendente'
ORDER BY po.criado_em;
```

Pedidos já pagos mantêm o valor histórico armazenado; sem comprovativos, a sua exatidão é **não confirmado**.

Os valores que constam na migration 013 e serão usados como fallback se não houver planos são 1 mês: **1.500 Kz / 30 dias**; 3 meses: **4.000 Kz / 90 dias**; 1 ano: **14.000 Kz / 365 dias**. Foram lidos do código existente e precisam de confirmação de produto antes da aplicação.

## Ordem para aplicar e reverter

Aplicar em ordem cronológica; cada ficheiro de reversão corresponde ao mesmo nome-base. No Supabase Dashboard, abrir o SQL Editor, executar o conteúdo de cada migration pela ordem listada e confirmar o resultado antes da seguinte. Nesta tarefa não foi executado nenhum ficheiro.

1. Aplicar `supabase/migrations/20261129090000_019_payment_orders_server_side.sql` — reverter com `docs/rollback/20261129090000_019_payment_orders_server_side_rollback.sql`.
2. Aplicar `supabase/migrations/20261129091000_020_tracks_write_authorization.sql` — reverter com `docs/rollback/20261129091000_020_tracks_write_authorization_rollback.sql`.
3. Aplicar `supabase/migrations/20261129092000_021_profile_private_state.sql` — reverter com `docs/rollback/20261129092000_021_profile_private_state_rollback.sql`.
4. Aplicar `supabase/migrations/20261129093000_022_secure_definer_functions.sql` — reverter com `docs/rollback/20261129093000_022_secure_definer_functions_rollback.sql`.

Para reverter o conjunto, executar em ordem inversa: 022, 021, 020, 019. A reversão de 022 restaura EXECUTE público e `CREATE` no schema `public` como no estado histórico; é deliberadamente uma reversão de segurança e deve ser usada apenas se for necessário desfazer a fase. 019 remove a unicidade e as políticas/trigger novos, mas deixa `subscription_plans` intacta para não remover planos ou quebrar chaves estrangeiras.

## Notas de auditoria da app

- Denúncias: há fluxo de UI em `ReportModal` e RLS de `reports` limita INSERT a `authenticated` com `reporter_id = auth.uid()` (migration 007). A resposta exata da UI sem sessão precisa ser confirmada manualmente.
- Suporte: nesta fase não foi alterado. As policies existentes de `support_tickets` limitam INSERT/SELECT ao próprio utilizador autenticado e admin; confirmar o caminho da interface manualmente.
- As leituras de perfil público permanecem em `profiles` para preservar relações PostgREST. O grant público limita as colunas a `id`, username, nome, foto, tipo, província, bio e verificado. `criado_em` não foi incluído por não ser necessário ao perfil público; as métricas administrativas passaram a usar RPC admin.

### Escolha da separação de dados de perfil

Usei privilégios por coluna em `profiles` e um RPC que devolve estado privado só ao próprio utilizador. Uma vista pública seria uma fronteira clara, mas exigiria adaptar relações embutidas como `artist:profiles!tracks_artist_id_fkey(...)`, pois as FKs atuais apontam para a tabela. Mover dados para uma tabela privada separada também funcionaria, mas exigiria reescrever funções de Premium/suspensão e o trigger de suporte prioritário. A opção escolhida preserva as FKs e o código de leitura pública, substituindo apenas os `select('*')` por colunas explícitas e mudando as duas leituras privadas (utilizador e admin) para RPCs limitadas. O custo é manter a lista de colunas públicas explícita nesta migration e atualizá-la quando o perfil evoluir.

Colunas públicas: `id` (identificador de relações), `username` (identidade pesquisável), `display_name`, `avatar_url`, `bio`, `tipo_perfil`, `provincia` e `verificado` — campos que o produto já apresenta em perfis, pesquisa, autoria de faixas e descoberta local. `criado_em` não foi escolhido como público por não ser necessário à experiência do perfil. `premium_until`, `suspenso`, `suspenso_motivo` e `suspenso_em` são privados; `auth.users.email` não faz parte da projeção pública.
