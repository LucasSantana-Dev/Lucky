/**
 * Portuguese and Spanish text for the public slash commands, as Discord shows
 * it in the command picker. Discord picks the entry for the reader's client
 * language and falls back to the English text the command builder sets, so a
 * missing entry is never an error, only English.
 *
 * Command and option NAMES stay in English on purpose: `/play` is what the
 * help text, the onboarding message and every listing tell people to type, and
 * a localized name would make those instructions wrong for half the readers.
 *
 * Keys are the option path from the command name (`autoplay.genre.add.tag`).
 * Choice keys add `:value` (`queue.action:show`). The value is what the code
 * reads, so renaming a choice label here never changes behaviour.
 */

type Translation = { pt: string; es: string }

export const COMMAND_DESCRIPTIONS: Readonly<Record<string, Translation>> = {
    '247': {
        pt: '🔁 Mantém o Lucky no canal de voz quando a fila acaba ou todos saem',
        es: '🔁 Mantiene a Lucky en el canal de voz cuando la cola termina o todos se van',
    },
    '247.enabled': {
        pt: 'Liga ou desliga o modo 24/7',
        es: 'Activa o desactiva el modo 24/7',
    },
    autoplay: {
        pt: '🔄 Gerencia as faixas do autoplay na fila',
        es: '🔄 Gestiona las canciones del autoplay en la cola',
    },
    'autoplay.on': {
        pt: 'Liga o autoplay neste servidor',
        es: 'Activa el autoplay en este servidor',
    },
    'autoplay.off': {
        pt: 'Desliga o autoplay neste servidor e tira as músicas dele da fila',
        es: 'Desactiva el autoplay en este servidor y quita sus canciones de la cola',
    },
    'autoplay.skip': {
        pt: 'Pula a primeira faixa do autoplay e completa a fila',
        es: 'Salta la primera canción del autoplay y rellena la cola',
    },
    'autoplay.clear': {
        pt: 'Remove todas as faixas do autoplay e completa a fila',
        es: 'Quita todas las canciones del autoplay y rellena la cola',
    },
    'autoplay.status': {
        pt: 'Mostra o estado da fila do autoplay',
        es: 'Muestra el estado de la cola del autoplay',
    },
    'autoplay.analytics': {
        pt: 'Mostra estatísticas do autoplay e os artistas mais tocados',
        es: 'Muestra estadísticas del autoplay y los artistas más escuchados',
    },
    'autoplay.mode': {
        pt: 'Mostra ou define o modo de recomendação do autoplay',
        es: 'Muestra o cambia el modo de recomendación del autoplay',
    },
    'autoplay.mode.mode': {
        pt: 'similar (padrão) | discover | popular',
        es: 'similar (predeterminado) | discover | popular',
    },
    'autoplay.sertanejo': {
        pt: 'Mostra ou define o bloqueio de sertanejo neste servidor',
        es: 'Muestra o cambia el bloqueo de sertanejo en este servidor',
    },
    'autoplay.sertanejo.block': {
        pt: 'Bloquear sertanejo (true) ou permitir (false)',
        es: 'Bloquear sertanejo (true) o permitirlo (false)',
    },
    'autoplay.genre': {
        pt: 'Configura os gêneros e climas do autoplay',
        es: 'Configura los géneros y ambientes del autoplay',
    },
    'autoplay.genre.add': {
        pt: 'Adiciona um gênero ao autoplay (máx. 5)',
        es: 'Añade un género al autoplay (máx. 5)',
    },
    'autoplay.genre.add.tag': {
        pt: 'Gênero ou clima (ex.: rock, indie, chillhop)',
        es: 'Género o ambiente (p. ej.: rock, indie, chillhop)',
    },
    'autoplay.genre.remove': {
        pt: 'Remove um gênero do autoplay',
        es: 'Quita un género del autoplay',
    },
    'autoplay.genre.remove.tag': {
        pt: 'Gênero ou clima a remover',
        es: 'Género o ambiente que quitar',
    },
    'autoplay.genre.list': {
        pt: 'Mostra todos os gêneros configurados no autoplay',
        es: 'Muestra todos los géneros configurados en el autoplay',
    },
    'autoplay.genre.clear': {
        pt: 'Remove todos os gêneros',
        es: 'Quita todos los géneros',
    },
    'autoplay.artist': {
        pt: 'Gerencia as preferências de artistas do autoplay',
        es: 'Gestiona las preferencias de artistas del autoplay',
    },
    'autoplay.artist.prefer': {
        pt: 'Marca um artista como preferido',
        es: 'Marca un artista como preferido',
    },
    'autoplay.artist.prefer.artist': {
        pt: 'Nome do artista',
        es: 'Nombre del artista',
    },
    'autoplay.artist.block': {
        pt: 'Impede que um artista apareça',
        es: 'Evita que un artista aparezca',
    },
    'autoplay.artist.block.artist': {
        pt: 'Nome do artista',
        es: 'Nombre del artista',
    },
    'autoplay.artist.list': {
        pt: 'Mostra seus artistas preferidos e bloqueados',
        es: 'Muestra tus artistas preferidos y bloqueados',
    },
    'autoplay.artist.remove': {
        pt: 'Remove a preferência por um artista',
        es: 'Quita la preferencia por un artista',
    },
    'autoplay.artist.remove.artist': {
        pt: 'Nome do artista',
        es: 'Nombre del artista',
    },
    clear: {
        pt: '🗑️ Limpa a fila de músicas',
        es: '🗑️ Vacía la cola de canciones',
    },
    control: {
        pt: '🎛️ Traz os controles de música para este canal',
        es: '🎛️ Trae los controles de música a este canal',
    },
    djrole: {
        pt: '🎧 Escolha quem controla a música: um cargo de DJ.',
        es: '🎧 Elige quién controla la música: un rol de DJ.',
    },
    'djrole.set': {
        pt: 'Só este cargo (e quem gerencia o servidor) controla a música',
        es: 'Solo este rol (y quien administra el servidor) controla la música',
    },
    'djrole.set.role': {
        pt: 'O cargo de DJ',
        es: 'El rol de DJ',
    },
    'djrole.clear': {
        pt: 'Todo mundo no canal de voz volta a controlar a música',
        es: 'Todos en el canal de voz vuelven a controlar la música',
    },
    'djrole.show': {
        pt: 'Mostra o cargo de DJ atual',
        es: 'Muestra el rol de DJ actual',
    },
    effects: {
        pt: '🎵 Efeitos de áudio e transição suave entre faixas',
        es: '🎵 Efectos de audio y transición suave entre canciones',
    },
    'effects.bassboost': {
        pt: 'Define o nível do reforço de graves (0 a 5)',
        es: 'Ajusta el nivel de refuerzo de graves (0 a 5)',
    },
    'effects.bassboost.level': {
        pt: 'Nível do reforço de graves',
        es: 'Nivel de refuerzo de graves',
    },
    'effects.nightcore': {
        pt: 'Liga ou desliga o efeito nightcore',
        es: 'Activa o desactiva el efecto nightcore',
    },
    'effects.reset': {
        pt: 'Remove todos os efeitos de áudio',
        es: 'Quita todos los efectos de audio',
    },
    'effects.fade': {
        pt: 'Liga ou desliga a transição suave entre faixas neste servidor',
        es: 'Activa o desactiva la transición suave entre canciones en este servidor',
    },
    'effects.fade.enabled': {
        pt: 'Faixas entram e saem suavemente',
        es: 'Las canciones entran y salen suavemente',
    },
    feedback: {
        pt: 'Envie um feedback, relate um bug ou sugira uma ideia para o time do Lucky',
        es: 'Envía comentarios, reporta un error o comparte una idea con el equipo de Lucky',
    },
    help: {
        pt: '📚 Mostra todos os comandos disponíveis.',
        es: '📚 Muestra todos los comandos disponibles.',
    },
    invite: {
        pt: '🔗 Pega o link para adicionar o Lucky ao seu servidor.',
        es: '🔗 Obtén el enlace para añadir a Lucky a tu servidor.',
    },
    lastfm: {
        pt: 'Conecte sua conta do Last.fm para registrar as faixas que você pede',
        es: 'Conecta tu cuenta de Last.fm para registrar las canciones que pides',
    },
    'lastfm.link': {
        pt: 'Pega um link para conectar sua conta do Last.fm',
        es: 'Obtén un enlace para conectar tu cuenta de Last.fm',
    },
    'lastfm.status': {
        pt: 'Verifica se sua conta do Last.fm está conectada',
        es: 'Comprueba si tu cuenta de Last.fm está conectada',
    },
    leave: {
        pt: '🚪 Sai do canal de voz e limpa a fila.',
        es: '🚪 Sale del canal de voz y vacía la cola.',
    },
    like: {
        pt: '❤️ Salva a música atual nas suas curtidas',
        es: '❤️ Guarda la canción actual en tus favoritas',
    },
    liked: {
        pt: '❤️ Suas músicas curtidas',
        es: '❤️ Tus canciones favoritas',
    },
    'liked.play': {
        pt: 'Adiciona suas curtidas à fila, embaralhadas',
        es: 'Añade tus favoritas a la cola, en orden aleatorio',
    },
    'liked.list': {
        pt: 'Mostra suas músicas curtidas',
        es: 'Muestra tus canciones favoritas',
    },
    'liked.remove': {
        pt: 'Remove uma música das suas curtidas',
        es: 'Quita una canción de tus favoritas',
    },
    'liked.remove.song': {
        pt: 'A música a remover',
        es: 'La canción que quitar',
    },
    lyrics: {
        pt: '📄 Mostra a letra da música atual ou de uma música escolhida.',
        es: '📄 Muestra la letra de la canción actual o de la que elijas.',
    },
    'lyrics.song': {
        pt: 'Nome da música, ou "Artista - Título" para achar melhor (opcional)',
        es: 'Nombre de la canción, o "Artista - Título" para mejores resultados (opcional)',
    },
    move: {
        pt: '🔀 Muda uma música de posição na fila.',
        es: '🔀 Cambia una canción de posición en la cola.',
    },
    'move.from': {
        pt: 'Posição atual (1 = a próxima)',
        es: 'Posición actual (1 = la siguiente)',
    },
    'move.to': {
        pt: 'Nova posição (1 = a próxima)',
        es: 'Nueva posición (1 = la siguiente)',
    },
    nowplaying: {
        pt: '🎵 Mostra o que está tocando agora',
        es: '🎵 Muestra lo que está sonando ahora',
    },
    pause: {
        pt: '⏸️ Pausa ou retoma a música.',
        es: '⏸️ Pausa o reanuda la música.',
    },
    play: {
        pt: 'Toca música do YouTube, do Spotify ou busca faixas',
        es: 'Reproduce música de YouTube, Spotify o busca canciones',
    },
    'play.query': {
        pt: 'Música, artista ou link. Ou digite: dj, artista <nome>, genero <nome>',
        es: 'Canción, artista o enlace. O escribe: dj, artista <nombre>, genero <nombre>',
    },
    'play.provider': {
        pt: 'Onde buscar (padrão: spotify)',
        es: 'Dónde buscar (predeterminado: spotify)',
    },
    'play.now': {
        pt: 'Toca na hora, pulando a música atual',
        es: 'Suena ya, saltando la canción actual',
    },
    queue: {
        pt: '📋 Mostra e gerencia a fila de músicas',
        es: '📋 Muestra y gestiona la cola de canciones',
    },
    'queue.action': {
        pt: 'O que fazer com a fila',
        es: 'Qué hacer con la cola',
    },
    portrait: {
        pt: '🖼️ Seu retrato musical: seus artistas e músicas dos últimos 30 dias',
        es: '🖼️ Tu retrato musical: tus artistas y canciones de los últimos 30 días',
    },
    recap: {
        pt: '📅 Resumo semanal do que este servidor ouviu',
        es: '📅 Resumen semanal de lo que escuchó este servidor',
    },
    'recap.channel': {
        pt: 'Posta o resumo num canal todo domingo às 18:00 UTC',
        es: 'Publica el resumen en un canal cada domingo a las 18:00 UTC',
    },
    'recap.channel.channel': {
        pt: 'Canal de texto para o resumo semanal',
        es: 'Canal de texto para el resumen semanal',
    },
    'recap.off': {
        pt: 'Para o resumo semanal',
        es: 'Detiene el resumen semanal',
    },
    'recap.preview': {
        pt: 'Prévia privada do resumo desta semana até agora',
        es: 'Avance privado del resumen de esta semana hasta ahora',
    },
    'recap.status': {
        pt: 'Mostra onde o resumo sai e quando é o próximo envio',
        es: 'Muestra dónde sale el resumen y cuándo es el próximo envío',
    },
    'recap.year': {
        pt: 'Prévia do ano musical deste servidor, postado em dezembro',
        es: 'Avance del año musical de este servidor, que se publica en diciembre',
    },
    remove: {
        pt: '❌ Remove uma música da fila pelo número.',
        es: '❌ Quita una canción de la cola por su número.',
    },
    'remove.position': {
        pt: 'Posição da música na fila (1 = a próxima)',
        es: 'Posición de la canción en la cola (1 = la siguiente)',
    },
    repeat: {
        pt: '🔁 Define o modo de repetição.',
        es: '🔁 Elige el modo de repetición.',
    },
    'repeat.mode': {
        pt: 'Tipo de repetição',
        es: 'Tipo de repetición',
    },
    search: {
        pt: 'Busca uma música e escolhe qual resultado tocar',
        es: 'Busca una canción y elige qué resultado reproducir',
    },
    'search.query': {
        pt: 'Digite o nome de uma música e escolha um dos resultados',
        es: 'Escribe el nombre de una canción y elige uno de los resultados',
    },
    shuffle: {
        pt: 'Embaralha a fila de músicas.',
        es: 'Mezcla la cola de canciones.',
    },
    'shuffle.random': {
        pt: 'Embaralha a fila ao acaso.',
        es: 'Mezcla la cola al azar.',
    },
    'shuffle.smart': {
        pt: 'Embaralhamento inteligente: alterna faixas agitadas e calmas e evita sequências da mesma pessoa.',
        es: 'Mezcla inteligente: alterna canciones movidas y tranquilas y evita rachas de una misma persona.',
    },
    skip: {
        pt: '⏭️ Pula a música atual.',
        es: '⏭️ Salta la canción actual.',
    },
    spotify: {
        pt: 'Conecte sua conta do Spotify para recomendações personalizadas',
        es: 'Conecta tu cuenta de Spotify para recomendaciones personalizadas',
    },
    'spotify.link': {
        pt: 'Pega um link para conectar sua conta do Spotify',
        es: 'Obtén un enlace para conectar tu cuenta de Spotify',
    },
    'spotify.unlink': {
        pt: 'Desconecta sua conta do Spotify',
        es: 'Desconecta tu cuenta de Spotify',
    },
    'spotify.status': {
        pt: 'Verifica se sua conta do Spotify está conectada',
        es: 'Comprueba si tu cuenta de Spotify está conectada',
    },
    taste: {
        pt: '🎧 Veja e ajuste o seu gosto musical, que guia o autoplay',
        es: '🎧 Mira y ajusta tu gusto musical, que guía el autoplay',
    },
    'taste.view': {
        pt: 'Mostra o seu gosto musical neste servidor (ou o de outra pessoa)',
        es: 'Muestra tu gusto musical en este servidor (o el de otra persona)',
    },
    'taste.view.member': {
        pt: 'De quem mostrar o gosto (padrão: você)',
        es: 'De quién mostrar el gusto (predeterminado: tú)',
    },
    'taste.server': {
        pt: 'Mostra o que este servidor mais escuta',
        es: 'Muestra lo que más se escucha en este servidor',
    },
    'taste.more': {
        pt: 'O autoplay traz mais desse artista quando você está na call',
        es: 'El autoplay trae más de este artista cuando estás en la llamada',
    },
    'taste.more.artist': {
        pt: 'Nome do artista',
        es: 'Nombre del artista',
    },
    'taste.less': {
        pt: 'O autoplay para de tocar esse artista pra você',
        es: 'El autoplay deja de poner este artista para ti',
    },
    'taste.less.artist': {
        pt: 'Nome do artista',
        es: 'Nombre del artista',
    },
    'taste.remove': {
        pt: 'Desfaz o mais ou o menos de um artista',
        es: 'Deshace el más o el menos de un artista',
    },
    'taste.remove.artist': {
        pt: 'Nome do artista',
        es: 'Nombre del artista',
    },
    stop: {
        pt: '⏹️ Para a reprodução e limpa a fila.',
        es: '⏹️ Detiene la reproducción y vacía la cola.',
    },
    voteskip: {
        pt: '🗳️ Vota para pular a música atual',
        es: '🗳️ Vota para saltar la canción actual',
    },
    volume: {
        pt: '🔊 Define ou mostra o volume.',
        es: '🔊 Ajusta o muestra el volumen.',
    },
    'volume.value': {
        pt: 'Volume (1 a 200)',
        es: 'Volumen (1 a 200)',
    },
}

export const CHOICE_NAMES: Readonly<Record<string, Translation>> = {
    'autoplay.mode.mode:similar': {
        pt: '🎵 Similar: músicas parecidas com a que está tocando',
        es: '🎵 Similar: música parecida a la que suena',
    },
    'autoplay.mode.mode:discover': {
        pt: '🔭 Descobrir: prioriza artistas novos',
        es: '🔭 Descubrir: prioriza artistas nuevos',
    },
    'autoplay.mode.mode:popular': {
        pt: '🔥 Popular: favorece suas faixas curtidas',
        es: '🔥 Popular: favorece tus canciones favoritas',
    },
    'queue.action:show': { pt: 'Mostrar fila', es: 'Mostrar cola' },
    'queue.action:smartshuffle': {
        pt: 'Embaralhamento inteligente',
        es: 'Mezcla inteligente',
    },
    'queue.action:rescue': { pt: 'Recuperar fila', es: 'Recuperar cola' },
    'repeat.mode:off': {
        pt: 'off: desliga',
        es: 'off: desactivar',
    },
    'repeat.mode:track': {
        pt: 'track: repete a música atual',
        es: 'track: repetir la canción actual',
    },
    'repeat.mode:queue': {
        pt: 'queue: repete a fila',
        es: 'queue: repetir la cola',
    },
    'repeat.mode:infinite': {
        pt: 'infinite: repete sem parar',
        es: 'infinite: repetir sin fin',
    },
}

/** Discord locale codes each translation fills. Spanish has two in Discord. */
function toLocalizations(t: Translation): Record<string, string> {
    return { 'pt-BR': t.pt, 'es-ES': t.es, 'es-419': t.es }
}

type ChoicePayload = {
    name: string
    value: string | number
    name_localizations?: Record<string, string> | null
}

type OptionPayload = {
    name: string
    description?: string
    description_localizations?: Record<string, string> | null
    choices?: ChoicePayload[]
    options?: OptionPayload[]
}

function localizeOptions(
    options: OptionPayload[] | undefined,
    parentPath: string,
): OptionPayload[] | undefined {
    if (!options) return options
    return options.map((option) => {
        const path = `${parentPath}.${option.name}`
        const description = COMMAND_DESCRIPTIONS[path]
        return {
            ...option,
            ...(description && {
                description_localizations: {
                    ...option.description_localizations,
                    ...toLocalizations(description),
                },
            }),
            ...(option.choices && {
                choices: option.choices.map((choice) => {
                    const name = CHOICE_NAMES[`${path}:${String(choice.value)}`]
                    return name
                        ? {
                              ...choice,
                              name_localizations: {
                                  ...choice.name_localizations,
                                  ...toLocalizations(name),
                              },
                          }
                        : choice
                }),
            }),
            ...(option.options && {
                options: localizeOptions(option.options, path),
            }),
        }
    })
}

/**
 * Add the Portuguese and Spanish picker text to one command's registration
 * payload. Commands without an entry pass through untouched, so this is safe
 * to run over every command, context menus included.
 */
export function localizeCommandPayload<T extends { name: string }>(
    payload: T,
): T {
    const command = payload as T & OptionPayload
    const description = COMMAND_DESCRIPTIONS[command.name]
    return {
        ...command,
        ...(description && {
            description_localizations: {
                ...command.description_localizations,
                ...toLocalizations(description),
            },
        }),
        ...(command.options && {
            options: localizeOptions(command.options, command.name),
        }),
    }
}

/**
 * A command's description in a bot language, for text the bot writes itself
 * (the /help list). Falls back to the English text the builder sets.
 */
export function commandDescriptionFor(
    name: string,
    englishDescription: string,
    language: string | undefined,
): string {
    const translation = COMMAND_DESCRIPTIONS[name]
    if (!translation) return englishDescription
    if (language === 'pt-BR') return translation.pt
    if (language === 'es') return translation.es
    return englishDescription
}
