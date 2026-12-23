"""Keeps YouTube's processed player script between yt-dlp runs.

Every song starts a new yt-dlp process, and each one downloaded YouTube's
player script (about 2.5 MB) and parsed all of it to solve the same
challenge. In production that step took about 2 s of a 4.4 s start. yt-dlp can
store the processed script, but ships with it off because nothing removes the
scripts of old players. This turns it on and removes them here.

Any failure leaves yt-dlp as it ships: slower, but working.
"""

import contextlib
import functools
import os

from yt_dlp.extractor.youtube import YoutubeIE
from yt_dlp.extractor.youtube.jsc._builtin.ejs import EJSBaseJCP

# YouTube serves a few player variants at a time and replaces them every few
# days. Each stored script takes about 2.5 MB.
MAX_STORED_PLAYERS = 6

_SECTION = EJSBaseJCP._CACHE_SECTION


def _player_file(cache, player_url):
    return cache._get_cache_fn(_SECTION, f'player:{player_url}', 'json')


def _last_used(path):
    try:
        return os.path.getmtime(path)
    except OSError:
        return 0


def _remove_old_players(cache):
    directory, name = os.path.split(_player_file(cache, ''))
    prefix = name.removesuffix('.json')
    with contextlib.suppress(OSError):
        players = [
            os.path.join(directory, entry)
            for entry in os.listdir(directory)
            if entry.startswith(prefix) and entry.endswith('.json')
        ]
        for path in sorted(players, key=_last_used, reverse=True)[MAX_STORED_PLAYERS:]:
            with contextlib.suppress(OSError):
                os.remove(path)


def _solve_with_stored_player(solve):
    @functools.wraps(solve)
    def wrapper(self, /, requests):
        cache = self.ie.cache
        files = {_player_file(cache, request.input.player_url) for request in requests}
        solved = failed = False
        try:
            for response in solve(self, requests):
                failed = failed or bool(response.error)
                yield response
            solved = not failed
        finally:
            # A player in use counts as recent; one that failed is not kept, so
            # the next song reads it from YouTube again.
            for path in files:
                with contextlib.suppress(OSError):
                    os.utime(path) if solved else os.remove(path)
            _remove_old_players(cache)

    return wrapper


def _keep_signature_timestamp(access):
    # The other reason yt-dlp downloads the player script on every run.
    @functools.wraps(access)
    def wrapper(self, *args, use_disk_cache=False):
        return access(self, *args, use_disk_cache=use_disk_cache or 'sts' in args)

    return wrapper


if not EJSBaseJCP._ENABLE_PREPROCESSED_PLAYER_CACHE:
    EJSBaseJCP._real_bulk_solve = _solve_with_stored_player(EJSBaseJCP._real_bulk_solve)
    YoutubeIE._load_player_data_from_cache = _keep_signature_timestamp(
        YoutubeIE._load_player_data_from_cache)
    YoutubeIE._store_player_data_to_cache = _keep_signature_timestamp(
        YoutubeIE._store_player_data_to_cache)
    EJSBaseJCP._ENABLE_PREPROCESSED_PLAYER_CACHE = True
