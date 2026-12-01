# Posts do Lucky no Reddit, pela API

Você faz três coisas uma vez só. Depois, cada post sai com um comando (ou sozinho, se ligar o agendamento).

## 1. Criar o app no Reddit (uma vez, 2 min)

1. Logado na sua conta, abra https://www.reddit.com/prefs/apps e clique em "create another app".
2. Nome: `lucky-promo`. Tipo: **installed app**. Redirect uri: `http://localhost:8765/callback`.
3. Copie o código curto que aparece embaixo do nome do app (é o client_id).

Se o Reddit pedir para solicitar acesso à API (regra nova deles), escolha uso pessoal e descreva o uso como ele é: posts escritos e aprovados por você em `posts.json`, no máximo um por dia, com confirmação ou pelo agendamento diário opcional abaixo. A aprovação pode levar alguns dias.

## 2. Configurar (uma vez)

No Terminal do Mac, dentro de `scripts/promo/reddit`:

```zsh
mkdir -p ~/.config/lucky-reddit
read "cid?client_id: "; read "user?usuário do Reddit (sem u/): "
printf '{"client_id": "%s", "username": "%s"}\n' "$cid" "$user" > ~/.config/lucky-reddit/config.json
chmod 600 ~/.config/lucky-reddit/config.json
```

## 3. Login (uma vez)

```zsh
python3 reddit_post.py login
```

Abre o Reddit no navegador: entre e clique em Allow. Sua senha não passa pelo script; ele guarda só um token em `~/.config/lucky-reddit/`.

## Usar

```zsh
python3 reddit_post.py check    # regras, flair e limites de cada sub, sem postar
python3 reddit_post.py next     # mostra o próximo post e pergunta antes de publicar
python3 reddit_post.py status   # o que já saiu e o link
```

- Um post por vez, com pelo menos 24 h entre eles, e nunca o mesmo duas vezes. Vários subs no mesmo dia com o mesmo link é o que o filtro de spam do Reddit pega.
- Ordem: r/selfhosted, r/brdev, r/Discord_Bots. Os textos ficam em `posts.json`.
- Se um sub exigir flair, o `check` lista as opções; cole o id em `"flair_id"` do post.
- Os posts saem só com texto. Print: abra o link que o `next` mostra e edite, se quiser.

## Totalmente automático (opcional)

Depois do primeiro `next` dar certo, isto tenta postar todo dia entre 11h e 11h30 (duas tentativas, para o intervalo de 24 h fechar), sem perguntar:

```zsh
(crontab -l 2>/dev/null | grep -v 'reddit_post.py next'; echo "*/30 11 * * * cd '$PWD' && /usr/bin/python3 reddit_post.py next --yes >> ~/.config/lucky-reddit/log.txt 2>&1") | crontab -
```
