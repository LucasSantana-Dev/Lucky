"""Facebook Page cover (1640x624). Facebook overlaps the profile photo on the
bottom centre (desktop) and bottom left (mobile), so all copy sits in the top
62% and the mark is left out: the profile photo already carries the cat."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from banners import page, wordmark, CREAM, PURPLE, INK, VERMILION, FONT_GUARD
from palette import GOLD

W, H = 1640, 624
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "social", "facebook-cover.html")

body = f'''
<div style="position:absolute;left:0;top:{H*0.70}px;width:{W}px;height:{H*0.30}px;background:{PURPLE}"></div>
<div style="position:absolute;left:0;top:{H*0.70-10}px;width:{W}px;height:10px;background:{GOLD}"></div>
<div style="position:absolute;left:0;top:{H*0.07}px;width:{W}px;height:{H*0.58}px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center">
  <div class=dela style="font-size:22px;color:{VERMILION};letter-spacing:.06em">BOT DE MÚSICA PRO DISCORD · GRÁTIS</div>
  <div style="display:flex;align-items:center;gap:26px;margin:18px 0 14px">
    {wordmark(150, INK)}
    <div class=dela style="writing-mode:vertical-rl;font-size:34px;color:{PURPLE};letter-spacing:.08em">ラッキー</div>
  </div>
  <div class=body style="font-size:30px;color:{INK}">Música sem pausa na call. O autoplay aprende o gosto do servidor.</div>
</div>'''
open(OUT, "w").write(page(W, H, CREAM, body).replace("</body>", FONT_GUARD + "</body>"))
