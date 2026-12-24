"""Checks the player-cache plugin against the installed yt-dlp.

    python check_player_cache.py <plugin dir> [<node path>]

Solves a small fake player the way a song start does, one new yt-dlp each time.
Needs no network. CI runs it inside the bot image.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile

PLAYER_URL = 'https://www.youtube.com/s/player/{:08x}/player_ias.vflset/en_US/base.js'

# The shape yt-dlp's solver looks for: a URL class and a function that sets
# "alr" to "yes". This one reverses `n` and drops the signature's first letter.
PLAYER = '''var _yt_player={};(function(g){var window=this;
g.U=function(){this.m={}};
g.U.prototype.set=function(k,v){this.m[k]=v};
g.U.prototype.get=function(k){return this.m[k]};
g.U.prototype.clone=function(){return this};
g.U.prototype.run=function(){if(this.m.n)this.m.n=this.m.n.split("").reverse().join("")};
g.make=function(u,p,s){var o=new g.U(u);o.set("alr","yes");
if(s)o.set(p,encodeURIComponent(decodeURIComponent(s).slice(1)));return o};
g.config={signatureTimestamp:20000};
})(_yt_player);
'''
BROKEN_PLAYER = PLAYER.replace('"alr"', '"other"')


def solve(plugin_dir, node, cache_dir, player_number, player):
    """One song start. Runs in its own process, like yt-dlp does."""
    import yt_dlp
    from yt_dlp.extractor.youtube.jsc._director import initialize_jsc_director
    from yt_dlp.extractor.youtube.jsc.provider import (
        JsChallengeRequest,
        JsChallengeType,
        NChallengeInput,
        SigChallengeInput,
    )
    from yt_dlp.globals import plugin_dirs
    from yt_dlp.plugins import load_all_plugins

    plugin_dirs.value = [plugin_dir]
    load_all_plugins()
    options = yt_dlp.parse_options(
        ['--quiet', '--no-warnings', '--cache-dir', cache_dir, '--js-runtimes', f'node:{node}']).ydl_opts
    url = PLAYER_URL.format(player_number)
    downloads = []
    with yt_dlp.YoutubeDL(options) as ydl:
        ie = ydl.get_info_extractor('Youtube')
        ie._download_webpage = lambda *_, **__: downloads.append(url) or player
        director = initialize_jsc_director(ie)
        timestamp = ie._extract_signature_timestamp('video', url)
        solved = director.bulk_solve([
            JsChallengeRequest(JsChallengeType.N, NChallengeInput(url, ['abc'])),
            JsChallengeRequest(JsChallengeType.SIG, SigChallengeInput(url, ['ABC'])),
        ])
    print(json.dumps({
        'timestamp': timestamp,
        'downloads': len(downloads),
        'results': [response.output.results for _, response in solved],
    }))


def main(plugin_dir, node):
    cache_dir = tempfile.mkdtemp(prefix='player-cache-check-')
    players_dir = os.path.join(cache_dir, 'challenge-solver')

    def start(player_number=1, player=PLAYER):
        output = subprocess.run(
            [sys.executable, __file__, '--solve', plugin_dir, node, cache_dir, str(player_number), player],
            check=True, stdout=subprocess.PIPE, text=True).stdout
        return json.loads(output)

    def expect(what, got, want):
        if got != want:
            sys.exit(f'FAILED {what}: got {got!r}, want {want!r}')
        print('ok', what)

    answers = {'timestamp': 20000, 'results': [{'abc': 'cba'}, {'ABC': 'BC'}]}
    try:
        expect('first song reads the player', start(), {**answers, 'downloads': 1})
        expect('second song reuses it', start(), {**answers, 'downloads': 0})

        start(2, BROKEN_PLAYER)
        expect('a player that fails is not kept', len(os.listdir(players_dir)), 1)

        for number in range(3, 10):
            start(number)
        expect('old players are removed', len(os.listdir(players_dir)), 6)
        # 4 to 9 are left. Playing 4 again makes 5 the next one to go.
        start(4)
        start(10)
        expect('a player still in use stays', start(4)['downloads'], 0)
        expect('the one unused for longest went', start(5)['downloads'], 1)
    finally:
        shutil.rmtree(cache_dir)


if __name__ == '__main__':
    if sys.argv[1] == '--solve':
        plugin_dir, node, cache_dir, number, player = sys.argv[2:]
        solve(plugin_dir, node, cache_dir, int(number), player)
    else:
        main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else shutil.which('node'))
