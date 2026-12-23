"""Stops asking YouTube once one player client has given a direct audio file.

yt-dlp asks every client in its list, even after the first one answered. When
two clients offer the same format it keeps the first client's, so the answers
of the others were never played, but each start waited for their config, their
API call and a JavaScript challenge. In production that took about 1 s of a
2.5 s start. The other clients are still asked when the first one is refused,
has no direct audio, or the video is live.
"""

import functools

from yt_dlp.extractor.youtube import YoutubeIE
from yt_dlp.utils import ExtractorError

_NOT_WHOLE_FILE = ('drmFamilies', 'targetDurationSec')


def _is_direct_audio(stream):
    return bool(
        stream.get('url')
        and stream.get('mimeType', '').startswith('audio/')
        and stream.get('type') != 'FORMAT_STREAM_TYPE_OTF'
        and not any(stream.get(key) for key in _NOT_WHOLE_FILE))


def _is_enough(player_responses):
    if any((pr.get('videoDetails') or {}).get('isLive') for pr in player_responses):
        return False
    return any(
        _is_direct_audio(stream)
        for pr in player_responses
        for stream in (pr.get('streamingData') or {}).get('adaptiveFormats') or [])


def _first_client_with_audio(extract):
    @functools.wraps(extract)
    def wrapper(self, clients, *args, **kwargs):
        if len(clients) < 2:
            return extract(self, clients, *args, **kwargs)
        try:
            responses, player_urls = extract(self, clients[:1], *args, **kwargs)
        except ExtractorError:
            return extract(self, clients[1:], *args, **kwargs)
        if _is_enough(responses):
            return responses, player_urls
        try:
            more_responses, more_player_urls = extract(self, clients[1:], *args, **kwargs)
        except ExtractorError:
            return responses, player_urls
        return responses + more_responses, {**more_player_urls, **player_urls}

    return wrapper


YoutubeIE._extract_player_responses = _first_client_with_audio(
    YoutubeIE._extract_player_responses)
