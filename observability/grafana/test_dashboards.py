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
