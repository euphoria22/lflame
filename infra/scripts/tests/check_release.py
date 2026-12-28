"""Проверки выкладки, проверки на копии базы и отката. Запуск из корня проекта (Linux):

python3 infra/scripts/tests/check_release.py [путь_к_копии_репозитория] [имена случаев…]

Настоящие скрипты копируются во временный каталог. Git, Docker, архивы и HTTP заменены заглушками;
заглушка Docker помнит, какие есть образы и что запущено. Проверяются решения скриптов.
Настоящие образы и база проверяются отдельной репетицией в Docker (docs/deploy.md, «Репетиция»).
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
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REV = "84cfc0de93aa18df9f8686494da53495a9cb1cdc"
NEXT = "bbbbb0de93aa18df9f8686494da53495a9cb1cdc"
A, B, D = ("sha256:" + c * 64 for c in "abd")  # прежний образ, посторонний, проверенный
LABEL = "before-20261226-1437"
OLDER = "before-20261225-1200"
args = sys.argv[1:]
src = Path(args.pop(0) if args and Path(args[0]).is_dir() else ".").resolve()
SERVICES = ("backend", "cms", "storefront")

GIT = r"""
head() { if [[ -e pulled && $CASE == @(newbackend|newstorefront|newcms|scriptupdate) ]] || [[ $CASE == moved || -e moved || ( $CASE == changedhead && -e migrated ) ]]; then echo NEXT; else echo REV; fi; }
case "$1" in
  branch) echo main;;
  pull) [[ $CASE != pullfail ]] || exit 1; touch pulled;;
  status) [[ $CASE != gitfail ]] || exit 1; if [[ $CASE == dirty ]]; then echo " M infra/x"; fi;;
  diff) if [[ "$*" == *" -- infra/scripts" ]]; then [[ $CASE != scriptupdate || $3 == "$4" ]]; else [[ $3 == "$4" ]]; fi; exit;;
  rev-parse)
    if [[ "$*" == *HEAD:* ]]; then
      for a in "$@"; do case $a in
        HEAD:apps/*) if [[ -e pulled && $CASE == "new${a##*/}" ]]; then echo "tree-new"; else echo "tree-$a"; fi;;
        HEAD:*) echo "tree-$a";;
      esac; done
    else head; fi;;
esac
""".replace("echo NEXT", f"echo {NEXT}").replace("echo REV", f"echo {REV}")

DOCKER = r"""
f() { echo "img/${1//[\/:]/_}"; }
label() { [[ $1 == *:before-* ]]; }
if [[ $1 == compose ]]; then
  shift; cand=""
  while [[ $1 == -* ]]; do if [[ $1 == -f && $2 == *candidate.yml ]]; then cand=$2; fi; shift 2; done
  cmd=$1; shift
  case "$cmd $*" in
    'config '*) exit 0;;
    'ps postgres --status running -q') if [[ $CASE == psfail ]]; then exit 1; fi; if [[ $CASE != pgstopped ]]; then echo postgres; fi;;
    'ps --all -q') if [[ $CASE == bootlive ]]; then echo containerid; fi;;
    'ps '*) for a in "$@"; do if [[ -e run/$a ]]; then echo "$a"; elif [[ $a == postgres || $a == photobg ]]; then echo "$a"; fi; done;;
    'images '*) echo img;;
    'build '*)
      s="${!#}"
      if [[ $CASE == "nobuild$s" ]]; then echo "ошибка сборки"; exit 1; fi
      if [[ $CASE == movedlate && $s == storefront ]]; then touch moved; fi
      if [[ -n $cand ]]; then t=$(grep -o "lflame-$s:check-[a-z0-9]*" "$cand"); echo "$D" > "$(f "$t")"; else echo "$D" > "$(f "lflame-$s:latest")"; fi;;
    'up '*)
      if [[ $CASE == cut && "$*" == *storefront* ]]; then kill -TERM $PPID; sleep 1; exit 1; fi
      for a in "$@"; do case $a in backend|cms|storefront) cat "$(f "lflame-$a:latest")" > "run/$a"; if [[ $CASE == wrongstart ]]; then echo "$B" > "run/$a"; fi;; esac; done;;
    'exec '*'caddy validate'*) if [[ $CASE == badcaddy ]]; then exit 1; fi;;
    'exec '*'api/revalidate'*) if [[ $CASE == stalepages ]]; then exit 1; fi;;
    'exec '*'storefront'*) if [[ $CASE == terminal* ]]; then cat >/dev/null; fi; if [[ $CASE == sfdead || $CASE == deadbefore || $CASE == deadnolabel ]] && [[ $(<run/storefront) != "$D" ]]; then exit 7; fi; if [[ $CASE == sfdead || ( $CASE == deadsite && $(<run/storefront) == "$D" ) ]]; then exit 7; fi;;
  esac
  exit 0
fi
case "$*" in
  *' pg_restore --list'*) if [[ $CASE == bigcms ]];then awk 'BEGIN{for(i=1;i<=20000;i++) print "TABLE DATA cms test PG"}'; exit $?; fi; echo 'TABLE DATA cms';;
  *' psql '*)
    q="${!#}"; db=""; prev=""; for a in "$@"; do if [[ $prev == -d ]]; then db=$a; fi; prev=$a; done
    case "$q" in
      *pg_database*) if [[ $CASE == guardfail ]]; then echo 'psql: simulated error' >&2; exit 1; fi; if [[ $CASE == existing ]];then echo 1;fi;;
      *query_to_xml*) if [[ $CASE == cmslost && -e cmsran ]]; then echo 'pages 1'; else echo 'pages 5'; fi;;
      *information_schema.columns*)
        echo 'col|product|id|text|NO|false'
        if [[ $CASE == dropcolumn* && -e migrated && $db == lflame_check_* ]] || [[ $CASE == rbincompatible && $db == lflame_medusa ]]; then :; else echo 'col|product|title|text|NO|false'; fi
        if [[ $CASE == addcolumn && -e migrated && $db == lflame_check_* ]]; then echo 'col|product|extra|text|YES|false'; fi
        if [[ $CASE == cmsschema && -e cmsran ]]; then echo 'col|pages|extra|text|YES|false'; fi;;
      *mikro_orm_migrations*) echo 'mig|one'; if [[ ( -e migrated && $db == lflame_check_* && $CASE != nochanges ) || $CASE == rbverified || $CASE == rbtrial* ]]; then echo 'mig|two'; fi;;
      *payload_migrations*) echo 'mig|cms';;
      *string_agg*)
         if [[ $q == *' from price x'* ]];then
           if [[ $CASE == pricefail ]];then echo 'psql: failed reading price' >&2; exit 1; fi
           if [[ $CASE == priceempty ]];then exit 0; fi
           if [[ ( $CASE == changed && -e migrated ) || ( $CASE == rbtrialchanged && -e oldran ) ]];then echo "11|11111111111111111111111111111111"; exit 0; fi
         fi
         echo '9|0123456789abcdef0123456789abcdef';;
      *'pg_trigger'*) echo 1; if [[ $CASE == triggerfail ]]; then exit 1; fi;;
      *'from "order"'*) if [[ $CASE == neworder && -e fake && $db == lflame_medusa ]]; then echo 10; elif [[ $CASE == lostorders && -e run/new ]]; then echo 1; else echo 9; fi;;
      *'not exists'*) echo 0;;
      *'from payment'*) if [[ $CASE == missingpayments && $db != lflame_medusa ]]; then echo 0; elif [[ $CASE == lostpayments && $(<run/storefront) == "$D" ]]; then echo 3; else echo 9; fi;;
      *) echo 9;;
    esac;;
  *' createdb '*) if [[ $CASE == race ]]; then echo 'createdb: database already exists' >&2; exit 1; fi;;
  'network create '*) if [[ $CASE == netrace ]];then echo 'network already exists' >&2; exit 1;fi;;
  'volume ls -q') if [[ $CASE == bootvolume ]]; then echo lflame_pgdata; fi;;
  'images lflame-backend '*) for i in img/lflame-backend_*; do echo "${i#img/lflame-backend_}"; done;;
  'inspect '*) cat "run/${!#}" 2>/dev/null || exit 1;;
  'tag '*) if [[ $2 == sha256:* ]]; then echo "$2" > "$(f "$3")"; else cat "$(f "$2")" > "$(f "$3")"; fi;;
  'image rm '*) rm -f "$(f "${!#}")";;
  'image inspect '*) cat "$(f "${!#}")" 2>/dev/null || exit 1;;
  'run -d '*) [[ "$*" != *db:migrate* ]]; if [[ $CASE == cmsfail ]]; then echo trial-bad; else echo trial; fi; touch cmsran;;
  'exec trial-bad '*) exit 1;;
  'run '*)
    if [[ "$*" == *db:migrate* && "$*" != *":before-"* ]];then
     touch migrated
     if [[ $CASE == migratefail ]]; then echo 'ошибка миграции'; exit 1; fi
     echo 'info: Running migration script /repo/apps/backend/.medusa/server/src/migration-scripts/product-text-history-2026-12.js'
     echo 'info: Running migration script /repo/node_modules/@medusajs/medusa/dist/migration-scripts/backfill-refund-status.js'
     if [[ $CASE == extra ]]; then echo 'Running migration script /tmp/extra.js'; fi
    else touch oldran; if [[ $CASE == oldfail* || $CASE == rbtrialfail ]]; then echo 'ошибка прежней версии'; exit 1; fi; fi;;
esac
exit 0
"""


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def fingerprint(service):
    """Как в lib-release.sh: код частей сайта и настройки сборки (в тесте grep по infra/.env — заглушка)"""
    if service == "photobg":
        return sha("tree-HEAD:infra/photobg\n")[:16]
    parts = (f"apps/{service}", "infra/docker", "package.json", "package-lock.json", "turbo.json")
    return sha("".join(f"tree-HEAD:{p}\n" for p in parts))[:16]


def put(w, tag, image):
    (w / "img" / tag.replace(":", "_").replace("/", "_")).write_text(image + "\n")


def one(case, phase="release-check"):
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as w0:
        w = Path(w0)
        p = w / "infra/scripts"
        state = w / "infra/.deploy-state"
        for d in (p, state / "versions", w / "bin", w / "img", w / "run", w / "apps/backend/src/migration-scripts", w / "infra/certs", w / "infra/photobg/models"):
            d.mkdir(parents=True)
        for name in ("deploy.sh", "release-check.sh", "rollback.sh", "lib-release.sh", "approved-migrations.txt"):
            shutil.copyfile(src / "infra/scripts" / name, p / name)
        script = "apps/backend/src/migration-scripts/product-text-history-2026-12.ts"
        shutil.copyfile(src / script, w / script)
        if case == "editedscript":
            (w / script).write_text("другое содержимое\n")
        if case in ("dropcolumnok", "oldfailok"):
            with (p / "approved-migrations.txt").open("a") as f:
                f.write("без-отката tree-HEAD:apps/backend\n")
        (p / "lib-env.sh").write_text(
            "load_env() { POSTGRES_USER=qa; POSTGRES_PASSWORD=qa; BACKUP_PASSPHRASE=qa; SITE_DOMAIN=qa; }\n"
        )
        (p / "backup.sh").write_text(
            'echo "backup $1" >>"$EVENTS"\n'
            'if [[ $CASE == backupfail ]]; then exit 1; fi\n'
            'if [[ $CASE != emptybackup ]]; then printf b > fake; fi\n'
            'echo "Бэкап: fake (1)"\n'
            'if [[ $CASE != remotemissing ]]; then echo "Отправлен в sandbox"; fi\n'
        )
        (w / "infra/photobg/models/isnet-general-use.onnx").write_text("x")
        for name in (".env", ".env.backend", "certs/russian-trusted-ca.pem"):
            (w / "infra" / name).write_text("MEDUSA_PUBLISHABLE_KEY=qa\nSITE_DOMAIN=qa\n")
        for name, cmd in {
            "git": GIT,
            "df": 'if [[ $CASE == lowdisk || ( $CASE == cachefull && ! -e pruned ) ]]; then echo 1G; else echo 35G; fi',
            "grep": 'if [[ "$*" == *infra/.env* ]]; then exit 0; fi; exec /usr/bin/grep "$@"',
            "sleep": 'if [[ $1 == 30 ]]; then exec /bin/sleep 30; fi; exit 0',
            "gpg": "exit 0",
            "tar": 'if [[ $1 == -C ]]; then touch "$2"/{medusa.dump,payload.dump,cms-media.tar}; fi; if [[ $1 == -tzf ]]; then if [[ $CASE == badbackup ]]; then exit 2; fi; echo ./medusa.dump; echo ./payload.dump; fi; exit 0',
            "curl": 'if [[ "$*" == *https://qa* && $CASE == closed ]]; then exit 7; fi; exit 0',
            "docker": 'if [[ "$*" == "builder prune -af" ]]; then touch pruned; fi\n' + DOCKER,
        }.items():
            b = w / "bin" / name
            b.write_text('#!/bin/bash\ncd "$W"; printf "%s %s\\n" "' + name + '" "$*" >>"$EVENTS"\n' + cmd + "\n")
            b.chmod(0o700)
        env = {"HOME": w0, "W": w0, "EVENTS": str(w / "events"), "PATH": str(w / "bin") + ":/usr/bin:/bin", "TMPDIR": w0, "CASE": case, "A": A, "B": B, "D": D, "LC_ALL": "C.UTF-8"}
        checked = state / "checked"
        labels = {LABEL: A}
        running = A
        if phase == "release-check":
            a, labels = ["product-text-history-2026-12", "backfill-refund-status"], {}
            if case == "anyapproved":
                a = []
        elif phase == "rollback":
            a, running = [LABEL], D
            if case.startswith("auto") or case in ("unfinished", "nothing", "untouched"):
                a = []
            if case == "newlabel":
                a, labels = ["before-20261226-143706-a1b2c3d4e5f6"], {"before-20261226-143706-a1b2c3d4e5f6": A}
            if case == "list":
                a = ["--list"]
            if case in ("autotwo", "autotwice", "list", "autofinish"):
                labels = {LABEL: A, OLDER: B}
            if case == "nothing":
                labels = {}
            if case in ("auto", "unfinished"):
                (state / "deployed").write_text(NEXT + "\n")
            if case == "untouched":
                running = A
                (state / "pending").write_text(LABEL + "\n")
            if case == "unfinished":
                labels = {LABEL: B, OLDER: A}
                (state / "pending").write_text(OLDER + "\n")
            if case in ("autotwice", "autofinish"):
                running = A
                checked.write_text(f"RESULT=rollback\nLABEL={LABEL}\n" + ("DONE=1\n" if case == "autotwice" else ""))
            if case.startswith("rb") or case == "autotwo":
                base = "col|product|id|text|NO|false\ncol|product|title|text|NO|false\nmig|one\n"
                (state / "versions" / (LABEL + ".medusa")).write_text(base)
                (state / "versions" / (LABEL + ".payload")).write_text("col|product|id|text|NO|false\ncol|product|title|text|NO|false\nmig|cms\n")
                extra = f"DB_OK={sha(base + 'mig|two' + chr(10))[:16]}\n" if case == "rbverified" else ""
                extra += "NO_ROLLBACK=удалён столбец\n" if case == "rbforbidden" else ""
                (state / "versions" / LABEL).write_text("".join(f"IMAGE_{s}={A}\nPRINT_{s}=print-{s}\n" for s in SERVICES) + extra)
        else:
            a = []
            if case in ("nocheck", "bypassrollback"):
                a = ["--without-check"]
            if case.startswith("boot"):
                a, labels, running = ["--bootstrap"], {}, None
            if case == "again":
                a = ["--again"]
            fresh = case in ("routine", "freshbackup", "stalebackup", "newbackend", "newcms", "newstorefront", "scriptupdate", "deadbefore", "deadnolabel", "lowdisk", "cachefull", "keepthree", "closed", "lostpayments", "badcaddy", "badbackup", "nobuildstorefront", "cut", "terminalcheck")
            prints = SERVICES if fresh or case == "differentcode" else ("cms",)
            if not case.startswith("boot"):
                for s in (*prints, "photobg"):
                    (state / s).write_text(fingerprint(s) + "\n")
                (state / "photobg").write_text(fingerprint("photobg") + "\n")
            if case in ("nobuildstorefront", "deadbefore", "deadnolabel", "cut", "keepthree", "lostpayments", "badcaddy", "closed"):
                (state / "storefront").write_text("old\n")
            if case == "differentcode":
                (state / "backend").write_text("old\n")
            if case.startswith("cms"):
                for s in SERVICES:
                    (state / s).write_text((fingerprint(s) if s != "cms" else "old") + "\n")
            if case in ("freshbackup", "stalebackup"):
                (w / "fake").write_text("b")
                base = "col|product|id|text|NO|false\ncol|product|title|text|NO|false\nmig|one\ncol|product|id|text|NO|false\ncol|product|title|text|NO|false\nmig|cms\n"
                rows = "".join(f"ROWS_{t}=9\n" for t in ("product", "customer", '"order"', "payment", "promotion"))
                (state / "backup").write_text(f"{rows}FILE=fake\nTIME={int(time.time()) - 600}\nBASE={sha(base)[:16] if case == 'freshbackup' else 'до-миграций'}\n")
            if case == "keepthree":
                labels = {f"before-202612{d}-1200": B for d in (20, 21, 22, 23)}
            if case == "deadnolabel":
                labels = {}
            when = int(time.time()) - (90000 if case == "expired" else -120000 if case == "future" else 60)
            result = {"checkfailed": "failed", "nocheck": "failed", "bypassrollback": "rollback", "afterrollback": "rollback", "again": "rollback"}.get(case, "ok")
            if case in ("afterrollback", "again", "bypassrollback"):
                (state / "rolledback").write_text(REV + "\n")
            if case in PINNED:
                put(w, "lflame-backend:check-qa", D)
                (state / "pending").write_text(LABEL + "\n")
                checked.write_text(
                    f"RESULT={result}\nREV={REV}\nIMAGE={D if case != 'damaged' else ''}\nRUNNING={A}\n"
                    f"PREV_BACKEND={A}\nPREV_CMS={A}\nPREV_STOREFRONT={A}\n"
                    f"CANDIDATE=lflame-backend:check-qa\nLABEL={LABEL}\nTIME={when}\n"
                )
        for tag, image in labels.items():
            for s in SERVICES:
                put(w, f"lflame-{s}:{tag}", image)
        if running:
            for s in SERVICES:
                (w / "run" / s).write_text(running + "\n")
                put(w, f"lflame-{s}:latest", running)
        if case == "missingcms":
            (w / "img" / f"lflame-cms_{LABEL}").unlink()
        if case == "replacedstore":
            put(w, f"lflame-storefront:{LABEL}", B)
        if case == "imagegone":
            (w / "img/lflame-backend_check-qa").unlink()
        if case == "otherversion":
            (w / "run/backend").write_text(B + "\n")
        if case == "resume":
            (w / "run/backend").write_text(D + "\n")
        if case == "wrongimage":
            for s in SERVICES:
                put(w, f"lflame-{s}:{LABEL}", "sha256:короткий")
        with (state / "release.lock").open("a") as lock:
            if case in ("locked", "lockedrollback", "lockeddeploy"):
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            # Как у владельца: скрипт запущен из живого терминала. Docker читает ввод и под timeout зависал
            term = pty.openpty() if case.startswith("terminal") else None
            command = ["/bin/bash", str(p / (phase + ".sh"))] + a
            if term:
                command = ["setsid", "--ctty", "--wait"] + command
            r = subprocess.run(command, stdin=term[1] if term else None, cwd=w0, check=False, env=env, capture_output=True, text=True, timeout=60)
            for fd in term or ():
                os.close(fd)
        log = (w / "events").read_text() if (w / "events").exists() else ""
        journal = "".join(f.read_text() for f in sorted((state / "logs").glob("*.log"))) if (state / "logs").exists() else ""
        after = {
            "running": {s: (w / "run" / s).read_text().strip() for s in SERVICES if (w / "run" / s).exists()},
            "labels": sorted(f.name.split("_", 1)[1] for f in (w / "img").glob("lflame-backend_before-*")),
            "pending": (state / "pending").exists(),
            "journal": journal,
            "refused": (state / "rolledback").read_text().strip() if (state / "rolledback").exists() else None,
            "prints": {s: (state / s).read_text().strip() for s in SERVICES if (state / s).exists()},
        }
        return r.returncode, r.stdout + r.stderr, log, checked.read_text() if checked.exists() else None, after


# Есть итог прошлой проверки (годный или нет)
PINNED = (
    "pinned", "resume", "terminal", "nocheck", "bypassrollback", "moved", "movedlate", "dirty", "checkfailed", "afterrollback", "again", "expired", "damaged",
    "imagegone", "otherversion", "wrongstart", "deadsite", "lockeddeploy", "psfail", "pgstopped", "backupfail", "emptybackup",
    "remotemissing", "missingcms", "replacedstore", "future",
)
# Готовый итог годится: проверка второй раз не идёт
REUSED = ("pinned", "resume", "terminal", "movedlate", "wrongstart", "deadsite")
# Итог не годится или его нет: проверка запускается сама
RECHECKED = (
    "usual", "moved", "checkfailed", "again", "expired", "damaged", "imagegone", "otherversion", "missingcms", "replacedstore", "future",
    "newbackend", "differentcode", "addcolumn", "nochanges", "dropcolumnok", "oldfailok",
)
BUILDS_ONLY_STOREFRONT = ("newstorefront", "deadbefore", "keepthree")
CMS_CHECKED = ("newcms", "cmsschema", "cms")
PLAIN = ("routine", "freshbackup", "stalebackup", "scriptupdate", "cachefull", "terminalcheck")
BOOT_OK = ("bootempty",)
DEPLOYED = ("pinned", "resume", "terminal", *RECHECKED, *BUILDS_ONLY_STOREFRONT, *CMS_CHECKED, *PLAIN, *BOOT_OK)
# Остановка уже после начала изменений: владелец должен увидеть, как вернуться
LATE = ("movedlate", "wrongstart", "deadsite", "closed", "lostpayments", "cut")
BEFORE_CHANGES = (
    "nocheck", "bypassrollback", "dirty", "afterrollback", "lockeddeploy", "psfail", "pgstopped", "backupfail", "emptybackup", "remotemissing",
    "badbackup", "bootlive", "bootvolume", "pullfail", "gitfail", "lowdisk", "deadnolabel", "badcaddy", "nobuildstorefront", "nobuildbackend", "migratefail",
    "extra", "editedscript", "changed", "dropcolumn", "oldfail", "cmsfail", "cmslost",
)
REASONS = {
    "migratefail": "Миграции не прошли", "extra": "«extra» не согласован", "editedscript": "не согласован", "changed": "изменили существующие данные",
    "dropcolumn": "нет столбца product.title", "oldfail": "Не прошли миграции прежней версии", "backupfail": "бэкап", "badbackup": "не читается",
    "nobuildbackend": "Не собралась новая версия: Medusa", "nobuildstorefront": "Витрина не собралась", "afterrollback": "уже откатились",
    "lowdisk": "Свободно", "cmsfail": "CMS не запустилась", "cmslost": "удалили данные", "pgstopped": "PostgreSQL", "badcaddy": "Caddyfile",
    "closed": "не открывается", "lostpayments": "стало меньше записей", "cut": "прервана", "lockeddeploy": "Уже идёт", "deadnolabel": "возвращаться будет не к чему",
}


def run_deploy(case):
    rc, out, log, state, after = one(case, "deploy")
    success = case in DEPLOYED
    finished = ("Новых изменений сайта нет" if case in PLAIN else "Сайт успешно обновлён") in out or "Сайт установлен" in out
    if (rc == 0) != success or finished != success:
        return f"код {rc}, ожидался {'успех' if success else 'отказ'}. {out.strip()[-300:]} | {after['journal'][-500:]}"
    if "Неожиданная ошибка" in out:
        return f"ошибка в самом скрипте: {out.strip()[-300:]} | {after['journal'][-500:]}"
    if not success and ("СТОП." not in out or REASONS.get(case, "СТОП.") not in out):
        return f"нет понятной причины: {out.strip()[-300:]}"
    if case in ("nocheck", "bypassrollback") and not state:
        return "флаг удалил прежний результат проверки"
    if case == "bootempty":
        return None if " build backend" in log and "postgres redis backend" in log and "backup " not in log else "неверный первый запуск"
    changes = re.search(r" up -d|docker tag sha256:\S+ \S+:latest", log.replace("up -d --no-build photobg", ""))
    if case in BEFORE_CHANGES:
        if changes:
            return f"отказ после начала изменений: {changes[0]}"
        if after["running"] and set(after["running"].values()) != {A}:
            return "работает не прежняя версия"
        return None
    if case in ("psfail", "pgstopped") and "backup pre-deploy" in log:
        return "попытка бэкапа без подтверждённого PostgreSQL"
    checks = "db:migrate" in log
    if checks != (case in RECHECKED):
        return "проверка миграций " + ("лишняя" if checks else "не выполнена")
    if case in REUSED + RECHECKED:
        if f"docker tag {D} lflame-backend:latest" not in log and case != "movedlate":
            return "запущен не проверенный образ"
        if " build backend" in log and "candidate.yml build backend" not in log:
            return "Medusa собрана мимо проверки"
        if log.index("backup pre-deploy") > log.index("postgres redis backend"):
            return "свежий бэкап должен предшествовать запуску Medusa"
    if case in RECHECKED and log.index("db:migrate") > log.index("postgres redis backend"):
        return "Medusa запущена до проверки"
    if case in LATE:
        if "rollback.sh" not in out:
            return "нет команды отката"
        if case == "movedlate" and "up -d --no-build storefront" in log:
            return "запущена витрина другой версии"
        return None if after["pending"] else "забыта прежняя версия для отката"
    if state or after["pending"]:
        return "итог проверки использован повторно"
    if case == "freshbackup":
        return None if "backup pre-deploy" not in log and "есть свежая копия" in out else "лишний бэкап при повторе"
    if not (log.count("git pull") >= 1 and "backup pre-deploy" in log):
        return "нет обновления кода или бэкапа"
    if case in BUILDS_ONLY_STOREFRONT and (" build backend" in log or " build cms" in log or " build --build-arg" not in log):
        return "собраны лишние части"
    if case in PLAIN and re.search(r" build |docker tag", log):
        return "лишняя сборка"
    if case in CMS_CHECKED and ("candidate.yml build cms" not in log or f"docker tag {D} lflame-cms:latest" not in log or "docker run -d" not in log or "db:migrate" in log):
        return "CMS не проверена на копии"
    if case in CMS_CHECKED and log.count("docker run -d") != (2 if case == "cmsschema" else 1):
        return "прежняя CMS проверяется, только если её база изменилась"
    if case not in PLAIN and "Предыдущая версия сохранена" not in out:
        return "прежняя версия не сохранена"
    if case in ("dropcolumnok", "oldfailok"):
        return None if "вернуть её нельзя" in out and "отката подтверждена" not in out else "не сказано, что отката нет"
    if case not in PLAIN and "Возможность отката подтверждена" not in out:
        return "откат не подтверждён"
    if case in ("addcolumn", "nochanges") and log.count("backup pre-deploy") != 1:
        return "лишний бэкап: первый ещё свежий"
    if case == "keepthree" and len(after["labels"]) != 3:
        return f"должно остаться три версии: {after['labels']}"
    if case == "deadbefore" and ("не отвечает" not in out or after["labels"] != [LABEL]):
        return "сломанная версия записана как рабочая"
    if case == "scriptupdate" and (out.count("[1/7] Проверка сервера — ОК") != 1 or "продолжаем его новой версией" not in out):
        return "новая версия скрипта не подхвачена"
    steps = re.findall(r"^(\[\d/7\]) .* — ", out, re.M)
    if steps != [f"[{n}/7]" for n in range(1, 8)]:
        return f"не все шаги показаны: {steps}"
    return None


ROLLED = ("rollback", "newlabel", "terminalrollback", "auto", "autotwo", "autofinish", "unfinished", "rbsame", "rbverified", "rbtrial")
ROLLBACK_REASONS = {
    "nothing": "нет сохранённой", "autotwice": "Откат уже выполнен", "untouched": "возвращать нечего", "rbincompatible": "нет столбца product.title",
    "rbforbidden": "необратимо", "rbtrialfail": "не смогла запуститься", "rbtrialchanged": "изменила бы данные", "sfdead": "Нет ответа от storefront",
}


def run_rollback(case):
    rc, out, log, state, after = one(case, "rollback")
    if case == "list":
        return None if rc == 0 and LABEL in out and OLDER in out and " up -d" not in log else "нет списка версий"
    success = case in ROLLED
    if (rc == 0) != success or ("Готово." in out) != success:
        return f"код {rc}, ожидался {'успех' if success else 'отказ'}. {out.strip()[-300:]} | {after['journal'][-400:]}"
    if ROLLBACK_REASONS.get(case, "") not in out:
        return f"не подтверждена причина отказа: {out.strip()[-300:]}"
    if "Неожиданная ошибка" in out:
        return f"ошибка в самом скрипте: {out.strip()[-300:]} | {after['journal'][-500:]}"
    if "restore.sh" in log or "\nbackup " in log:
        return "откат не должен трогать бэкапы"
    if case == "lockedrollback" and "docker " in log:
        return "запуск должен остановиться до обращения к Docker"
    if case in ("rollback", "sfdead") and "RESULT=rollback" not in (state or ""):
        return "после отката выкладка не закрыта"
    if case not in ROLLED and case not in ("sfdead", "stalepages") and re.search(r" up -d|docker tag", log):
        return "отказ после начала изменений"
    if case in ("auto", "unfinished", "rollback") and after["refused"] != (NEXT if case == "auto" else REV):
        return f"неверно записана версия, от которой отказались: {after['refused']}"
    if case in ROLLED:
        if set(after["running"].values()) != {A}:
            return f"работает не та версия: {after['running']}"
        if " build " in log:
            return "откат не должен собирать"
        if " exec -T storefront " not in log or "/api/revalidate" not in log:
            return "витрина не проверена или осталась со страницами дня сборки"
    if (case in ("rbtrial", "rbtrialfail", "rbtrialchanged", "rbverified", "rbsame")) and ("db:migrate" in log) != case.startswith("rbtrial"):
        return "проверка на копии нужна только для непроверенной пары"
    if case.startswith("rbtrial") and " dropdb " not in log:
        return "копия базы не удалена"
    if case == "rbsame" and after["prints"] != {s: f"print-{s}" for s in SERVICES}:
        return "отпечатки прежней версии не восстановлены"
    return None


def run_check(case):
    rc, out, log, state, after = one(case)
    success = case in ("ok", "bigcms", "neworder", "anyapproved")
    ok_state = bool(state) and all(x in state for x in ("RESULT=ok", f"REV={REV}", f"IMAGE={D}"))
    if ok_state and any(f"PREV_{s.upper()}={A}" not in state for s in SERVICES):
        return "не записаны исходные образы для отката"
    if case != "locked" and ok_state != success:
        return f"неверный итог для выкладки: {state} {out[-300:]}"
    if (rc == 0) != success or ("ГОТОВО" in out) != success:
        return f"код {rc}, ожидался {'успех' if success else 'отказ'}. {out.strip()[-180:]}"
    if case == "locked" and "docker " in log:
        return "запуск должен остановиться до обращения к Docker"
    if case in ("race", "guardfail", "existing", "gitfail") and " dropdb " in log:
        return "попытка удалить чужую базу"
    if case in ("race", "netrace", "guardfail", "existing", "gitfail") and (" network rm " in log or " network disconnect " in log):
        return "попытка отключить или удалить чужую сеть"
    if success:
        if log.count(" from price x") != 3 or " dropdb " not in log or " network rm " not in log:
            return "нужны три сверки и удаление своих ресурсов"
        if 'md5(row(x."id", x."title")::text)' not in log:
            return "сверяются не те столбцы, что были до миграций"
        if "lflame-backend:latest" in log:
            return "репетиция использует рабочую метку latest"
    return None


def approved():
    """Каждый разовый скрипт в репозитории согласован, и согласован именно в нынешнем виде"""
    lines = (src / "infra/scripts/approved-migrations.txt").read_text().splitlines()
    for f in sorted((src / "apps/backend/src/migration-scripts").glob("*.ts")):
        if f"{f.stem} {hashlib.sha256(f.read_bytes()).hexdigest()}" not in lines:
            return f"{f.name} нет в approved-migrations.txt или он изменился"
    return None


CHECKS = ("ok", "pricefail", "priceempty", "race", "netrace", "guardfail", "existing", "gitfail", "bigcms", "changed", "extra", "missingpayments",
          "neworder", "changedhead", "triggerfail", "locked", "anyapproved")
ROLLBACKS = ("rollback", "newlabel", "sfdead", "wrongimage", "stalepages", "lockedrollback", "terminalrollback", "auto", "autotwo", "autotwice", "autofinish",
             "unfinished", "untouched", "nothing", "list", "rbsame", "rbverified", "rbtrial", "rbtrialfail", "rbtrialchanged", "rbincompatible", "rbforbidden")
DEPLOYS = tuple(dict.fromkeys(DEPLOYED + LATE + BEFORE_CHANGES))


def safe(job):
    f, name = job
    try:
        return f(name) if name else f()
    except subprocess.TimeoutExpired:
        return "скрипт завис"
    except Exception as e:
        return f"ошибка теста: {e!r}"


if __name__ == "__main__":
    jobs = [(approved, "")] + [(f, n) for f, names in ((run_check, CHECKS), (run_rollback, ROLLBACKS), (run_deploy, DEPLOYS)) for n in names]
    if args:
        jobs = [j for j in jobs if j[1] in args]
    failed = 0
    with ThreadPoolExecutor(max(2, os.cpu_count() or 2)) as pool:
        for (f, name), error in zip(jobs, pool.map(safe, jobs)):
            print("FAIL" if error else "PASS", f.__name__.removeprefix("run_"), name, error or "", flush=True)
            failed += bool(error)
    print(f"Прошло {len(jobs) - failed} из {len(jobs)}")
    sys.exit(int(failed > 0))
