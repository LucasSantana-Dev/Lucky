import re
import unittest
import build_dashboards as boards


class DashboardTests(unittest.TestCase):
    def test_bot_selectors(self):
        for build in (boards.inicio, boards.negocio, boards.erros, boards.logs):
            board = build().json()
            expressions = [t["expr"] for p in board["panels"] for t in p.get("targets", [])
                           if t["datasource"] == boards.L and 'container_name="lucky-backend"' not in t["expr"]]
            self.assertTrue(expressions)
            for expr in expressions:
                pattern = re.search(r'container_name=~"([^"]+)"', expr)[1]
                if pattern == "$servico":
                    service = next(v for v in board["templating"]["list"] if v["name"] == "servico")
                    self.assertIn("bot : " + boards.BOT, service["query"])
                    pattern = service["allValue"]
                for name in ("lucky-bot", "lucky-bot-1", "lucky-bot-12"):
                    self.assertIsNotNone(re.fullmatch(pattern, name))
                for name in ("lucky-bot-old", "lucky-bot-1-test", "other-lucky-bot", "lucky-backend-1"):
                    self.assertIsNone(re.fullmatch(pattern, name))

    def test_final_session_cause(self):
        panel = next(p for p in boards.produto().json()["panels"] if p["id"] == 15)
        query = panel["targets"][0]["rawSql"]
        self.assertIn("kind = 'session_ended'", query)
        self.assertIn("split_part(reason", query)
        self.assertIn(boards.EXCL, query)
        self.assertNotIn("sessionEndKey", query)

    def test_play_requests(self):
        panels = {p["id"]: p for p in boards.sistema().json()["panels"]}
        self.assertEqual(panels[23]["title"], "Sonda: tempo por etapa")
        metric = "lucky_bot_play_request"
        for number, label, query in (
            (25, "path", f"histogram_quantile(0.95, sum by (le, path) (rate({metric}_start_seconds_bucket[15m])))"),
            (26, "stage", f"sum by (stage) (increase({metric}_events_total[15m]))"),
        ):
            panel = panels[number]
            target, = panel["targets"]
            self.assertEqual(target["expr"], query)
            self.assertEqual(target["legendFormat"], "{{" + label + "}}")
            self.assertEqual(panel["fieldConfig"]["defaults"]["custom"]["stacking"]["mode"], "none")
        self.assertEqual(panels[25]["fieldConfig"]["defaults"]["unit"], "s")
        self.assertIn("fila", panels[25]["description"])
        self.assertIn("accepted", panels[26]["description"])
        bridge = next(p for p in boards.erros().json()["panels"] if p["id"] == 15)
        self.assertIn("bridge", bridge["title"])
        self.assertIn("bridge_total", bridge["targets"][0]["expr"])

    def test_business(self):
        panels = {p["id"]: p for p in boards.negocio().json()["panels"]}
        for number in (23, 24):
            sql = panels[number]["targets"][0]["rawSql"]
            self.assertIn(boards.EXCL, sql)
            self.assertIn('"isRejected" IS NOT TRUE', sql)
            self.assertIn('"isAccepted" IS NOT TRUE', sql)
        self.assertIn("27/12/2026", panels[9]["description"])
        self.assertIn("8 dias completos", panels[5]["description"])


if __name__ == "__main__":
    unittest.main()
