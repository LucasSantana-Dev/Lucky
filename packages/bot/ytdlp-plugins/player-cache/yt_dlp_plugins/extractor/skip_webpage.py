"""Skips YouTube's video page when the player API alone gives the audio.

yt-dlp downloads the whole video page (about 0.75 s of a start in production)
before asking for the streams. For the clients that need no player script, the
only thing it takes from there is the visitor id. This keeps that id between
runs that use the same cookies file, and asks the player API first. When that
does not give a direct audio file, yt-dlp runs as it ships and the id is
renewed.
"""

import functools
import time

from yt_dlp.extractor.youtube import YoutubeIE
from yt_dlp.utils import ExtractorError

from .first_client import is_enough

MAX_AGE_SECONDS = 6 * 60 * 60
_SECTION = 'youtube-visitor'


def _load_visitor(self):
    saved = self.cache.load(_SECTION, 'cookies')
    if not isinstance(saved, dict) or time.time() - saved.get('at', 0) > MAX_AGE_SECONDS:
        return None
    return saved.get('id')


def _ask_without_page(self, url, smuggled_data, webpage_client, video_id):
    visitor = _load_visitor(self)
    client = self._get_requested_clients(url, smuggled_data, False)[0]
    if not visitor or self._get_default_ytcfg(client)['REQUIRE_JS_PLAYER']:
        return None
    ytcfg = {**self._get_default_ytcfg(webpage_client), 'VISITOR_DATA': visitor}
    try:
        responses, player_urls = self._extract_player_responses(
            [client], video_id, None, webpage_client, ytcfg, False)
    except ExtractorError:
        return None
    return (None, ytcfg, None, False, responses, player_urls) if is_enough(responses) else None


def _page_only_when_needed(extract):
    @functools.wraps(extract)
    def wrapper(self, url, smuggled_data, webpage_url, webpage_client, video_id):
        if not self.get_param('cookiefile'):
            return extract(self, url, smuggled_data, webpage_url, webpage_client, video_id)
        answer = _ask_without_page(self, url, smuggled_data, webpage_client, video_id)
        if answer:
            return answer
        answer = extract(self, url, smuggled_data, webpage_url, webpage_client, video_id)
        self.cache.store(_SECTION, 'cookies', {
            'id': self._extract_visitor_data(answer[1]), 'at': time.time()})
        return answer

    return wrapper


YoutubeIE._initial_extract = _page_only_when_needed(YoutubeIE._initial_extract)
