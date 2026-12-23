"""Skips YouTube's stream manifests when a direct audio file is available.

The bot plays the best direct audio file (format 251 in every logged start),
but yt-dlp also downloads the HLS or DASH manifest before choosing. In
production that took about 0.45 s of a 4.5 s start. Manifests are still read for
live streams and for videos with no direct audio.
"""

import functools

from yt_dlp.extractor.youtube import YoutubeIE

_MANIFESTS = ('hlsManifestUrl', 'dashManifestUrl')
_LIVE = ('is_live', 'post_live')


def _without_manifests(player_response):
    streaming = player_response.get('streamingData')
    if not streaming:
        return player_response
    streaming = {key: value for key, value in streaming.items() if key not in _MANIFESTS}
    return {**player_response, 'streamingData': streaming}


def _is_direct_audio(entry):
    return (
        entry.get('vcodec') == 'none'
        and entry.get('acodec') not in (None, 'none')
        and not entry.get('has_drm'))


def _direct_audio_first(extract):
    @functools.wraps(extract)
    def wrapper(self, video_id, player_responses, player_url_map, live_status, duration):
        def read(responses):
            return extract(self, video_id, responses, player_url_map, live_status, duration)

        if live_status not in _LIVE:
            *formats, subtitles = read([_without_manifests(pr) for pr in player_responses])
            if any(map(_is_direct_audio, formats)):
                return [*formats, subtitles]
        return read(player_responses)

    return wrapper


YoutubeIE._extract_formats_and_subtitles = _direct_audio_first(
    YoutubeIE._extract_formats_and_subtitles)
