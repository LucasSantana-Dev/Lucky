import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from banners import page, mark, wordmark, CREAM, PURPLE, INK, VERMILION, FONT_GUARD
W, H = 1640, 624
s = H / 640
body = mark(W/2 - 330*s, H/2 + 18*s, 400*s) + f'''
<div style="position:absolute;left:{W/2-80*s}px;top:0;height:{H}px;display:flex;flex-direction:column;justify-content:center">
  <div class=dela style="font-size:{17*s}px;color:{VERMILION}">BOT DE MÚSICA PRO DISCORD · GRÁTIS</div>
  <div style="margin:{22*s}px 0 {6*s}px -{6*s}px">{wordmark(132*s, INK)}</div>
  <div class=dela style="font-size:{30*s}px;color:{PURPLE};letter-spacing:.32em;margin-bottom:{24*s}px">ラッキー</div>
  <div class=body style="font-size:{26*s}px;line-height:1.4;max-width:{560*s}px">Música sem pausa na call. O autoplay aprende o gosto do servidor.</div>
  <div class=dela style="font-size:{15*s}px;color:{PURPLE};margin-top:{26*s}px">LUCKY.LUCASSANTANA.TECH</div>
</div>'''
open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "social", "facebook-cover.html"),"w").write(page(W, H, CREAM, body).replace("</body>", FONT_GUARD + "</body>"))
