# Observabilidade do Lucky

Guia curto para quem não escreve consulta PromQL. Para detalhes técnicos
(arquitetura, variáveis de ambiente, log de atrito), veja
[`observability/README.md`](../../observability/README.md).

## Como abrir o Grafana

O Grafana de produção é o do homelab (repositório `homelab`, serviço
`grafana`). Não precisa de túnel:

- **De qualquer lugar:** https://grafana.luk-homeserver.com.br (login Google).
- **Pela tailnet:** http://100.95.204.103:3002

Os dashboards ficam na pasta **Lucky**. O perfil `observability` deste repo
sobe um Grafana próprio com os mesmos dashboards, para quando o Lucky sair do
homelab (veja [`observability/README.md`](../../observability/README.md)).

## Os seis dashboards

- **Lucky: comece aqui**: uma tela só. Bot, Discord, backend e render no ar,
  alertas disparando, erros nos logs, WAG e uso do período. Tudo verde = nada
  a fazer.
- **Lucky: negócio**: metas do music-first (WAG ≥ 20, 1ª hora ≥ 35%, dia 8 ≥
  15%), faixas por dia (pedidas e autoplay), guildas tocando, comandos mais
  usados, entradas e saídas de servidores, aceite do autoplay por fonte,
  votos no top.gg, cards de recap, onboarding e de onde vem o áudio. A
  seção "Convites e votos" mostra cliques estimados em `/invite` por origem
  e os votos no top.gg por dia. A conversão por guilda exige a consulta de
  aquisição abaixo.
- **Lucky: produto**: guildas ativas por dia, semana e mês (DAU/WAU/MAU de
  guildas), fidelidade DAU/MAU, retenção D1/D7/D30 por semana de entrada,
  comandos por dia, comandos mais usados e guildas que mais usam comandos,
  com filtros **Guilda** e **Comando** no topo (listas, sem digitar
  consulta). Conta guildas, não pessoas: o Grafana não lê ids de usuário.
- **Lucky: erros**: erros e avisos nos logs por serviço, mensagens mais
  frequentes, comandos que falharam, respostas 5xx, eventos e issues do
  Sentry, fallbacks do card do recap, extratores degradados e as últimas
  linhas de erro.
- **Lucky: logs**: as linhas de log do bot, backend e render, com filtros no
  topo (serviço, nível, guildId, userId, correlationId e texto), erros por
  minuto por serviço e "Seguir uma requisição": cole um correlationId e veja
  tudo o que aquela requisição registrou, em ordem. Nada para digitar além
  dos filtros. Lê o Loki do homelab, alimentado pelo promtail de lá (o
  Lucky não tem Loki próprio desde 7/12; veja
  [`observability/README.md`](../../observability/README.md)).
- **Lucky: sistema**: serviços no ar, tempo de resposta dos comandos e do
  backend, memória e CPU por container, event loop, heap, disco e se o
  Prometheus consegue coletar cada serviço.

Cada painel tem uma descrição (ícone de informação no canto). Guildas do
operador, de listagem e de teste nunca contam como uso.

### De onde vêm os dados

| Fonte                         | O que alimenta                                     | Observação                                                                                                |
| ----------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Postgres (papel `grafana_ro`) | uso, metas, autoplay, comandos, latência           | Só leitura, só colunas de produto, sem ids de usuário. `track_history` guarda 30 dias.                    |
| Loki                          | erros e avisos, onboarding, logins, fonte do áudio | Filtra pelo prefixo `[ERROR]`/`[WARN]` que o logger escreve; o label `level` do promtail não é confiável. |
| Prometheus                    | serviços no ar, 5xx, memória, CPU, recap, render   | Métricas de comando só aparecem depois do primeiro comando pós-deploy.                                    |
| Sentry                        | eventos e issues do projeto `lucky`                |                                                                                                           |

### Conferir encerramentos e pedidos de música

Antes de atualizar o bot, aplique a [migração de encerramentos](../../prisma/migrations/20261221010000_session_end_key/migration.sql).
Em **Lucky: produto**, abra **Por que as sessões de música acabaram**. O
painel conta os eventos `session_ended` de guildas externas no Postgres.
Cada chave nova conta uma vez, mesmo se um pedido de parada corrigir o
motivo de reinício. Registros antigos sem chave continuam contando
individualmente.

No Prometheus, consulte os eventos do `/play` padrão nos últimos 15 minutos
e o p95 em segundos até o início da primeira faixa, por caminho.

```promql
sum by (stage) (increase(lucky_bot_play_request_events_total[15m]))
```

```promql
histogram_quantile(0.95, sum by (le, path) (rate(lucky_bot_play_request_start_seconds_bucket[15m])))
```

Use `accepted` para contar pedidos. Evite somar as etapas. Um mesmo pedido
pode passar por `queued` e `started_queued` em janelas diferentes. O p95
inclui a espera na fila em `queued` e separa os inícios imediatos em
`immediate`. Um comando pode ter sucesso ao enfileirar uma faixa. O histórico
pode registrar essa faixa antes do início. O evento `playerStart` confirma
o início no bot, sem garantir que alguém ouviu o áudio.

### Medir aquisição, ativação e retorno

Configure `LUCKY_MUSIC_EXPERIMENT` com o mesmo valor em todas as réplicas
do bot. Use `activation` para testar o título de boas-vindas ou `retention`
para sugerir uma nova reprodução no resumo semanal. Cada guilda fica no
mesmo grupo durante o teste. Remova a variável de todas as réplicas para
voltar ao padrão, com os dois testes desligados.

Na raiz do repositório, use uma conexão de leitura. A aquisição exige acesso
já autorizado ao vínculo OAuth, fora do papel `grafana_ro`. Defina `INICIO`
e `CORTE` em UTC no formato `AAAA-MM-DDTHH:MM:SSZ`. Rode a linha do teste
ativo com um período contínuo desde a atualização da última réplica.
Guarde os totais por corte. O histórico expira em 30 dias e somar janelas
sobrepostas repete guildas.

```sh
medir_musica() {
    sed -n '/^\\set excluded_ids/p' scripts/music-first-gates.sql
    cat "scripts/$1.sql"
}
medir_musica acquisition-funnel | psql -X -v ON_ERROR_STOP=1 -v cut="$CORTE"
medir_musica music-activation-experiment | psql -X -v ON_ERROR_STOP=1 -v start_utc="$INICIO" -v cut_utc="$CORTE"
medir_musica music-retention-experiment | psql -X -v ON_ERROR_STOP=1 -v experiment_start="$INICIO" -v cut="$CORTE"
```

Na ativação, compare a proporção de entradas com registro de faixa na
primeira hora (H1). Na retenção, divida `manual_d8_14` por `eligible` em
cada grupo. Essa taxa mede o retorno sem autoplay do dia 8 ao 14 nas
guildas com H1, inclusive as que ficaram sem resumo.

A meta é aumentar o retorno em 5 pontos percentuais frente ao controle.
Espere pelo menos 50 entradas com a janela completa por grupo e avalie a
incerteza. Essa amostra pode ser insuficiente. Interrompa o teste e
investigue se a H1 cair mais de 3 pontos ou se a saída em cinco minutos
subir mais de 2 pontos em relação ao controle.

### Editar um dashboard

Os JSON em `observability/grafana/dashboards/` são gerados. Edite
`observability/grafana/build_dashboards.py`, rode
`python3 observability/grafana/build_dashboards.py` e faça commit dos dois. O
homelab lê a pasta direto do checkout do Lucky, que o deploy atualiza; edição
pela interface do Grafana não é salva.

### Papel `grafana_ro` no Postgres

Criado por `observability/postgres/grafana-ro.sql` (idempotente; o cabeçalho
do arquivo tem o comando, com a senha passada pelo stdin). Rode de novo depois
de restaurar um dump em outro host (papéis não vão no `pg_dump`) ou se uma
migration recriar uma tabela usada pelos dashboards. No homelab a senha fica
em `secrets/lucky_grafana_ro_password`. O Grafana alcança o Postgres pela rede
`lucky-db-ro`, que só tem o `lucky-postgres` (criada pelo compose do Lucky no deploy).
Depois do deploy que cria `invite_clicks` e `topgg_vote_events` (#2395), rode
o script de novo para liberar essas tabelas; até lá os painéis de convites e
votos ficam com erro de permissão.

## O que fazer quando um alerta chega por email

| Alerta                                                               | O que significa                                                                                                                                                                                                        | O que fazer                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **LuckyBackendScrapeDown**                                           | O backend não responde há 5 minutos.                                                                                                                                                                                   | Veja se o container `lucky-backend` está rodando (`docker ps`); se caiu, reinicie (`docker compose restart backend`) e olhe os logs.                                                                                                                                                                                                                                                   |
| **LuckyBotScrapeDown**                                               | O bot não responde há 5 minutos.                                                                                                                                                                                       | Mesma ideia: cheque `docker ps`, reinicie o serviço `bot` se necessário, olhe os logs.                                                                                                                                                                                                                                                                                                 |
| **LuckyBackendHighErrorRate**                                        | Mais de 5% das respostas do backend são erro (5xx) por 5 minutos seguidos.                                                                                                                                             | Olhe "Respostas 5xx do backend por rota" e "Mensagens de erro mais frequentes" em "Lucky: erros" para achar a causa (deploy recente, banco fora do ar, etc).                                                                                                                                                                                                                           |
| **LuckyBackendErrorBurstFast**                                       | Mais de 10% de erro em só 2 minutos: sinal de queda rápida, mais urgente que o alerta acima.                                                                                                                           | Trate como incidente: confira se o backend está de pé, se o Postgres/Redis respondem, e se o último deploy é o suspeito.                                                                                                                                                                                                                                                               |
| **LuckyDiskSpaceLow**                                                | Um disco está com menos de 20% livre.                                                                                                                                                                                  | Sem urgência imediata, mas planeje limpar espaço (backups antigos, logs, imagens Docker não usadas) antes de virar crítico.                                                                                                                                                                                                                                                            |
| **LuckyDiskSpaceCritical**                                           | Um disco está com menos de 10% livre.                                                                                                                                                                                  | Urgente: libere espaço agora (`docker system prune`, apagar logs antigos) para não travar o Postgres nem os outros serviços.                                                                                                                                                                                                                                                           |
| **HostMemoryHigh**                                                   | Menos de 10% de memória disponível (usable, não "livre") na máquina toda. Num Linux saudável a memória "livre" costuma ser pequena de propósito, porque o kernel usa o resto como cache; o que importa é a disponível. | Veja quais containers estão consumindo mais (painel "Memória usada / limite do container") e considere reiniciar o que estiver vazando memória.                                                                                                                                                                                                                                        |
| **LuckyBotHeapHigh** / **HighMemoryUsage** / **CriticalMemoryUsage** | Um container específico está perto do próprio limite de memória (`mem_limit`).                                                                                                                                         | Olhe qual container é (`{{ $labels.name }}` no email) no painel "Memória usada / limite do container"; se persistir, ele pode ser encerrado à força (OOM) em breve.                                                                                                                                                                                                                    |
| **LuckyRecapCardAllFellBack**                                        | Nas últimas 12 horas o card de imagem do recap semanal não foi gerado (o bot caiu para o caminho de texto) e nenhum card foi postado. No homelab este alerta chega pelo Discord, não por email.                        | Veja se o `lucky-render` está de pé e qual `reason` aparece em `lucky_bot_render_fallback_total` (timeout, http_error, bad_response, network, no_attach_permission).                                                                                                                                                                                                                   |
| **LuckyRenderScrapeDown**                                            | O Prometheus não alcança o `lucky-render` há 10 minutos; os recaps caem para texto enquanto isso.                                                                                                                      | Cheque `docker ps` e o healthcheck do `lucky-render`; reinicie o serviço `render` se necessário.                                                                                                                                                                                                                                                                                       |
| **LuckyCommandEventsDropping**                                       | O bot está perdendo eventos de comando antes de gravar no Postgres há 15 minutos (o `reason` no email diz por quê). Os comandos funcionam; só os painéis de uso contam a menos.                                        | `flush_failure`: veja se o `lucky-postgres` está de pé e procure "Command event flush failed" no log do bot. `overflow`: muitos comandos de uma vez; se repetir, abra uma issue. `stopped`/`stop_timeout`: o bot está reiniciando em loop (`docker ps`, contagem de restarts). `internal_error`: bug no buffer, procure "Command event buffer internal error" no log e abra uma issue. |
| **Watchdog**                                                         | Este alerta fica sempre ligado de propósito; ele prova que o Prometheus e o Alertmanager estão vivos.                                                                                                                  | Não é um problema no app. Se ele PARAR de chegar no healthchecks.io, é sinal de que o Prometheus ou o Alertmanager caíram, ou a máquina toda caiu.                                                                                                                                                                                                                                     |

O **LuckyCommandEventsDropping** fica em
`observability/prometheus/rules/command-events.rules.yml`. Ele só dispara em
produção depois que o dono acrescenta esse arquivo ao `rule_files` do
Prometheus do homelab (que carrega os arquivos de regra do Lucky um a um,
#2723) e recarrega o Prometheus. Até lá ele só existe no perfil
`observability` deste repo.

Todo alerta (menos o Watchdog) some sozinho do painel de alertas
quando a causa é resolvida (painel "Alertas disparando" em "Lucky: comece aqui"); não é preciso "fechar" nada manualmente.
