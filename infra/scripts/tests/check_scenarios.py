#!/usr/bin/env python3
"""Проверки выкладки и отката в несколько шагов: обрыв, повтор, откат, следующая версия. Запуск из корня проекта (Linux):

python3 infra/scripts/tests/check_scenarios.py [путь_к_копии_репозитория]

Папка и заглушки — из check_release.py; каждый шаг запускает настоящие скрипты в одной и той же папке.
Сценарии 1–8 пришли из независимой проверки 28.12.2026. Красный тест — повод разобрать сценарий:
если изменился формат состояния, обновите подготовку, но не подгоняйте ожидание под ошибку.
"""
import os
import re
import runpy
import subprocess
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
HARNESS = ROOT / "infra/scripts/tests/check_release.py"
with patch.object(sys, "argv", [str(HARNESS), str(ROOT)]):
    QA = runpy.run_path(str(HARNESS))
EXECUTE = subprocess.run


class Sandbox:
    """Работа с одной и той же тестовой папкой на нескольких шагах."""

    def __init__(self, cwd, env):
        self.w = Path(cwd)
        self.env = env
        self.s = self.w / "infra/.deploy-state"
        self.events = self.w / "events"
        if not (self.w / "bin/docker").is_file() or env["W"] != str(self.w):
            raise RuntimeError("Нужны штатные тестовые заглушки проекта")
        if env["PATH"].split(os.pathsep)[0] != str(self.w / "bin"):
            raise RuntimeError("Неверная папка тестовых команд")
        if "POSTGRES_USER=qa" not in (self.w / "infra/scripts/lib-env.sh").read_text():
            raise RuntimeError("Нет тестовых настроек")

    def run(self, case, operation="deploy", *args):
        self.events.write_text("")
        r = EXECUTE(["/bin/bash", f"infra/scripts/{operation}.sh", *args], cwd=self.w,
                    env=dict(self.env, CASE=case), stdin=subprocess.DEVNULL,
                    capture_output=True, text=True, timeout=60)
        return r.returncode, r.stdout + r.stderr, self.events.read_text()

    def update(self, *services):
        for service in services:
            (self.s / service).write_text("old\n")

    def label(self):
        return (self.s / "pending").read_text().strip()

    def newest(self):
        return max(f.name for f in (self.s / "versions").glob("before-*") if "." not in f.name)

    def age(self, name, seconds):
        path = self.s / name
        text, changes = re.subn(r"^TIME=\d+$", f"TIME={int(time.time()) - seconds}",
                                path.read_text(), flags=re.M)
        if changes != 1:
            raise RuntimeError("Изменился формат времени в " + name)
        path.write_text(text)


def fixture(func, case="newstorefront", phase="deploy"):
    # Получаем готовую временную папку прямо перед первым вызовом скрипта.
    # Файлы скриптов, которые проверяем, остаются в исходном виде.
    class Done(Exception):
        pass
    def intercept(command, **kw):
        func(Sandbox(kw["cwd"], kw["env"]))
        raise Done
    with patch.object(subprocess, "run", intercept):
        try:
            QA["one"](case, phase)
        except Done:
            return
    raise RuntimeError("Изменился формат штатного теста")


class Deployment(unittest.TestCase):
    def interrupted(self, d):
        d.update("backend")
        rc, out, events = d.run("badcaddy")
        self.assertNotEqual(rc, 0, out)
        self.assertIn("db:migrate", events)
        self.assertNotIn("up -d --no-build postgres redis backend", events)
        d.age("backup", 27 * 60)
        if (d.s / "checked").exists():
            d.age("checked", 27 * 60)
            if "DB_CHANGES=" in (d.s / "checked").read_text():
                self.assertIn("DB_CHANGES=1", (d.s / "checked").read_text())

    def test_01_order_before_resuming(self):
        """После проверки прошли 27 минут. В бэкапе 9 заказов, в магазине уже 10."""
        def scenario(d):
            self.interrupted(d)
            rc, out, events = d.run("neworder")
            start = events.find("up -d --no-build postgres redis backend")
            if rc == 0 or start >= 0:
                self.assertTrue("backup pre-deploy" in (events[:start] if start >= 0 else events),
                              "Запуск после перерыва без нового бэкапа. " + out)
        fixture(scenario)

    def test_02_new_release_after_rollback(self):
        """Следующая версия после отката должна получить свой бэкап."""
        def scenario(d):
            d.update("storefront")
            rc, out, _ = d.run("closed")
            self.assertNotEqual(rc, 0, out)
            rc, out, _ = d.run("ok", "rollback")
            self.assertEqual(rc, 0, out)
            rc, out, events = d.run("newstorefront")
            self.assertEqual(rc, 0, out)
            self.assertTrue("backup pre-deploy" in events, "Старая копия использована повторно. " + out)
        fixture(scenario)

    def test_03_changed_database(self):
        """После проверки изменился список миграций Medusa. Старое подтверждение устарело."""
        def scenario(d):
            self.interrupted(d)
            # Штатный rbtrial выдаёт дополнительную миграцию в рабочей БД.
            rc, out, events = d.run("rbtrial")
            if rc == 0 or "up -d --no-build postgres redis backend" in events:
                self.assertTrue("db:migrate" in events, "Проверка на новой структуре пропущена. " + out)
        fixture(scenario)

    def test_04_incomplete_release(self):
        """Запущена новая Medusa, витрина старая. Потеряна резервная метка старой Medusa."""
        def scenario(d):
            d.update("backend", "storefront")
            rc, out, _ = d.run("nobuildstorefront")
            self.assertNotEqual(rc, 0, out)
            self.assertEqual((d.w / "run/backend").read_text().strip(), QA["D"])
            self.assertEqual((d.w / "run/storefront").read_text().strip(), QA["A"])
            prior = d.label()
            (d.w / "img" / ("lflame-backend_" + prior)).unlink()
            rc, out, events = d.run("ok")
            for f in (d.s / "versions").glob("before-*"):
                if "." not in f.name and f.name != prior:
                    self.assertFalse("IMAGE_backend=" + QA["D"] in f.read_text(),
                                     "Частично обновлённый комплект записан как рабочий. " + out)
            if rc == 0 or "up -d --no-build storefront" in events:
                kept = d.w / "img" / ("lflame-backend_" + prior)
                self.assertTrue(kept.exists() and kept.read_text().strip() == QA["A"],
                                "Обновление продолжилось без восстановления исходной версии. " + out)
        fixture(scenario)

    def test_05_unavailable_site(self):
        """Сервисы работают внутри Docker, но Caddy не отдаёт сайт до и после отката."""
        def scenario(d):
            d.update("storefront")
            rc, out, events = d.run("closed")
            self.assertNotEqual(rc, 0, out)
            self.assertIn("https://qa", events)
            rc, out, events = d.run("closed", "rollback")
            self.assertNotEqual(rc, 0, "Откат сообщил об успехе при недоступном сайте. " + out)
            self.assertNotIn("DONE=1", (d.s / "checked").read_text())
        fixture(scenario)

    def test_06_cms_only_migration(self):
        """Изменился список миграций CMS. Medusa прежняя. Пробный запуск CMS не проходит."""
        def scenario(d):
            saved = d.s / "versions" / (QA["LABEL"] + ".payload")
            self.assertIn("mig|cms", saved.read_text())
            saved.write_text(saved.read_text().replace("mig|cms", "mig|oldercms"))
            rc, out, events = d.run("cmsfail", "rollback")
            self.assertFalse("up -d --no-build" in events, "Началось переключение без проверки CMS. " + out)
            self.assertNotEqual(rc, 0, out)
        fixture(scenario, "rbsame", "rollback")

    def test_07_no_silent_fallback(self):
        """При незавершённой выкладке резервная метка неполная. Есть ещё более старая версия."""
        def scenario(d):
            for service in QA["SERVICES"]:
                QA["put"](d.w, "lflame-" + service + ":" + QA["LABEL"], QA["B"])
            d.update("storefront")
            rc, out, _ = d.run("closed")
            self.assertNotEqual(rc, 0, out)
            prior = d.label()
            (d.w / "img" / ("lflame-storefront_" + prior)).unlink()
            rc, out, events = d.run("ok", "rollback")
            self.assertFalse("docker tag " + QA["B"] + " lflame-" in events,
                             "Без предупреждения выбрана более старая версия. " + out)
            if rc == 0:
                self.assertEqual((d.w / "run/storefront").read_text().strip(), QA["A"])
        fixture(scenario)

    def test_08_new_script_not_in_log(self):
        """В журнале нет строки о новом скрипте, в таблице выполненных скриптов она есть."""
        def scenario(d):
            d.update("backend")
            m = d.w / "apps/backend/src/migration-scripts/unapproved-fixture.ts"
            m.write_text("export default async function noop() {}\n")
            fake = d.w / "bin/docker"
            old = "echo 'mig|two';"
            self.assertIn(old, fake.read_text())
            fake.write_text(fake.read_text().replace(old, old + " echo 'mig|script|unapproved-fixture.js';"))
            rc, out, events = d.run("ok")
            self.assertFalse("up -d --no-build postgres redis backend" in events,
                             "Несогласованный скрипт не остановил обновление. " + out)
            self.assertNotEqual(rc, 0, out)
        fixture(scenario)

    def test_09_deploy_after_broken_rollback(self):
        """Откат оборвался: часть сервисов прежняя, часть новая. Следующая выкладка не должна записать эту смесь."""
        def scenario(d):
            d.update("storefront")
            rc, out, _ = d.run("ok")
            self.assertEqual(rc, 0, out)
            prior = d.newest()
            rc, out, _ = d.run("cut", "rollback")
            self.assertNotEqual(rc, 0, out)
            self.assertEqual(d.label(), prior)
            rc, out, _ = d.run("newstorefront")
            self.assertEqual(rc, 0, out)
            self.assertEqual(d.newest(), prior, "Смесь двух версий записана как рабочая. " + out)
        fixture(scenario)

    def test_10_lost_rows_stay_lost(self):
        """Первая попытка потеряла оплаты. Повтор не должен принять новое число строк за исходное."""
        def scenario(d):
            d.update("storefront")
            for _ in range(2):
                rc, out, _ = d.run("lostpayments")
                self.assertNotEqual(rc, 0, out)
                self.assertIn("стало меньше записей", out)
        fixture(scenario)

    def test_11_damaged_newest_version(self):
        """Выкладка закончена, но образ Medusa последней прежней версии удалён. Есть более старая."""
        def scenario(d):
            d.update("storefront")
            rc, out, _ = d.run("ok")
            self.assertEqual(rc, 0, out)
            (d.w / "img" / ("lflame-backend_" + d.newest())).unlink()
            rc, out, events = d.run("ok", "rollback")
            self.assertNotEqual(rc, 0, out)
            self.assertIn("повреждена", out)
            self.assertNotIn(" up -d", events)
            rc, out, _ = d.run("ok", "rollback", QA["LABEL"])
            self.assertEqual(rc, 0, "Более старая версия по метке должна вернуться. " + out)
        fixture(scenario)

    def test_12_cms_checked_once(self):
        """База CMS менялась, прежняя CMS проверяется на копии. Проверенную при выкладке второй раз не проверяют."""
        def scenario(d):
            saved = d.s / "versions" / (QA["LABEL"] + ".payload")
            now = saved.read_text()
            saved.write_text(now.replace("mig|cms", "mig|oldercms"))
            verified = d.verified
            if verified:
                with (d.s / "versions" / QA["LABEL"]).open("a") as f:
                    f.write("CMS_OK=" + QA["sha"](now)[:16] + "\n")
            rc, out, events = d.run("rbsame", "rollback")
            self.assertEqual(rc, 0, out)
            self.assertEqual("docker run -d" in events, not verified, out)
            self.assertNotIn("db:migrate", events)
            self.assertEqual(" dropdb " in events, not verified, "Копия базы не удалена")
        for Sandbox.verified in (False, True):
            fixture(scenario, "rbsame", "rollback")

    def test_13_interrupted_save(self):
        """Сохранение версии оборвали на середине. Это не повреждённая версия, а несостоявшаяся."""
        def scenario(d):
            label = "before-20991231-235959-aaaaaaaaaaaa"
            (d.s / "versions" / (label + ".new")).write_text("TIME=1\n")
            QA["put"](d.w, "lflame-backend:" + label, QA["A"])
            d.update("storefront")
            rc, out, _ = d.run("ok")
            self.assertEqual(rc, 0, out)
            self.assertFalse((d.w / "img" / ("lflame-backend_" + label)).exists(), "Остатки не убраны")
            rc, out, _ = d.run("ok", "rollback")
            self.assertEqual(rc, 0, out)
        fixture(scenario)

    def test_14_rollback_resumed(self):
        """Откат оборвался и продолжен. Отвергнутой остаётся та версия, от которой отказались."""
        def scenario(d):
            d.update("storefront")
            rc, out, _ = d.run("ok")
            self.assertEqual(rc, 0, out)
            (d.s / "deployed").write_text("c" * 40 + "\n")
            rc, out, _ = d.run("cut", "rollback")
            self.assertNotEqual(rc, 0, out)
            rc, out, _ = d.run("ok", "rollback")
            self.assertEqual(rc, 0, out)
            self.assertEqual((d.s / "rolledback").read_text().strip(), "c" * 40)
            self.assertFalse((d.s / "pending").exists() or (d.s / "touched").exists())
        fixture(scenario)



if __name__ == "__main__":
    unittest.main(argv=[sys.argv[0]], verbosity=2)
