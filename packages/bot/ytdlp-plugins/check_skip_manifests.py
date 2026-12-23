"""Checks the manifest-skipping plugin against the installed yt-dlp.

    python check_skip_manifests.py <plugin dir>

Reads the formats of made-up YouTube answers. Needs no network. CI runs it
inside the bot image.
"""

import sys

import yt_dlp
from yt_dlp.extractor.youtube import _video
from yt_dlp.globals import plugin_dirs
from yt_dlp.plugins import load_all_plugins

DIRECT_AUDIO = {
    'itag': 251,
    'url': 'https://media.example/audio',
    'mimeType': 'audio/webm; codecs="opus"',
    'bitrate': 128000,
    'audioQuality': 'AUDIO_QUALITY_MEDIUM',
}
VIDEO_ONLY = {
    'itag': 248,
    'url': 'https://media.example/video',
    'mimeType': 'video/webm; codecs="vp9"',
    'bitrate': 900000,
    'height': 1080,
}


def read_formats(live_status, *adaptive_formats):
    """Returns the format ids found and how many manifests were downloaded."""
    manifests = []

    def manifest(url, *_, **__):
        manifests.append(url)
        return [{'format_id': '234', 'url': 'https://media.example/234/itag/234/', 'vcodec': 'none'}], {}

    with yt_dlp.YoutubeDL({'quiet': True, 'no_warnings': True}) as ydl:
        ie = ydl.get_info_extractor('Youtube')
        ie._extract_m3u8_formats_and_subtitles = manifest
        response = {'streamingData': {
            'adaptiveFormats': [dict(entry) for entry in adaptive_formats],
            'hlsManifestUrl': 'https://media.example/index.m3u8',
            _video.STREAMING_DATA_CLIENT_NAME: 'visionos',
            _video.STREAMING_DATA_FETCH_GVS_PO_TOKEN: lambda **_: None,
            _video.STREAMING_DATA_IS_PREMIUM_SUBSCRIBER: False,
            _video.STREAMING_DATA_PLAYER_TOKEN_PROVIDED: False,
            _video.STREAMING_DATA_AVAILABLE_AT_TIMESTAMP: None,
        }}
        *formats, _ = ie._extract_formats_and_subtitles('video', [response], {}, live_status, 200)
    return [entry['format_id'] for entry in formats], len(manifests)


def expect(what, got, want):
    if got != want:
        sys.exit(f'FAILED {what}: got {got!r}, want {want!r}')
    print('ok', what)


if __name__ == '__main__':
    plugin_dirs.value = [sys.argv[1]]
    load_all_plugins()
    with_video = {**DIRECT_AUDIO, 'itag': 18, 'mimeType': 'video/mp4; codecs="avc1.42001E, mp4a.40.2"'}
    protected = {**DIRECT_AUDIO, 'drmFamilies': ['WIDEVINE']}
    expect('direct audio needs no manifest', read_formats('not_live', DIRECT_AUDIO), (['251'], 0))
    expect('no direct audio reads it', read_formats('not_live', VIDEO_ONLY), (['248', '234'], 1))
    expect('audio inside a video reads it', read_formats('not_live', with_video), (['18', '234'], 1))
    expect('protected audio reads it', read_formats('not_live', protected), (['251', '234'], 1))
    expect('a live stream reads it', read_formats('is_live', DIRECT_AUDIO), (['251', '234'], 1))
