# Glossário de tradução (pt-BR e es)

Regra: usar o termo que um app nativo usaria em cada língua (Spotify e o
próprio Discord em pt-BR e em espanhol). Palavra de interface comum se
traduz. Termo que quem usa já fala em inglês fica em inglês.

## Fica em inglês

| Termo | Por quê |
|---|---|
| feedback | Uso corrente no Brasil e na América Latina |
| autoplay | Nome da função e do comando `/autoplay` |
| player | "Player de música" é o termo comum em pt-BR |
| playlist | Uso corrente (Spotify em pt-BR usa "playlist") |
| cooldown | Termo de jogo e de bot, todo mundo entende |
| embed | Termo do Discord para mensagem formatada |
| status, link, emoji, premium, bot | Já são palavras do dia a dia |
| Nomes de marca | Spotify, Last.fm, Twitch, Discord, YouTube, top.gg |
| Comandos | `/play`, `/recap`, `/247` e os demais ficam como estão |

## Traduz

| en | pt-BR | es | Por quê |
|---|---|---|---|
| queue | fila | cola | Palavra de interface |
| track / song | música | canción | Palavra de interface |
| search, import, clear | buscar, importar, limpar | buscar, importar, vaciar | Palavra de interface |
| logs | registros | registros | O Discord em pt-BR usa "Registro de auditoria" |
| recap | resumo semanal | resumen semanal | "Recap" não é usado no Brasil |
| ban, kick, mute | banimento, expulsão, silenciamento | baneo, expulsión, silenciamiento | Termos do próprio Discord nas duas línguas |
| help (canal) | ajuda | ayuda | Palavra comum |
| role | cargo | rol | Termos do Discord (em espanhol, "roles") |
| scrobble | registrar no Last.fm | registrar en Last.fm | Jargão que pouca gente conhece |
| genre | gênero | género | Palavra comum |

Na dúvida, abra o Discord ou o Spotify na língua e use o que eles mostram.
O teste `src/i18n/hardcodedText.test.ts` barra texto fixo em inglês nos
componentes; este glossário decide o que vai dentro de cada tradução.
