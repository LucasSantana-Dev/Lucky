"""Checks the plugin that skips the video page against the installed yt-dlp.

    python check_skip_webpage.py <plugin dir>

Reads a made-up video from start to end, several times with the same cache.
Needs no network. CI runs it inside the bot image.
"""

import json
import pathlib
import sys
import tempfile
import time

import yt_dlp
from yt_dlp.globals import plugin_dirs
from yt_dlp.plugins import load_all_plugins
from yt_dlp.utils import ExtractorError

VIDEO_ID = 'aaaaaaaaaaa'
AUDIO = {
    'itag': 251,
    'url': 'https://media.example/audio',
    'mimeType': 'audio/webm; codecs="opus"',
    'bitrate': 128000,
}
VIDEO_ONLY = {**AUDIO, 'itag': 248, 'mimeType': 'video/webm; codecs="vp9"', 'height': 1080}


def answer(stream, **details):
    return {
        'videoDetails': {'videoId': VIDEO_ID, 'title': 'A song', 'lengthSeconds': '200', **details},
        'playabilityStatus': {'status': 'OK'},
        'streamingData': {'adaptiveFormats': [dict(stream)]},
    }


class Start:
    """One song start: what it downloaded and what it would play."""

    def __init__(self, folder, response, cookies=True, page_visitor='page-visitor', refused=None,
                 clients=('visionos', 'tv_samsung')):
        self.pages = 0
        self.visitors = []
        options = {
            'quiet': True,
            'no_warnings': True,
            'cachedir': str(folder),
            'extractor_args': {'youtube': {'player_client': list(clients)}},
        }
        if cookies:
            options['cookiefile'] = str(folder / 'cookies.txt')
        config = {'VISITOR_DATA': page_visitor, 'PLAYER_JS_URL': '/s/player/01234567/player_ias.vflset/en_US/base.js'}

        def page(*_, **__):
            self.pages += 1
            return f'<script>ytcfg.set({json.dumps(config)});</script>'

        def api(client, *_, visitor_data=None, **__):
            self.visitors.append(visitor_data)
            if visitor_data == refused:
                raise ExtractorError('refused', expected=True)
            return response

        with yt_dlp.YoutubeDL(options) as ydl:
            ie = ydl.get_info_extractor('Youtube')
            ie._download_webpage = page
            ie._download_ytcfg = lambda *_: config
            ie._extract_response = lambda **_: None
            ie._extract_player_response = api
            ie.fetch_po_token = lambda **_: None
            try:
                info = ydl.extract_info(f'https://www.youtube.com/watch?v={VIDEO_ID}', download=False)
                self.played = info['title'], info['duration'], info['format_id']
            except yt_dlp.utils.DownloadError:
                self.played = None


def expect(what, got, want):
    if got != want:
        sys.exit(f'FAILED {what}: got {got!r}, want {want!r}')
    print('ok', what)


if __name__ == '__main__':
    plugin_dirs.value = [sys.argv[1]]
    load_all_plugins()
    song = 'A song', 200, '251'
    folder = pathlib.Path(tempfile.mkdtemp())
    (folder / 'cookies.txt').write_text('# Netscape HTTP Cookie File\n')

    first = Start(folder, answer(AUDIO))
    expect('the first start reads the page', (first.pages, first.played), (1, song))
    second = Start(folder, answer(AUDIO))
    expect('the next one does not', (second.pages, second.played), (0, song))
    expect('it keeps the visitor id', second.visitors, ['page-visitor'])
    without = Start(folder, answer(AUDIO), cookies=False)
    expect('a start without cookies reads the page', (without.pages, without.played), (1, song))
    expect('no direct audio reads the page', Start(folder, answer(VIDEO_ONLY)).pages, 1)
    expect('a live stream reads the page', Start(folder, answer(AUDIO, isLive=True)).pages, 1)
    expect('a client that needs the player script reads the page',
           Start(folder, answer(AUDIO), clients=['tv_samsung']).pages, 1)
    refused = Start(folder, answer(AUDIO), page_visitor='new-visitor', refused='page-visitor')
    expect('a refused visitor id reads the page', (refused.pages, refused.played), (1, song))
    renewed = Start(folder, answer(AUDIO))
    expect('and renews the visitor id', (renewed.pages, renewed.visitors), (0, ['new-visitor']))
    now = time.time()
    time.time = lambda: now + 7 * 60 * 60
    expect('an old visitor id reads the page', Start(folder, answer(AUDIO)).pages, 1)
