# MuSon — plano rigoroso de segurança da base de dados

**Estado:** auditoria estática; plano e SQL de referência apenas. Nada foi aplicado.  
**Branch observado:** `seguranca-fase-1`.  
**Escopo:** migrations locais `001`–`018` e chamadas encontradas em `src/`. Não foi feita ligação a Supabase/base de dados, nem consultado qualquer estado remoto.  
**Regra de leitura:** “não confirmado” significa que as migrations/código disponíveis não bastam para provar o comportamento em produção.

## Sumário executivo

- **Crítico:** nenhum impacto crítico está confirmado apenas por esta revisão estática. **Alto (condicional):** rotinas privilegiadas são `SECURITY DEFINER` sem `SET search_path`; `notify_admins(...)` aceita tipo, referência e texto e cria notificações para administradores sem validar o chamador. A invocabilidade efectiva por cliente é **não confirmado** porque os grants/default privileges do projecto não estão no repositório. Verificar primeiro no projecto de teste e revogar EXECUTE pública.
- **Alto:** RLS de `tracks` só exige que `artist_id = auth.uid()`, não que o perfil seja artista/produtor. `profiles.tipo_perfil` é editável pelo próprio, pelo que um ouvinte pode mudar a própria categoria e publicar. `payment_orders` aceita `valor_kz` e `estado` enviados pelo cliente. `profiles` e `platform_settings` têm leitura pública integral.
- **Alto:** `track_plays` aceita INSERT irrestrito de anon/authenticated, incluindo `track_id`, `user_id` e datas arbitrários; números de streams e estatísticas podem ser inflacionados. Também há INSERT directo de notificações próprias e de logs de erro sem limites.
- **Médio/alto:** denúncias não validam que `item_id` exista ou corresponda a `tipo`; comentários não têm limite de tamanho no banco; a leitura pública de colaboradores revela relações de playlists privadas e `playlist_tracks` permite autoria declarada pelo cliente; tamanho e MIME dos quatro buckets não são configurados nas migrations.
- **Não confirmado:** grants às tabelas, default privileges do projeto, RLS efectiva nas tabelas geridas de Storage, configuração de limites do bucket feita fora das migrations, regras Vercel/edge/WAF, migrations eventualmente não presentes, e políticas activas em produção.

## 1. Inventário do estado final inferido pelas migrations

RLS está explicitamente activado nas 26 tabelas abaixo. As permissões listadas são o resultado das policies finais após considerar substituições (em particular migration `012` para `tracks`, `007` para `reports` e `008` para `track_plays`). A policy limita linhas; privilégios SQL de tabela/coluna também são necessários. Os grants efectivos **não são confirmados** por este repositório. “Sem policy” significa sem acesso por RLS para aquele comando, se RLS estiver efectiva e não houver bypass por role privilegiada.

| Tabela (RLS) | SELECT — anon / authenticated | INSERT — anon / authenticated | UPDATE — anon / authenticated | DELETE — anon / authenticated |
|---|---|---|---|---|
| `profiles` (sim) | todos / todos | nenhum / apenas `id=auth.uid()` | nenhum / própria linha; trigger repõe colunas privilegiadas | nenhum / própria linha |
| `artist_profiles` (sim) | todos / todos | nenhum / `profile_id=uid` | nenhum / própria linha | nenhum / própria linha |
| `producer_profiles` (sim) | todos / todos | nenhum / `profile_id=uid` | nenhum / própria linha | nenhum / própria linha |
| `albums` (sim) | todos / todos | nenhum / `artist_id=uid` | nenhum / dono (`artist_id`) | nenhum / dono |
| `tracks` (sim) | publicadas e já agendadas, ou próprias / igual | nenhum / `artist_id=uid` (sem validar tipo de perfil) | nenhum / dono da faixa | nenhum / dono da faixa |
| `track_plays` (sim) | nenhum / artista dono da faixa ou admin | qualquer linha / qualquer linha | nenhum / nenhum | nenhum / nenhum |
| `follows` (sim) | todos / todos | nenhum / `follower_id=uid` | nenhum / nenhum | nenhum / próprio `follower_id` |
| `track_likes` (sim) | todos / todos | nenhum / `user_id=uid` | nenhum / nenhum | nenhum / próprio `user_id` |
| `track_comments` (sim) | todos / todos | nenhum / `user_id=uid` | nenhum / nenhum | nenhum / autor (`user_id`) |
| `reports` (sim) | nenhum / autor ou admin (migration `007`) | nenhum / `reporter_id=uid` | nenhum / admin | nenhum / nenhum |
| `notifications` (sim) | nenhum / destinatário (`user_id=uid`) | nenhum / pode criar qualquer notificação própria | nenhum / pode alterar todas as colunas das suas notificações | nenhum / nenhum |
| `playlists` (sim) | públicas, próprias ou colaborador / igual | nenhum / `owner_id=uid` | nenhum / dono | nenhum / dono |
| `playlist_collaborators` (sim) | todos / todos | nenhum / dono pode convidar qualquer `user_id` na própria playlist | nenhum / nenhum | nenhum / dono da playlist ou próprio colaborador |
| `playlist_tracks` (sim) | visibilidade da playlist / igual | nenhum / dono ou colaborador de playlist colaborativa | nenhum / dono ou colaborador (com verificação de linha antiga e nova derivada da policy) | nenhum / dono ou colaborador |
| `playback_state` (sim) | nenhum / próprio `user_id` | nenhum / próprio `user_id` | nenhum / próprio `user_id` | nenhum / próprio `user_id` |
| `listening_streaks` (sim) | nenhum / próprio | nenhum / próprio | nenhum / próprio | nenhum / nenhum |
| `admins` (sim) | nenhum / apenas o próprio estado admin | nenhum / nenhum | nenhum / nenhum | nenhum / nenhum |
| `verification_requests` (sim) | nenhum / próprio ou admin | nenhum / próprio `profile_id` | nenhum / nenhum (aprovação/rejeição via RPC) | nenhum / nenhum |
| `premium_grants` (sim) | nenhum / próprio beneficiário ou admin | nenhum / nenhum | nenhum / nenhum | nenhum / nenhum |
| `admin_logs` (sim) | nenhum / admin | nenhum / admin com `admin_id=uid` | nenhum / nenhum | nenhum / nenhum |
| `platform_settings` (sim) | linha inteira / linha inteira | nenhum / nenhum | nenhum / admin | nenhum / nenhum |
| `featured_content` (sim) | activos ou admin / activos ou admin | nenhum / admin | nenhum / admin | nenhum / admin |
| `support_tickets` (sim) | nenhum / dono ou admin | nenhum / próprio `user_id` | nenhum / admin | nenhum / nenhum |
| `subscription_plans` (sim) | activos ou admin / activos ou admin | nenhum / admin | nenhum / admin | nenhum / admin |
| `payment_orders` (sim) | nenhum / próprio ou admin | nenhum / próprio `user_id`, restantes campos livres | nenhum / nenhum (confirma/cancela via RPC) | nenhum / nenhum |
| `error_logs` (sim) | nenhum / admin | qualquer linha / qualquer linha | nenhum / admin | nenhum / nenhum |

**Observações de leitura:** `profiles` inclui colunas públicas e privadas na mesma tabela; `platform_settings` é igualmente pública integralmente. Mesmo colunas não selecionadas pela UI podem ser consultadas directamente pela API se o grant de coluna/tabela o permitir. `notifications` autoriza update a toda a linha do dono, não apenas `lida`. `reports` permite ao autor ler a sua denúncia e ao admin ler todas; não há policy de eliminação. `track_plays` não tem caminho RLS para UPDATE apesar de `PlayerContext` tentar actualizar `duracao_ouvida_segundos`.

### Buckets Storage

As migrations declaram quatro buckets com `public=true`: `avatars`, `capas`, `audio-tracks`, `track-covers`. As policies em `storage.objects` concedem leitura a `anon, authenticated` por bucket e INSERT/UPDATE/DELETE autenticados quando a primeira pasta do object name é `auth.uid()`. Não existe policy de escrita para `anon`. O desenho de caminho `user_id/...` é assumido pela migration e por `storageService.ts`.

`storage.objects` é uma tabela gerida pelo Supabase; as migrations não activam RLS nela. A presença/estado de RLS e as políticas adicionais do ambiente são **não confirmados**. Buckets públicos normalmente permitem servir o objecto por URL pública sem autorização individual; portanto, estas policies não tornam o áudio privado. `file_size_limit` e `allowed_mime_types` não são definidos nos inserts de buckets e são **não confirmados** fora das migrations.

### Funções / RPC e rotinas `SECURITY DEFINER`

Todas as funções seguintes são criadas sem `SET search_path`. A leitura das migrations não encontra `REVOKE EXECUTE FROM PUBLIC`; funções PostgreSQL novas podem herdar EXECUTE para `PUBLIC`. A autorização efectiva na API depende de grants/default privileges e configuração de schemas do projecto, por isso acesso real por `anon`/`authenticated` é **não confirmado** salvo os grants explícitos. Corrigir com `REVOKE` explícito, grants mínimos, `SET search_path = ''` e referências qualificadas (`public.*`, `auth.uid()`). Funções chamadas apenas por trigger também devem perder EXECUTE directa de `PUBLIC`/roles de cliente.

| Função | Definer? / search_path | EXECUTE visível nas migrations / validação |
|---|---|---|
| `is_admin(uuid)` | sim / não fixado | grant explícito `anon, authenticated`; revela booleano para UUID fornecido, sem limitar ao chamador |
| `protect_admin_only_profile_columns()` | sim / não fixado | sem grant explícito; trigger em `profiles`; EXECUTE RPC efectiva não confirmada |
| `grant_premium(uuid,integer,text)`, `revoke_premium(uuid)`, `suspend_user(uuid,text)`, `unsuspend_user(uuid)` | sim / não fixado | grant `authenticated`; validam admin internamente |
| `admin_delete_track(uuid)`, `admin_delete_comment(uuid)`, `admin_delete_playlist(uuid)`, `admin_search_users(text)` | sim / não fixado | grant `authenticated`; validam admin; `admin_search_users` devolve email ao admin |
| `check_pending_verification_request()` | sim / não fixado | rotina trigger; sem grant explícito; valida duplicado sem constraint única concorrente |
| `approve_verification_request(uuid)`, `reject_verification_request(uuid,text)` | sim / não fixado | grant `authenticated`; validam admin internamente |
| `check_not_suspended()` | sim / não fixado | rotina trigger em inserções; sem grant explícito |
| `check_track_upload_rate_limit()`, `check_report_rate_limit()` | sim / não fixado | trigger; funções recriadas em `010`; sem grant explícito |
| `check_registrations_enabled()`, `check_uploads_enabled()`, `check_comments_enabled()` | sim / não fixado | trigger; sem grant explícito |
| `confirm_payment_order(uuid)`, `cancel_payment_order(uuid)` | sim / não fixado | grant `authenticated`; verificam admin, mas confirmação não bloqueia preço editado/plano desactivado nem concorrência explicitamente |
| `notify_new_follower()`, `notify_new_like()`, `notify_new_comment()`, `notify_new_track()` | sim / não fixado | trigger; sem grant explícito |
| `notify_admins(enum,uuid,text)` | sim / não fixado | trigger-helper; sem grant explícito e sem validação do chamador; risco se RPC acessível |
| `notify_admins_new_report()`, `notify_admins_new_verification()`, `notify_admins_new_payment()`, `notify_admins_new_ticket()` | sim / não fixado | trigger; sem grant explícito |
| `set_ticket_priority()` | sim / não fixado | trigger; sem grant explícito |

A função helper criada em `006` e substituída em `010` mantém o mesmo nome. Não foi detectada outra função SQL/RPC definida nas migrations. Funções nativas/geridas pelo Supabase não fazem parte deste inventário.

## 2. Achados, exploração e proposta

Os SQL são rascunhos. Nomes, constraints e transições têm de ser ajustados após decisão de produto e validação numa base descartável de teste. Não aplicar directamente em produção.

### S1 — `SECURITY DEFINER` sem `search_path` e RPC de trigger potencialmente exposta (alto, condicionado aos grants)

**Evidência:** migrations `007`, `008`, `009`, `010`, `013`, `015`, `017` criam funções privilegiadas sem `SET search_path` (por exemplo, [007_admin_verification_moderation.sql](/home/itzal/Documentos/Documents/Meus/Projetos/MuSon/projetos/1/project/supabase/migrations/20260826230208_007_admin_verification_moderation.sql:60), [008_admin_fase_a.sql](/home/itzal/Documentos/Documents/Meus/Projetos/MuSon/projetos/1/project/supabase/migrations/20260827091219_008_admin_fase_a.sql:133) e [015_notificacoes_triggers.sql](/home/itzal/Documentos/Documents/Meus/Projetos/MuSon/projetos/1/project/supabase/migrations/20260831085718_015_notificacoes_triggers.sql:98)). `notify_admins(tipo,referencia,texto)` não valida quem chama. As migrations não revogam EXECUTE de `PUBLIC`. Se um cliente conseguir invocar `notify_admins` via RPC, pode enviar notificações forjadas a todos os admins. Efectividade concreta por role: **não confirmado**. `is_admin(uuid)` concede EXECUTE explicitamente a anon e authenticated e revela se qualquer UUID é admin (migration `007`, função e grant nas linhas 60–65); limitar a consulta ao próprio UID reduz divulgação de estrutura administrativa.

**Correcção proposta (padrão):** fixar search path vazio e qualificar objectos em todas as definers. Revogar EXECUTE de `PUBLIC`, `anon`, `authenticated` nas rotinas internas de trigger. Conceder às roles cliente apenas RPC necessárias; as RPC administrativas continuam disponíveis a `authenticated`, mas validam admin em cada chamada.

```sql
ALTER FUNCTION public.notify_admins(notification_tipo_enum, uuid, text)
  SET search_path = '';
REVOKE ALL ON FUNCTION public.notify_admins(notification_tipo_enum, uuid, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_new_follower() FROM PUBLIC, anon, authenticated;
-- Repetir para TODAS as funções de trigger e SECURITY DEFINER.
-- Em cada função pública necessária:
REVOKE ALL ON FUNCTION public.grant_premium(uuid, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_premium(uuid, integer, text) TO authenticated;
```

Preferir alterar o corpo `notify_admins` para `REVOKE` completo mesmo que só seja invocado por triggers; triggers não exigem EXECUTE da role cliente. Fazer inventário via `pg_proc`/`has_function_privilege` no projecto de teste antes de definir grants finais. Nunca confiar apenas em esconder RPC na UI.

**App/código:** `src/lib/admin.ts` (`approveVerificationRequest`, `rejectVerificationRequest`, `adminDelete*`), `src/lib/adminUsers.ts` (RPC de gestão), `src/lib/subscriptions.ts` (`confirmPaymentOrder`, `cancelPaymentOrder`). Confirmar que continuam chamados por sessões admin. Notificações de trigger não devem precisar de chamada directa pela app.

**Teste:** em projecto de teste separado, consultar privilégios efectivos; invocar cada RPC como anon, utilizador autenticado comum e admin. Rotinas internas devem falhar em RPC, mas triggers legítimos devem continuar a produzir notificações/logs. Testar alteração do search path para confirmar que resolução de objectos está qualificada.

**Reversão:** restaurar grants antigos a partir do inventário de teste (não ampliar às cegas a `PUBLIC`); reverter versões de função e grants em migration correctiva. `search_path=''` é compatível após qualificação e deve idealmente permanecer.

### S2 — criação de faixa sem validação de tipo/perfil (alto)

**Risco/exploração:** `insert_own_track` verifica só `auth.uid() = artist_id` ([001_muson_schema.sql](/home/itzal/Documentos/Documents/Meus/Projetos/MuSon/projetos/1/project/supabase/migrations/20260823232446_001_muson_schema.sql:208)). Qualquer utilizador autenticado pode inserir tracks. Como `profiles.tipo_perfil` pode ser actualizado pelo próprio (policy `update_own_profile`, linha 84), um ouvinte pode ainda promover-se a artista. A UI não é barreira de autorização. As tabelas `albums` permitem igualmente que qualquer perfil crie álbuns.

**SQL proposto:** validar existência e tipo na policy `WITH CHECK`, e impedir auto-alteração do tipo. Aplicar critério consistente a `tracks` e `albums`; decidir explicitamente se artista e produtor podem carregar faixas ou se apenas artista.

```sql
DROP POLICY IF EXISTS "insert_own_track" ON public.tracks;
CREATE POLICY "insert_own_track" ON public.tracks FOR INSERT TO authenticated
WITH CHECK (
  artist_id = (SELECT auth.uid()) AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid())
      AND p.tipo_perfil IN ('artista'::public.tipo_perfil_enum,
                            'produtor'::public.tipo_perfil_enum)
      AND COALESCE(p.suspenso, false) = false
  )
);
-- Aplicar regra equivalente à policy de INSERT de albums.
```

A policy de `UPDATE` da faixa também deve validar proprietário e preservar `artist_id`; caso a elegibilidade seja revogada, decidir se ainda se permite editar/apagar. Proteger `tipo_perfil` por grants de coluna ou trigger/RPC de mudança de tipo com validação, sem bloquear onboarding legítimo.

**App:** `src/screens/OnboardingScreen.tsx` (escolha e upsert do tipo), `src/screens/EditProfileScreen.tsx` (perfil), `src/screens/UploadScreen.tsx` (`handleSubmit`), `src/lib/tracks.ts` e ecrãs de criação de álbum se existirem. Alinhar UX com a resposta de autorização do banco.

**Teste:** ouvinte não insere track/album; artista/produtor elegível insere conforme regra escolhida; modificar `artist_id` de linha de outro perfil falha; chamadas REST directas repetem os mesmos testes.

**Reversão:** repor a policy anterior. Se onboarding depender da alteração directa de `tipo_perfil`, manter essa via temporariamente e reverter só a regra da publicação.

### S3 — `track_plays` anónimo permite inflação e payload forjado (alto)

**Risco/exploração:** INSERT `WITH CHECK (true)` (migration `002`, linhas 39–41) aceita `track_id`, `user_id`, timestamp e `duracao_ouvida_segundos` arbitrários. Um script pode criar milhares de plays para qualquer faixa, associá-las a IDs de outros utilizadores e adulterar métricas/histórico. Sem autenticação, IP e origem não são fiáveis dentro de uma policy SQL.

**Opção preferível para uso sem conta:** endpoint/Edge Function público que valida a faixa publicada, emite uma chave opaca por visita (cookie/token assinado), aplica rate-limit por IP/visitante/faixa, valida duração/tempo mínimo, e faz deduplicação atómica por faixa + chave + janela. Guardar hash da chave, não IP em bruto por omissão; definir retenção curta e política de privacidade. CAPTCHA só como escalonamento quando houver abuso. Custo: mais infraestrutura e monitorização, tratamento de privacidade e possível falso positivo; controlo mais forte, mas IP/cookie podem ser contornados por botnets/dispositivos novos.

**Alternativa barata, fraca:** RPC SQL com token de deduplicação fornecido pelo browser e constraint única por faixa/janela/token. Custo operacional baixo e reduz repetições acidentais/retries, porém chave escolhida pelo atacante é facilmente renovada/forjada; não é protecção contra abuso deliberado. Um token anónimo assinado por servidor melhora a resistência, mas requer backend/Edge Function para emitir/validar.

```sql
-- Rascunho de esquema: hash/chave obtida de fluxo controlado, não aceitar
-- user_id, timestamp ou duração fornecidos livremente pelo cliente.
ALTER TABLE public.track_plays
  ADD COLUMN IF NOT EXISTS dedupe_key_hash bytea;
CREATE UNIQUE INDEX IF NOT EXISTS uq_track_play_dedupe
  ON public.track_plays(track_id, dedupe_key_hash)
  WHERE dedupe_key_hash IS NOT NULL;
REVOKE INSERT ON public.track_plays FROM anon, authenticated;
-- Função estreita ou Edge Function valida track publicada e dedupe; só ela
-- escreve. Se for SECURITY DEFINER: search_path vazio, nomes qualificados,
-- parâmetros validados, EXECUTE mínimo, sem aceitar user_id do cliente.
```

`duracao_ouvida_segundos` não deve ser livremente actualizado pelo utilizador. Calcular/actualizar em fluxo server-side com limite entre 0 e duração da faixa; avaliar guardar agregado em vez de eventos individuais. Estatísticas devem excluir eventos suspeitos e deduplicar.

**App:** `src/context/PlayerContext.tsx` cria play e tenta actualizar duração; `src/lib/history.ts`, `src/lib/tracks.ts`, `src/lib/weeklyChart.ts`, `src/lib/radio.ts`, `src/screens/StatsScreen.tsx` e `src/lib/adminDashboard.ts` lêem plays. Adaptar criação ao endpoint/RPC e rever tratamento do ID retornado. Evitar obrigar login.

**Teste:** anon pode registar play legítimo em faixa publicada, não em faixa futura/privada nem com user ID escolhido; repetir chave na janela não aumenta contagem; chave nova legítima conta; payload de timestamp/duração é ignorado/rejeitado; pico automatizado activa limites; play continua sem conta.

**Reversão:** manter temporariamente a tabela antiga como fonte de leitura; reabrir INSERT antigo apenas com decisão consciente e limite temporário. A mudança de ingestão é reversível por flag/endpoint e preserva histórico.

### S4 — pedidos `payment_orders` com preço/estado do cliente (alto)

**Risco/exploração:** policy só verifica `user_id=uid`. Cliente pode enviar `valor_kz=0`, valor inferior, `estado='pago'`, `pago_em` e `confirmado_por`. Embora a RPC de confirmação procure estado `pendente`, estados forjados podem criar pedidos não processáveis; preço fica enganador e sem consistência. `subscription_plans` não valida preço positivo/duração positiva.

**SQL proposto:** retirar INSERT directo; RPC autenticada deriva `user_id`, `valor_kz`, estado e timestamp da sessão/linha do plano. Fixar `pendente`, exigir plano activo e valor/duração positivos, restringir estado a transições via RPC admin. Idealmente snapshot do nome/preço/duração no pedido para preservar auditoria quando preço muda.

```sql
ALTER TABLE public.payment_orders
  ADD CONSTRAINT payment_orders_valor_positive CHECK (valor_kz > 0);
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT plans_price_positive CHECK (preco_kz > 0),
  ADD CONSTRAINT plans_duration_positive CHECK (duracao_dias > 0);
DROP POLICY IF EXISTS "insert_own_order" ON public.payment_orders;
-- RPC create_payment_order(p_plano_id, p_referencia) obtém uid via auth.uid(),
-- SELECT ... FOR SHARE o plano activo e insere preço do plano e estado pendente.
-- Não receber user_id, valor_kz, estado, pago_em ou confirmado_por do browser.
REVOKE INSERT, UPDATE, DELETE ON public.payment_orders FROM anon, authenticated;
```

A confirmação deve bloquear a linha do pedido (`FOR UPDATE`), verificar `estado='pendente'`, obter snapshot do plano, ser idempotente, limitar e validar alterações de premium, e escrever grant/log na mesma transacção.

**App:** `src/lib/subscriptions.ts` (`createPaymentOrder`, `confirmPaymentOrder`, `cancelPaymentOrder`, gestão de planos), `src/screens/PremiumScreen.tsx`, `src/screens/admin/AdminPaymentsScreen.tsx`, `src/screens/admin/AdminSettingsScreen.tsx`. `createPaymentOrder` deixa de enviar preço/uid.

**Teste:** adulterar valor/estado pelo REST falha; plano inactivo/ausente não cria ordem; order válida usa preço do servidor; confirmação dupla/concurrente não duplica premium; utilizador comum não confirma/cancela nem altera plano.

**Reversão:** repor INSERT directo apenas se a app anterior precisar, mantendo trigger de validação forte; restaurar interface via feature flag. Não reverter uma ordem já processada manualmente sem reconciliação.

### S5 — perfil público expõe colunas privadas (alto)

**Exposição comprovada pelo schema:** `premium_until` (estado/duração Premium), `suspenso`, `suspenso_motivo`, `suspenso_em` (moderação e potencial informação pessoal), e `tipo_perfil`, `verificado`, datas e identidade. O ecrã selecciona `profiles.*` em `ArtistProfileScreen`/`ProducerProfileScreen`; qualquer consumidor pode também consultar todas as colunas segundo a policy `USING(true)`. O trigger `protect_admin_only_profile_columns` impede edição de algumas colunas por não-admin, mas não impede leitura.

**Separação recomendada:** tabela privada de estado/moderação (premium/suspensão e razões) acessível só ao titular/admin, tabela/perfil público ou view explicitamente seleccionada. PostgreSQL views podem contornar RLS conforme owner/security invoker e versão; avaliar privilégios e `security_invoker=true` quando disponível, ou usar grants por coluna/consulta RPC estrita. Não expor motivo de suspensão; se produto precisar de selo Premium público, expor apenas boolean derivado e deliberado, não datas nem razão.

```sql
-- Direcção proposta; confirmar grants/consultas da app primeiro.
CREATE VIEW public.public_profiles WITH (security_invoker = true) AS
SELECT id, username, display_name, avatar_url, tipo_perfil,
       provincia, bio, verificado, criado_em
FROM public.profiles;
-- Remover SELECT público da tabela base e conceder SELECT apenas às colunas
-- públicas ou migrar leituras públicas para view. Permitir SELECT privado
-- ao próprio/admin por policy/grants separados.
```

**App:** `src/screens/ArtistProfileScreen.tsx`, `src/screens/ProducerProfileScreen.tsx`, `src/lib/tracks.ts`, `src/lib/adminUsers.ts`, `src/context/AuthContext.tsx`, `src/screens/StatsScreen.tsx`, `src/screens/NotificationsScreen.tsx`, `src/lib/featuredContent.ts`; substituir `select('*')` por campos explícitos e usar a view para perfis públicos. `admin_search_users` mantém leitura privilegiada para admins.

**Teste:** anon/auth consulta view e não recebe campos privados; titular e admin obtêm apenas os campos privados necessários; aprovar selo/actualizar perfil e carregar ecrãs continuam funcionais.

**Reversão:** manter select antigo disponível durante migração do frontend e voltar à policy pública integral apenas como reversão transitória, com exposição conhecida.

### S6 — buckets públicos sem limites MIME/tamanho (médio/alto)

**Risco/exploração:** upload autenticado no seu prefixo sem limites declarados permite ficheiros excessivos, consumo de quota/banda e conteúdo com tipos inesperados. A extensão do nome em `storageService.ts` é fornecida pelo utilizador e não valida o conteúdo real. Leitura pública permite copiar áudio/imagem publicamente.

**Proposta:** definir `file_size_limit` e `allowed_mime_types` por bucket em configuração declarativa/migration de Storage. Valores iniciais para decisão: áudio até 50–100 MiB e MIME apenas `audio/mpeg`, `audio/mp4`, `audio/aac`, `audio/ogg`, `audio/wav` (confirmar suporte dos browsers e codecs); imagens até 5–10 MiB e apenas `image/jpeg`, `image/png`, `image/webp` (SVG apenas se sanitizado/necessário). Limites são decisões de produto/custo, não confirmação do limite actual. Validar também extensão, MIME e, idealmente, assinatura/magic bytes num backend. Normalizar nome/path, impedir overwrite de objectos não próprios e validar que `tracks.artist_id` é dono do prefixo. Buckets públicos não impedem download/cópia; para controlo de acesso real considerar bucket privado e URLs assinadas, com impacto de reprodução e cache.

```sql
UPDATE storage.buckets SET file_size_limit = 104857600,
  allowed_mime_types = ARRAY['audio/mpeg','audio/mp4','audio/aac','audio/ogg','audio/wav']
WHERE id = 'audio-tracks';
-- Definir por bucket, nunca usar este exemplo sem validar limites e compatibilidade.
```

**App:** `src/lib/storageService.ts` (`upload`, `uploadImage`, `uploadTrackAudio`, `uploadTrackCover`), `src/screens/UploadScreen.tsx`, `src/screens/EditProfileScreen.tsx` e validadores em `src/lib/validation.ts`. Validar antes de upload para UX; confiar no Storage/backend para enforcement.

**Teste:** ficheiro acima do limite e MIME não permitido falham mesmo via REST directa; ficheiros válidos continuam a reproduzir em browsers suportados; utilizador não escreve/apaga no prefixo alheio; confirmar que overwrite e `upsert:true` não permitem substituir ficheiro de outro dono.

**Reversão:** aumentar limite ou adicionar MIME compatível. Migração para bucket privado requer reverter URL assinada/reprodução em conjunto; não reverter isoladamente.

### S7 — notificações forjáveis e update excessivo (alto/médio)

**Risco/exploração:** `notifications` permite que qualquer autenticado insira qualquer `tipo` para o próprio `user_id`, incluindo tipos `admin_*`, mesmo que a app esconda esse separador (policy em [003_social_tables.sql](/home/itzal/Documentos/Documents/Meus/Projetos/MuSon/projetos/1/project/supabase/migrations/20260824002939_003_social_tables.sql:181)). Pode poluir as próprias notificações; juntamente com a potencial RPC `notify_admins`, pode tentar forjar alertas administrativos. Dono pode alterar qualquer coluna de qualquer notificação da sua linha, não apenas `lida`.

**SQL:** remover INSERT de clientes; triggers SECURITY DEFINER (com search_path seguro) continuam a inserir. Restringir update via view/RPC `mark_notification_read(id)` que só altera `lida`, ou policy e grants por coluna. Validar tipos administrativos apenas como produção server-side.

```sql
DROP POLICY IF EXISTS "insert_own_notifications" ON public.notifications;
REVOKE INSERT ON public.notifications FROM anon, authenticated;
REVOKE UPDATE ON public.notifications FROM authenticated;
GRANT UPDATE (lida) ON public.notifications TO authenticated;
-- Manter policy UPDATE apenas destinatário, com USING e WITH CHECK.
```

**App:** `src/hooks/useNotifications.ts` já actualiza apenas `lida`; não há inserção directa identificada na app. Validar privilégios de coluna e triggers.

**Teste/reversão:** utilizador não cria notificação própria/admin nem muda `tipo/user_id`; marca a sua como lida; notificação do trigger continua. Reversão: restaurar policy/grants antigos se for necessário manter inserções legítimas de cliente, o que não é recomendado.

### S8 — denúncias sem validação de alvo, acesso só autenticado e motivo sem limites (médio)

**Risco/exploração:** `reports.item_id` é UUID sem FK, não verifica que o alvo existe nem que o `tipo` corresponde ao recurso; motivo sem tamanho máximo. Qualquer conta pode denunciar o mesmo item de forma repetida até ao limite por dia (actualmente configuração `platform_settings`, valor fallback). Visitante sem conta não pode denunciar, embora possa consumir anon tráfego em outros endpoints.

**Proposta:** manter denúncia autenticada como barreira anti-spam inicial ou criar endpoint anónimo protegido por rate-limit/CAPTCHA; validar existência/tipo numa RPC, limite de comprimento, normalização e quota por alvo/utilizador. Criar estados/tabela de auditoria sem expor a denúncia ao denunciado. `check_report_rate_limit` faz COUNT concorrente não atómico; usar quota transaccional/índice/chave de janela se necessário.

```sql
ALTER TABLE public.reports ADD CONSTRAINT report_reason_length
  CHECK (char_length(motivo) BETWEEN 5 AND 2000);
-- RPC valida faixa/comentário/perfil conforme tipo; não aceitar item inexistente.
```

**App:** `src/components/ReportModal.tsx`, `src/lib/admin.ts` (`fetchReports`, `resolveReport`), `src/screens/admin/AdminModerationScreen.tsx`.

**Teste:** tipos e IDs incompatíveis falham, repetição excedente é limitada inclusive em requisições simultâneas, denúncias não são legíveis por outros utilizadores, admin consegue resolver. Reversão: ampliar faixa de tamanho ou relaxar quota; preservar conteúdo já submetido.

### S9 — comentários e interações com dados alheios (médio)

**Comentários:** leitura pública; INSERT próprio exige `user_id=uid`, mas não verifica comprimento nem se a faixa está publicada/disponível; DELETE só do próprio. Não existe policy UPDATE (bom). Trigger bloqueia comentário suspenso e interruptor global.

**Likes/follows:** restrições de unicidade evitam duplicado idêntico; policies deixam seguir/gostar sem exigir que alvo seja um perfil elegível/faixa pública, nem bloqueiam self-follow/self-like. Suspensão é tratada por trigger de INSERT. Criar validação de alvo e, se desejado, bloquear self-action; rate-limit para abuso.

**Playlists/colaboradores:** `playlist_collaborators` tem leitura pública integral, expondo relações de colaboração mesmo em playlists privadas. O dono pode convidar qualquer `user_id` sem fluxo de aceitação; confirmar se isso é intencional. `user_id=auth.uid()` na policy DELETE permite ao colaborador sair, comportamento esperado. A migration `004` não verifica na inserção de `playlist_tracks` que `adicionado_por=auth.uid()` nem que faixa publicada/visível; colaborador pode atribuir a acção a outra pessoa. Considerar adicionar essas condições. Validar que mudar `playlist_id` em UPDATE não transfere ou altera conteúdo sem autorização.

```sql
DROP POLICY IF EXISTS "read_collaborators" ON public.playlist_collaborators;
CREATE POLICY "read_collaborators" ON public.playlist_collaborators FOR SELECT
TO anon, authenticated USING (
  EXISTS (SELECT 1 FROM public.playlists p
          WHERE p.id = playlist_id AND p.publica = true)
  OR EXISTS (SELECT 1 FROM public.playlists p
             WHERE p.id = playlist_id AND p.owner_id = (SELECT auth.uid()))
  OR user_id = (SELECT auth.uid())
);
DROP POLICY IF EXISTS "insert_playlist_tracks" ON public.playlist_tracks;
CREATE POLICY "insert_playlist_tracks" ON public.playlist_tracks FOR INSERT
TO authenticated WITH CHECK (
  adicionado_por = (SELECT auth.uid())
  AND EXISTS (SELECT 1 FROM public.tracks t
              WHERE t.id = track_id AND t.publicada
                AND (t.publicar_em IS NULL OR t.publicar_em <= now()))
  AND EXISTS (SELECT 1 FROM public.playlists p
              WHERE p.id = playlist_id
                AND (p.owner_id = (SELECT auth.uid()) OR
                     (p.colaborativa AND EXISTS (
                       SELECT 1 FROM public.playlist_collaborators pc
                       WHERE pc.playlist_id = p.id
                         AND pc.user_id = (SELECT auth.uid())))))
);
ALTER TABLE public.track_comments ADD CONSTRAINT comment_text_length
  CHECK (char_length(texto) BETWEEN 1 AND 2000);
ALTER TABLE public.support_tickets ADD CONSTRAINT support_text_bounded CHECK (
  char_length(assunto) BETWEEN 1 AND 200
  AND char_length(mensagem) BETWEEN 1 AND 5000
);
```

O predicado de leitura de colaboradores deve permitir a cada colaborador de playlist privada ver apenas a sua própria relação, se essa for a UX pretendida.

**Admin:** ecrãs/rotas protegidas no frontend não são controlo suficiente, mas várias operações críticas já têm RPC com `is_admin`. Policies de featured/plans/tickets/logs também verificam `is_admin`. Rever grants em conjunto com S1. `support_tickets` permite ao dono criar assunto/mensagem sem limite; update apenas admin. `admin_logs` tem INSERT directo admin com conteúdo arbitrário, portanto admin pode fabricar log; integridade de auditoria é limitada. Preferir logging dentro das RPC/transacções e remover INSERT directo quando migrarem acções UI.

**App:** `src/hooks/useComments.ts`, `useLike.ts`, `useFollow.ts`, `src/lib/playlists.ts`, `src/lib/supportTickets.ts`, `src/lib/featuredContent.ts`, `src/lib/admin.ts`, `src/lib/adminLogs.ts`, `src/screens/admin/*`. Validar eventual erro actualmente ignorado em chamadas de escrita.

**Teste:** utilizadores A/B tentam alterar, apagar, editar, associar autoria falsa, inserir em recurso alheio; testar conta suspensa; público lê apenas dados destinados a leitura pública; admin comum não executa comandos privilegiados mesmo chamando REST/RPC directamente.

**Reversão:** restaurar as policies anteriores de colaboradores/playlist_tracks e remover constraints (`ALTER TABLE ... DROP CONSTRAINT ...`) se bloquearem conteúdo legítimo. A reversão reabre a divulgação pública de relações privadas e a possibilidade de autoria forjada, portanto requer registo da excepção.

### S10 — `platform_settings` e `error_logs` expõem/facilitam abuso (médio)

`platform_settings` deixa anon/auth ler a linha completa, incluindo textos de termos, instruções de pagamento, parâmetros operacionais, estado de manutenção e flags. Não são segredos por definição, mas nem todos são conteúdo público necessário. Separar settings públicos (banner/termos/flags realmente usados no cliente) de settings privados/admin; conceder leitura por coluna ou view pública. Conferir `pagamento_instrucoes` porque pode conter dados pessoais de pagamento que o operador inserir.

`error_logs` aceita anon/auth sem limites, com `mensagem`, `stack`, `contexto`, `url`, `user_agent` e `user_id` arbitrários. Um atacante pode encher tabela, semear conteúdo enganador e enviar dados que pareçam pessoais/segredos. Aplicar limites de tamanho, sanitização/redacção no cliente e endpoint com throttling; limitar retenção e nunca incluir tokens/headers. Leitura/UPDATE admin já protegidos por policy, grants efectivos **não confirmados**.

**App:** `src/lib/platformSettings.ts`, `src/context/PlatformSettingsContext.tsx`, `src/screens/admin/AdminSettingsScreen.tsx`, `src/lib/errorLogging.ts`, `src/lib/errorLogsAdmin.ts`.

**Teste:** query anon não devolve campos administrativos; settings continuam a carregar em ecrãs públicos/admin; POST directo de log excessivo falha; administrador lista/marca log e a retenção é aplicada.

**Reversão:** restaurar SELECT público da tabela de settings e remover constraints de tamanho dos logs se houver falsos positivos; a reversão volta a expor toda a linha e deve ser temporária. Para logs, relaxar o limite específico que bloqueia a app em vez de reabrir inserção ilimitada.

**SQL indicativo:** `GRANT SELECT(colunas_publicas) ON public.platform_settings TO anon, authenticated;` + revogar SELECT de tabela e mover campos privados para tabela separada; para logs `CHECK (char_length(mensagem) <= ...)` e endpoint rate-limited. Não incluir credenciais nos exemplos ou relatórios.

```sql
ALTER TABLE public.error_logs ADD CONSTRAINT error_log_fields_bounded CHECK (
  char_length(mensagem) <= 4000
  AND (stack IS NULL OR char_length(stack) <= 12000)
  AND (url IS NULL OR char_length(url) <= 2048)
  AND (user_agent IS NULL OR char_length(user_agent) <= 1024)
);
-- Separar platform_settings numa view/tabela pública mínima e numa tabela
-- de administração privada; revogar primeiro SELECT da tabela base.
```

## 3. Sequência recomendada de execução

| Fase | Trabalho | Dependências | Risco de regressão |
|---|---|---|---|
| 0 — Baseline de teste | Criar projecto Supabase de teste isolado; aplicar migrations numa base vazia; catalogar grants/RLS/functions/storage e testes REST com anon/user/admin | Nenhuma | Baixo; não tocar produção |
| 1 — Fechar superfície RPC | Corrigir search_path de todas as definers, qualificar referências, revogar EXECUTE pública e rotinas internas, conceder apenas RPC client necessárias; testar triggers | Fase 0; inventário de grants | Médio: chamadas RPC existentes podem falhar se grant omitido; notificações podem deixar de disparar |
| 2 — Autorização de domínio | Validar `tracks`/`albums` e tipo de perfil; impedir auto-promoção de role; fechar author spoof em `playlist_tracks`; remover INSERT client em `notifications` | Fase 1 | Médio/alto: onboarding, upload, criação de álbum/playlist podem ser bloqueados até tipo/permissão alinhados |
| 3 — Pagamentos | RPC create order server-side, preço/estado derivados no DB, transições bloqueadas, confirmação idempotente e constraints positivas | Fase 0; Fase 1 | Alto: criação e painel de pagamentos falham se UI ainda enviar INSERT directo |
| 4 — Perfil e settings privados | View/colunas públicas, mover colunas sensíveis e settings privados, actualizar todas as queries | Mapeamento das chamadas app; Fase 0 | Alto: `select('*')`, dashboard, perfil e Premium dependem das colunas actuais |
| 5 — Ingestão de plays | Definir janela/dedup/limites; endpoint/RPC e adaptar PlayerContext/analytics; manter compatibilidade de histórico | Fase 0; decisão de produto/privacidade | Alto: pode alterar números de charts e estatísticas; risco de falsos positivos |
| 6 — Storage | Definir limites/MIME e validar compatibilidade; enforcement Storage; só então considerar privado/URLs assinadas | Testes de áudio/imagem em dispositivos-alvo | Médio para limites; alto para bucket privado e caching/URLs |
| 7 — Denúncias, comentários, suporte e logs | Limites, validação de recurso, rate limits atómicos, retenção e privacidade; tornar logs íntegros | Fases 1–2 | Baixo/médio, dependendo de UX e envio anónimo |
| 8 — Endurecimento final | Testes negativos por operação/role, auditoria de policies duplicadas/grants e plano de rollback; só depois preparar produção | Todas as fases | Baixo se gates anteriores passaram |

Cada fase deve ser uma migration pequena, reversível quando possível, precedida de snapshot/backup no ambiente de teste e revisão do SQL expand/contract. Em produção: janela de deploy, verificar erros e métricas, e aplicar uma fase por vez com rollback ensaiado. Este documento não executa nenhuma dessas acções.

## 4. Estratégia de teste segura (projecto Supabase separado)

1. Criar manualmente um projecto separado sem dados de produção; usar utilizadores de teste: anon, ouvinte, artista, produtor, admin e conta suspensa. Nunca copiar chaves/segredos ou dados reais para relatórios. Não usar a ligação do projecto de produção.
2. Aplicar as migrations locais em ordem a uma base vazia do projecto de teste usando o fluxo aprovado pela equipa, após rever cada SQL. Conferir que o baseline reproduz `001`–`018`; divergência é “não confirmado” e tem de ser resolvida antes da fase de produção.
3. Inspeccionar no teste `pg_class.relrowsecurity`, `pg_policies`, `information_schema.role_table_grants`/`column_privileges`, `pg_proc.prosecdef`, `proconfig` e `has_function_privilege`; auditar buckets, `file_size_limit`, `allowed_mime_types` e policies. Não guardar saídas que incluam valores secretos.
4. Exercitar a API com JWTs de teste e requests directas, não apenas a UI. Para cada tabela e verbo, testar anon, authenticated dono, utilizador alheio e admin: positivo esperado e negativo esperado. Cobrir alterações de `user_id`, `artist_id`, owner, status, preço, datas e campos de moderação.
5. Testar workflows ponta-a-ponta com dados fictícios: onboarding, upload, publicação/agendamento, plays anon e deduplicados, playlists colaborativas, denúncias, comentários, notificações, ordem pendente, confirmação/cancelamento admin, suporte e logs.
6. Executar carga limitada de spam/play/upload no ambiente de teste para observar rate limits, concorrência, custos e falso positivo. Testar idempotência e duas confirmações em simultâneo.
7. Guardar resultados sem tokens/segredos, reconciliar cada chamada legítima da app com a nova policy, preparar rollback. Só avançar para produção após aceitação explícita do plano final e aprovação do proprietário.

## 5. Limites desta auditoria — não confirmado

- Estado vivo das policies, grants, privilégios default, funções e tabelas em qualquer projecto Supabase; não houve ligação à base.
- Se todas as migrations locais foram aplicadas, em que ordem foram efectivamente aplicadas, ou se existem alterações manuais posteriores.
- RLS e policies efectivas em `storage.objects`, configuração real de buckets e limites definidos fora das migrations.
- `anon`/`authenticated` com privilégios de tabela adicionais, configurações de default privileges, PostgREST schema exposure e EXECUTE RPC efectivo.
- Protecções no Vercel, CDN, WAF, Edge Functions, CAPTCHA, rate limits fora do código e cabeçalhos HTTP.
- Papel pretendido de `produtor` na publicação de faixas, preço/duração de planos válidos, formatos e tamanhos máximos suportados, e se Premium deve ser público.
- Semântica de play válida (tempo mínimo ouvido, janela de deduplicação), retenção/anonimização e expectativa de denúncia por visitantes.
- Risco/capacidade de dados já existentes incompatíveis com constraints propostas; nenhuma query de dados foi executada.

## 6. Decisões necessárias antes de implementar

1. Produtor pode publicar faixas directamente ou apenas colaborar com artista? Pode qualquer utilizador alterar `tipo_perfil` livremente no onboarding/edição?
2. Play válido: qual duração mínima, janela de deduplicação e tolerância a utilizadores que limpam cookies? Aceita endpoint/Edge Function e throttling por IP com retenção curta, ou prefere a opção SQL barata e mais contornável?
3. Premium deve aparecer publicamente como selo? O motivo/estado de suspensão é sempre privado? Quais campos de perfil são publicamente consultáveis?
4. Quais preços/durações mínimos e política quando o preço de um plano muda com ordens pendentes? A app deve permitir mais de uma ordem pendente por utilizador?
5. Limite máximo de áudio/imagem e formatos/codec a suportar? Os ficheiros devem continuar descarregáveis por qualquer pessoa através de URL pública?
6. Denúncias e suporte serão apenas para contas autenticadas ou devem aceitar visitantes com protecção anti-abuso? Quais limites de texto/retenção?
7. Confirmar que as RPC administrativas actuais devem continuar a ser chamadas directamente pelo frontend com sessão admin (em vez de passar por endpoint server-side).
