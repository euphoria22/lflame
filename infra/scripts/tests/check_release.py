"""Проверки сценариев для Linux, запуск из корня проекта в тестовой копии.

python3 infra/scripts/tests/check_release.py [путь_к_копии_репозитория]

Копируем два проверяемых скрипта в отдельный временный каталог. Git, Docker,
архивы и HTTP заменены заглушками. Тестируется принятие решений в Bash.
Для проверки образов и реальной БД нужна отдельная репетиция в Docker.
"""

import fcntl
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

src = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()


def one(case, phase="release-check"):
    with tempfile.TemporaryDirectory() as w0:
        w = Path(w0)
        p = w / "infra/scripts"
        p.mkdir(parents=True)
        (w / "infra/.deploy-state").mkdir()
        (w / "bin").mkdir()
        f = p / (phase + ".sh")
        shutil.copyfile(src / "infra/scripts" / f.name, f)
        (p / "lib-env.sh").write_text(
            "load_env() { POSTGRES_USER=qa; POSTGRES_PASSWORD=qa; BACKUP_PASSPHRASE=qa; }\n"
        )
        (p / "backup.sh").write_text(
            'printf b > fake; echo "Бэкап: fake (1)";echo "Отправлен в sandbox"\n'
        )
        for name, cmd in {
            "git": """case "$1" in branch) echo main;; log) echo "84cfc0d QA";; rev-parse)
  if [[ $CASE == changedhead && -f migrated ]]; then echo "bbbbb0de93aa18df9f8686494da53495a9cb1cdc"
  else echo "84cfc0de93aa18df9f8686494da53495a9cb1cdc"; fi;; status) [[ $CASE != gitfail ]] || exit 1;; esac""",
            "df": "echo 35G",
            "sleep": "exit 0",
            "gpg": "exit 0",
            "tar": 'if [[ $1 == "-C" ]]; then touch "$2"/{medusa.dump,payload.dump,cms-media.tar}; fi; exit 0',
            "curl": """if [[ "$*" == *8000* && "$CASE" == sfdead ]]; then exit 7; fi; exit 0""",
            "docker": r"""
case "$*" in
  *' pg_restore --list'*) if [[ $CASE == bigcms ]];then awk 'BEGIN{for(i=1;i<=20000;i++) print "TABLE DATA cms test PG"}'; exit $?; fi; echo 'TABLE DATA cms';;
  *' psql '*)
    q="${!#}"
    case "$q" in
      *pg_database*) if [[ $CASE == guardfail ]]; then echo 'psql: simulated error' >&2; exit 1; fi; if [[ $CASE == existing ]];then echo 1;fi;;
      *string_agg*)
         if [[ $q == *' from price x'* ]];then
           if [[ $CASE == pricefail ]];then echo 'psql: failed reading price' >&2; exit 1; fi
           if [[ $CASE == priceempty ]];then exit 0; fi
           if [[ $CASE == changed && -e migrated ]];then echo "11|11111111111111111111111111111111"; exit 0; fi
         fi
         echo '9|0123456789abcdef0123456789abcdef';;
      *'pg_trigger'*) echo 1; if [[ $CASE == triggerfail ]]; then exit 1; fi;;
      *'from "order"'*)
         if [[ $CASE == neworder && -e fake && "$*" == *" -d lflame_medusa "* ]]; then echo 10; else echo 9; fi;;
      *'not exists'*) echo 0;;
      *'from payment'*) if [[ $CASE == missingpayments && "$*" != *" -d lflame_medusa "* ]]; then echo 0; else echo 9; fi;;
      *) echo 9;;
    esac;;
  *' createdb '*) if [[ $CASE == race ]]; then echo 'createdb: database already exists' >&2; exit 1; fi;;
  'network create '*) if [[ $CASE == netrace ]];then echo 'network already exists' >&2; exit 1;fi;;
  'compose '*" ps "*) echo containerid;;
  'compose '*" exec "*'storefront'*) if [[ $CASE == sfdead ]];then exit 7; fi;;
  'inspect '*) if [[ $CASE == wrongimage ]]; then echo sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb; else echo sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; fi;;
  'image inspect '*) echo sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa;;
  'run '*)
    if [[ "$*" == *db:migrate* && "$*" != *":before-"* ]];then
     echo 'Running migration script /tmp/product-text-history-2026-12.js'; touch migrated
     if [[ $CASE == extra ]]; then echo 'Running migration script /tmp/extra.js'; fi
    fi;;
esac
exit 0
""",
        }.items():
            b = w / "bin" / name
            b.write_text(
                '#!/bin/bash\nprintf "%s %s\\n" "'
                + name
                + '" "$*" >>"$LOG"\n'
                + cmd
                + "\n"
            )
            b.chmod(0o700)
        env = {
            "HOME": w0,
            "LOG": str(w / "events"),
            "PATH": str(w / "bin") + ":/usr/bin:/bin",
            "TMPDIR": w0,
            "CASE": case,
            "LC_ALL": "C.UTF-8",
        }
        a = (
            ["product-text-history-2026-12"]
            if phase == "release-check"
            else ["before-20261226-1437"]
        )
        if case == "newlabel":
            a = ["before-20261226-143706-a1b2c3d4e5f6"]
        with (w / "infra/.deploy-state/release.lock").open("a") as lock:
            if case in ("locked", "lockedrollback"):
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            r = subprocess.run(
                ["/bin/bash", str(f)] + a,
                cwd=w0,
                check=False,
                env=env,
                capture_output=True,
                text=True,
                timeout=30,
            )
        t = r.stdout + r.stderr
        log = (w / "events").read_text() if (w / "events").exists() else ""
        return r.returncode, t, log


def run(case, phase):
    rc, out, log = one(case, phase)
    success = case in ("ok", "bigcms", "neworder", "rollback", "newlabel")
    if (rc == 0) != success or ("ГОТОВО" in out.upper()) != success:
        return f"код {rc}, ожидался {'успех' if success else 'отказ'}. {out.strip()[-180:]}"
    if case in ("locked", "lockedrollback") and "docker " in log:
        return "запуск должен остановиться до обращения к Docker"
    if case in ("race", "guardfail", "existing", "gitfail") and " dropdb " in log:
        return "попытка удалить чужую базу"
    if case in ("race", "netrace", "guardfail", "existing", "gitfail") and (
        " network rm " in log or " network disconnect " in log
    ):
        return "попытка отключить или удалить чужую сеть"
    if case in ("ok", "bigcms", "neworder"):
        if (
            log.count(" from price x") != 3
            or " dropdb " not in log
            or " network rm " not in log
        ):
            return "нужны три сверки и удаление своих ресурсов"
        if "lflame-backend:latest" in log:
            return "репетиция использует рабочую метку latest"
    if case in ("rollback", "newlabel", "sfdead") and " exec -T storefront " not in log:
        return "витрина не проверена"
    if case == "sfdead" and "Нет ответа от storefront" not in out:
        return "не подтверждена причина отказа"
    return None


if __name__ == "__main__":
    checks = (
        "ok",
        "pricefail",
        "priceempty",
        "race",
        "netrace",
        "guardfail",
        "existing",
        "gitfail",
        "bigcms",
        "changed",
        "extra",
        "missingpayments",
        "neworder",
        "changedhead",
        "triggerfail",
        "locked",
    )
    rollbacks = ("rollback", "newlabel", "sfdead", "wrongimage", "lockedrollback")
    failed = 0
    for name in checks + rollbacks:
        error = run(name, "release-check" if name in checks else "rollback")
        print("FAIL" if error else "PASS", name, error or "", flush=True)
        if error:
            failed += 1
    n = len(checks) + len(rollbacks)
    print(f"Прошло {n - failed} из {n}")
    sys.exit(int(failed > 0))
