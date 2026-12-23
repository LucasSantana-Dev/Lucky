"""Checks the first-client plugin against the installed yt-dlp.

    python check_first_client.py <plugin dir>

Answers yt-dlp's client requests with made-up data. Needs no network. CI runs
it inside the bot image.
"""

import sys
import types

import yt_dlp
from yt_dlp.globals import plugin_dirs
from yt_dlp.plugins import load_all_plugins
from yt_dlp.utils import ExtractorError

VIDEO_ID = 'aaaaaaaaaaa'
CLIENTS = ['visionos', 'tv_samsung']
AUDIO = {'itag': 251, 'url': 'https://media.example/audio', 'mimeType': 'audio/webm; codecs="opus"'}
YTCFG = {'PLAYER_JS_URL': '/s/player/01234567/player_ias.vflset/en_US/base.js'}


def answer(*streams, video_id=VIDEO_ID, **details):
    return {
        'videoDetails': {'videoId': video_id, **details},
        'playabilityStatus': {'status': 'OK'},
        'streamingData': {'adaptiveFormats': [dict(stream) for stream in streams]},
    }


def ask(answers):
    """Returns the clients yt-dlp asked and the clients whose streams it got."""
    asked = []

    def api(client, *_, **__):
        asked.append(client)
        # yt-dlp adds one more client by itself for live streams.
        response = answers.get(client, answers['tv_samsung'])
        if response is None:
            raise ExtractorError('refused', expected=True)
        return response

    with yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True}) as ydl:
        ie = ydl.get_info_extractor('Youtube')
        ie._jsc_director = types.SimpleNamespace(providers={})
        ie._extract_player_response = api
        ie._download_ytcfg = lambda *_: YTCFG
        ie.fetch_po_token = lambda **_: None
        try:
            responses, _ = ie._extract_player_responses(list(CLIENTS), VIDEO_ID, None, 'web', YTCFG, False)
        except ExtractorError:
            return asked, 'error'
    return asked, sum(bool(r['streamingData']['adaptiveFormats']) for r in responses)


def expect(what, got, want):
    if got != want:
        sys.exit(f'FAILED {what}: got {got!r}, want {want!r}')
    print('ok', what)


if __name__ == '__main__':
    plugin_dirs.value = [sys.argv[1]]
    load_all_plugins()
    good = answer(AUDIO)

    def first(response, second=good):
        return ask({'visionos': response, 'tv_samsung': second})

    expect('audio from the first client is enough', first(good), (['visionos'], 1))
    expect('no streams asks the next client', first(answer()), (CLIENTS, 1))
    expect('a refused first client asks the next one', first(None), (CLIENTS, 1))
    expect('the first answer survives a refused second client',
           first(answer({**AUDIO, 'mimeType': 'video/webm'}), None), (CLIENTS, 1))
    expect('all clients refused is an error', first(None, None), (CLIENTS, 'error'))
    for what, response in {
        'an answer for another video': answer(AUDIO, video_id='bbbbbbbbbbb'),
        'a live stream': answer(AUDIO, isLive=True),
        'video only': answer({**AUDIO, 'mimeType': 'video/webm; codecs="vp9"'}),
        'protected audio': answer({**AUDIO, 'drmFamilies': ['WIDEVINE']}),
        'audio in live pieces': answer({**AUDIO, 'targetDurationSec': 5}),
        'audio in pieces': answer({**AUDIO, 'type': 'FORMAT_STREAM_TYPE_OTF'}),
        'audio without an address': answer({**AUDIO, 'url': None}),
    }.items():
        expect(f'{what} asks the next client', 'tv_samsung' in first(response)[0], True)
