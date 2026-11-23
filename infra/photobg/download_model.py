"""
Загрузка нейросети при сборке: с докачкой после обрыва, повторами и проверкой контрольной суммы.
GitHub с сервера в России бывает медленным — стандартный загрузчик rembg обрывается через 30 секунд.
Если файл уже лежит в infra/photobg/models (положили вручную), он просто проверяется.
"""
import hashlib, os, sys, time, urllib.request

NAME = "isnet-general-use.onnx"
MD5 = "fc16ebd8b0c10d971d3513d564d01e29"
URLS = [f"https://github.com/danielgatis/rembg/releases/download/v0.0.0/{NAME}"]
DEST = os.path.join(os.environ.get("U2NET_HOME", "/models"), NAME)


def md5(path):
    h = hashlib.md5()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(url):
    have = os.path.getsize(DEST) if os.path.exists(DEST) else 0
    req = urllib.request.Request(url, headers={"Range": f"bytes={have}-"} if have else {})
    with urllib.request.urlopen(req, timeout=120) as r, open(DEST, "ab" if have and r.status == 206 else "wb") as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)


os.makedirs(os.path.dirname(DEST), exist_ok=True)
for attempt in range(1, 11):
    if os.path.exists(DEST) and md5(DEST) == MD5:
        print("модель на месте"); sys.exit(0)
    if os.path.exists(DEST) and os.path.getsize(DEST) > 180_000_000:
        os.remove(DEST)  # файл целиком, но битый — заново
    for url in URLS:
        try:
            print(f"попытка {attempt}: {url}", flush=True)
            fetch(url)
            break
        except Exception as e:  # обрыв — докачаем со следующей попытки
            print(f"  не вышло: {e}", flush=True)
    time.sleep(min(60, attempt * 10))
if os.path.exists(DEST) and md5(DEST) == MD5:
    print("модель на месте"); sys.exit(0)
sys.exit("Не удалось скачать нейросеть. Положите файл isnet-general-use.onnx в infra/photobg/models и запустите сборку снова")
