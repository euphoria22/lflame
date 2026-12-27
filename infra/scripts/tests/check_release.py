"""Проверки сценариев для Linux, запуск из корня проекта в тестовой копии.

python3 infra/scripts/tests/check_release.py [путь_к_копии_репозитория]

Копируем три проверяемых скрипта в отдельный временный каталог. Git, Docker,
архивы и HTTP заменены заглушками. Тестируется принятие решений в Bash.
Для проверки образов и реальной БД нужна отдельная репетиция в Docker.
"""

import fcntl
import hashlib
import os
import pty
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

REV = "84cfc0de93aa18df9f8686494da53495a9cb1cdc"
A, B, D = ("sha256:" + c * 64 for c in "abd")  # прежний образ, посторонний, проверенный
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
            'echo "backup $1" >>"$LOG"\n'
            'if [[ $CASE == backupfail ]]; then exit 1; fi\n'
            'if [[ $CASE != emptybackup ]]; then printf b > fake; fi\n'
            'echo "Бэкап: fake (1)"\n'
            'if [[ $CASE != remotemissing ]]; then echo "Отправлен в sandbox"; fi\n'
        )
        for name, cmd in {
            "git": """case "$1" in branch) echo main;; pull) touch pulled;; log) echo "84cfc0d QA";; rev-parse)
  if [[ ( $CASE == pullchanged && -e pulled ) || $CASE == moved || -e moved || ( $CASE == changedhead && -f migrated ) ]]; then echo "bbbbb0de93aa18df9f8686494da53495a9cb1cdc"
  else echo "84cfc0de93aa18df9f8686494da53495a9cb1cdc"; fi;; status) [[ $CASE != gitfail ]] || exit 1; if [[ $CASE == dirty ]]; then echo " M infra/x"; fi;; esac""",
            "df": "echo 35G",
            "grep": 'if [[ "$*" == *infra/.env* ]]; then exit 0; fi; exec /usr/bin/grep "$@"',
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
  'compose '*" build --build-arg "*) if [[ $CASE == movedlate ]]; then touch moved; fi;;
  'compose '*" up -d "*"postgres redis backend") touch started;;
  *' createdb '*) if [[ $CASE == race ]]; then echo 'createdb: database already exists' >&2; exit 1; fi;;
  'network create '*) if [[ $CASE == netrace ]];then echo 'network already exists' >&2; exit 1;fi;;
  'compose '*" ps postgres --status running -q")
    if [[ $CASE == psfail ]]; then exit 1; fi
    if [[ $CASE != pgstopped ]]; then echo containerid; fi;;
  'compose '*" ps --all -q") if [[ $CASE == bootlive ]]; then echo containerid; fi;;
  'volume ls -q') if [[ $CASE == bootvolume ]]; then echo lflame_pgdata; fi;;
  'compose '*" ps "*) echo containerid;;
  'compose '*" exec "*'api/revalidate'*) if [[ $CASE == stalepages ]]; then exit 1; fi;;
  'compose '*" exec "*'storefront'*) if [[ $CASE == terminal* ]]; then cat >/dev/null; fi; if [[ $CASE == sfdead || $CASE == deadsite ]];then exit 7; fi;;
  'inspect '*) if [[ $PHASE == deploy ]]; then
      if [[ $CASE == routine ]]; then echo "$A"; elif [[ $CASE == otherversion ]]; then echo "$B"; elif [[ -e started || $CASE == resume ]] && [[ $CASE != wrongstart ]]; then echo "$D"; else echo "$A"; fi; exit 0; fi
    if [[ $CASE == wrongimage ]]; then echo sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb; else echo sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; fi;;
  'image inspect '*"lflame-cms:before-"*) if [[ $CASE == missingcms ]]; then exit 1; fi; echo "$A";;
  'image inspect '*"lflame-storefront:before-"*) if [[ $CASE == replacedstore ]]; then echo "$B"; else echo "$A"; fi;;
  'image inspect '*"lflame-backend:check-"*) if [[ $PHASE == deploy ]]; then if [[ $CASE == imagegone ]]; then exit 1; fi; echo "$D"; else echo "$A"; fi;;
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
            "PHASE": phase,
            "A": A,
            "B": B,
            "D": D,
            "LC_ALL": "C.UTF-8",
        }
        a = (
            ["product-text-history-2026-12"]
            if phase == "release-check"
            else ["before-20261226-1437"]
        )
        state = w / "infra/.deploy-state/checked"
        if phase == "deploy":
            a = ["--without-check"] if case in ("nocheck", "bypassrollback") else []
            if case in ("bootempty", "bootlive", "bootvolume"):
                a = ["--bootstrap"]
            if case in ("routine", "pullchanged", "differentcode"):
                code = REV if case != "differentcode" else "old code"
                prev = hashlib.sha256((code + "\n").encode()).hexdigest()[:16]
                (state.parent / "backend").write_text(prev + "\n")
            for name in (".env", ".env.backend", "certs/russian-trusted-ca.pem"):
                (w / "infra" / name).parent.mkdir(exist_ok=True)
                (w / "infra" / name).write_text("MEDUSA_PUBLISHABLE_KEY=qa\nSITE_DOMAIN=qa\n")
            result = {"checkfailed": "failed", "nocheck": "failed", "bypassrollback": "rollback", "afterrollback": "rollback"}.get(case, "ok")
            when = int(time.time()) - (90000 if case == "expired" else -120000 if case == "future" else 60)
            if case not in ("usual", "bootempty", "bootlive", "bootvolume", "routine", "pullchanged", "differentcode"):
                state.write_text(
                    f"RESULT={result}\nREV={REV}\nIMAGE={D if case != 'damaged' else ''}\n"
                    f"PREV_BACKEND={A}\nPREV_CMS={A}\nPREV_STOREFRONT={A}\n"
                    f"CANDIDATE=lflame-backend:check-qa\nLABEL=before-20261226-1437\nTIME={when}\n"
                )
        if case == "newlabel":
            a = ["before-20261226-143706-a1b2c3d4e5f6"]
        with (w / "infra/.deploy-state/release.lock").open("a") as lock:
            if case in ("locked", "lockedrollback", "lockeddeploy"):
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            # Как у владельца: скрипт запущен из живого терминала. Docker читает ввод и под timeout зависал
            term = pty.openpty() if case.startswith("terminal") else None
            command = ["/bin/bash", str(f)] + a
            if term:
                command = ["setsid", "--ctty", "--wait"] + command
            r = subprocess.run(
                command,
                stdin=term[1] if term else None,
                cwd=w0,
                check=False,
                env=env,
                capture_output=True,
                text=True,
                timeout=30,
            )
            for fd in term or ():
                os.close(fd)
        t = r.stdout + r.stderr
        log = (w / "events").read_text() if (w / "events").exists() else ""
        return r.returncode, t, log, state.read_text() if state.exists() else None


def run_deploy(case):
    """Выкладка после проверки: только проверенный коммит и образ, отказ — до любых изменений"""
    rc, out, log, state = one(case, "deploy")
    success = case in ("pinned", "resume", "bootempty", "routine", "terminal")
    if (rc == 0) != success or ("== Готово" in out) != success:
        return f"код {rc}, ожидался {'успех' if success else 'отказ'}. {out.strip()[-180:]}"
    pulled, rebuilt = "git pull" in log, " build backend" in log
    if case in ("nocheck", "bypassrollback") and not state:
        return "флаг удалил прежний результат проверки"
    if case == "bootempty":
        return None if rebuilt and "postgres redis backend" in log and "backup pre-deploy" not in log else "неверный первый запуск"
    if case == "routine":
        return None if pulled and not rebuilt and "backup pre-deploy" in log else "обновление без изменений Medusa нарушено"
    if (pulled and case != "pullchanged") or rebuilt:
        return "неожиданное обновление кода или пересборка Medusa"
    if case in ("psfail", "pgstopped") and "backup pre-deploy" in log:
        return "попытка бэкапа без подтверждённого PostgreSQL"
    if case in ("pinned", "resume", "terminal") and ("backup pre-deploy" not in log or
            log.index("backup pre-deploy") > log.index("postgres redis backend")):
        return "свежий бэкап должен предшествовать запуску Medusa"
    if case in ("pinned", "resume", "terminal"):
        if f"docker tag {D} lflame-backend:latest" not in log:
            return "запущен не проверенный образ"
        return "итог проверки использован повторно" if state else None
    late = case in ("movedlate", "wrongstart", "deadsite")
    if not late and re.search(r" up -d| build |docker tag|docker image rm", log):
        return "отказ после начала изменений"
    if late and "rollback.sh before-" not in out:
        return "нет команды отката"
    if case == "movedlate" and "up -d storefront" in log:
        return "запущена витрина другой версии"
    return None


def run(case, phase):
    try:
        return check(case, phase)
    except subprocess.TimeoutExpired:
        return "скрипт завис"


def check(case, phase):
    if phase == "deploy":
        return run_deploy(case)
    rc, out, log, state = one(case, phase)
    ok_state = bool(state) and "RESULT=ok" in state and f"REV={REV}" in state and f"IMAGE={A}" in state
    if ok_state and any(f"PREV_{name}={A}" not in state for name in ("BACKEND", "CMS", "STOREFRONT")):
        return "не записаны исходные образы для отката"
    if phase == "release-check" and case != "locked" and ok_state != (case in ("ok", "bigcms", "neworder")):
        return f"неверный итог для выкладки: {state}"
    if case in ("rollback", "sfdead") and "RESULT=rollback" not in (state or ""):
        return "после отката выкладка не закрыта"
    success = case in ("ok", "bigcms", "neworder", "rollback", "newlabel", "terminalrollback")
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
    if case in ("rollback", "newlabel") and "/api/revalidate" not in log:
        return "витрина осталась со страницами дня сборки"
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
    rollbacks = ("rollback", "newlabel", "sfdead", "wrongimage", "stalepages", "lockedrollback", "terminalrollback")
    deploys = (
        "pinned",
        "resume",
        "usual",
        "nocheck",
        "moved",
        "movedlate",
        "dirty",
        "checkfailed",
        "afterrollback",
        "expired",
        "damaged",
        "imagegone",
        "otherversion",
        "wrongstart",
        "deadsite",
        "lockeddeploy",
        "psfail",
        "pgstopped",
        "backupfail",
        "emptybackup",
        "remotemissing",
        "missingcms",
        "replacedstore",
        "future",
        "bypassrollback",
        "bootempty",
        "bootlive",
        "bootvolume",
        "routine",
        "pullchanged",
        "differentcode",
        "terminal",
    )
    failed = n = 0
    for phase, cases in (("release-check", checks), ("rollback", rollbacks), ("deploy", deploys)):
        for name in cases:
            error = run(name, phase)
            print("FAIL" if error else "PASS", name, error or "", flush=True)
            n += 1
            failed += bool(error)
    print(f"Прошло {n - failed} из {n}")
    sys.exit(int(failed > 0))
