"""
Фото товаров (сервис внутри сервера, наружу не открыт). Запускается только из админки (кнопка «Проверить сейчас»).
Правила:
  • все фото товара — только 3:4, если они не 3:4 (однотонный фон продолжаем по краям, остальное обрезаем по центру);
  • первое фото, если это предметная съёмка (на фото нет человека):
      фон фотографа (почти #eaeaea) — вещь по общей сетке (размер и положение), фон не вырезаем;
      фон заметно другой — нейросеть вырезает вещь и ставит на наш фон по сетке;
  • первое фото с человеком (нашли лицо) — только 3:4.
POST /process?kind=clothes|small[&rest=1][&force=1][&bg=eaeaea&w=0.76&h=0.68&align=1&cut=1&crop=1]
  action: skip | align | cut | pad | crop | review; image — новая картинка (base64 JPEG), если фото изменено.
"""
import base64, io, json, os
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter, ImageOps
import cv2
from rembg import new_session, remove

BG = DEFAULT_BG = tuple(int(os.environ.get("PHOTO_BG", "eaeaea")[i:i + 2], 16) for i in (0, 2, 4))
RATIO = 3 / 4
MAX_H = 2000
# Сайт важнее: нейросеть берёт не больше PHOTO_THREADS ядер и не держит лишнюю память между фото
_opts = ort.SessionOptions()
_opts.intra_op_num_threads = _opts.inter_op_num_threads = int(os.environ.get("PHOTO_THREADS", "1"))
_opts.enable_cpu_mem_arena = False
session = new_session("isnet-general-use", sess_opts=_opts)


def border_stats(im: Image.Image):
    """Цвет фона по краю кадра, разброс (тень, градиент) и доля края, сильно отличающегося от фона (модель, интерьер)"""
    a = np.asarray(im.resize((200, int(200 * im.height / im.width)) if im.width else im.size), dtype=float)
    b = np.concatenate([a[:6].reshape(-1, 3), a[-6:].reshape(-1, 3), a[:, :6].reshape(-1, 3), a[:, -6:].reshape(-1, 3)])
    med = np.median(b, axis=0)
    d = np.abs(b - med).max(axis=1)
    return med, float(np.mean(np.std(b, axis=0))), float(np.mean(d > 25)), float(np.percentile(d, 99))


def to_jpeg(im: Image.Image) -> str:
    if im.height > MAX_H:
        im = im.resize((round(im.width * MAX_H / im.height), MAX_H), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90, optimize=True, progressive=True)
    return base64.b64encode(buf.getvalue()).decode()


def extend(im: Image.Image) -> Image.Image:
    """До 3:4, продолжая крайние пиксели фона (градиент и тень без видимого стыка), стык слегка размыт"""
    a = np.asarray(im)
    h, w = a.shape[:2]
    if w / h > RATIO:
        add = round(w / RATIO) - h; top = add // 2
        b = np.pad(a, ((top, add - top), (0, 0), (0, 0)), mode="edge")
    else:
        add = round(h * RATIO) - w; left = add // 2
        b = np.pad(a, ((0, 0), (left, add - left), (0, 0)), mode="edge")
    out = Image.fromarray(b)
    # Полосы-продолжения размываем вдоль, чтобы не было «потёков» от отдельных пикселей края
    soft = out.filter(ImageFilter.GaussianBlur(12))
    mask = Image.new("L", out.size, 255)
    if w / h > RATIO:
        mask.paste(0, (0, top, w, top + h))
    else:
        mask.paste(0, (left, 0, left + w, h))
    out.paste(soft, (0, 0), mask.filter(ImageFilter.GaussianBlur(6)))
    return out


def crop(im: Image.Image) -> Image.Image:
    w, h = im.size
    if w / h > RATIO:
        W = round(h * RATIO); x = (w - W) // 2
        return im.crop((x, 0, x + W, h))
    H = round(w / RATIO); y = (h - H) // 2
    return im.crop((0, y, w, y + H))


# Размер вещи в кадре — одинаковый для одежды и аксессуаров (обувь, шапки и сумки не уменьшаем):
# до 76% ширины и 68% высоты кадра — как у фотографа (настраивается в админке, в том числе по категориям)
DEFAULT_SIZE = (0.76, 0.68)
SIZE = {"clothes": DEFAULT_SIZE, "small": DEFAULT_SIZE}


def place(item: Image.Image, im: Image.Image, kind: str) -> Image.Image:
    H = min(MAX_H, max(1200, im.height)); W = round(H * RATIO)
    wmax, hmax = SIZE.get(kind, SIZE["clothes"])
    k = min(W * wmax / item.width, H * hmax / item.height)
    item = item.resize((max(1, round(item.width * k)), max(1, round(item.height * k))), Image.LANCZOS)
    canvas = Image.new("RGB", (W, H), BG)
    canvas.paste(item, ((W - item.width) // 2, (H - item.height) // 2), item)
    return canvas


def cut(im: Image.Image, bgc, spread: float = 0, kind: str = "clothes"):
    out = remove(im, session=session, post_process_mask=True)
    alpha = np.asarray(out.split()[-1])
    # Проверка: всё, что заметно отличается от фона по цвету, должно попасть в маску нейросети
    rgb = np.asarray(im, dtype=float)
    # Порог выше тени и градиента фона, чтобы они не считались товаром
    obj = np.abs(rgb - bgc).max(axis=2) > max(18, spread + 10)
    lost = (obj & (alpha < 128)).sum() / max(1, obj.sum())
    ys, xs = np.where(alpha > 20)
    if lost > 0.12 or len(ys) < 500:
        return None, f"товар сливается с фоном ({round(lost * 100)}% не распознано)"
    item = out.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    canvas = place(item, im, kind)
    return canvas, None


def align(im: Image.Image, kind: str):
    """Фото фотографа — по общей сетке без вырезания фона: нейросеть только находит вещь (с рукавами и тенью — целиком),
    дальше всё фото масштабируется и сдвигается, чтобы вещь стала стандартного размера и по центру кадра 3:4.
    Если фото уменьшается — недостающий фон продолжаем по краям (как у extend). None — уже по сетке или вещь не найдена"""
    alpha = np.asarray(remove(im, session=session, only_mask=True, post_process_mask=True))
    ys, xs = np.where(alpha > 20)
    if len(ys) < 500:
        return None
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    H = min(MAX_H, max(1200, im.height)); W = round(H * RATIO)
    wmax, hmax = SIZE.get(kind, SIZE["clothes"])
    k = min(W * wmax / (x1 - x0), H * hmax / (y1 - y0))
    # Уже по сетке: 3:4, размер и положение почти стандартные
    k0 = min(im.width * wmax / (x1 - x0), im.height * hmax / (y1 - y0))
    cx, cy = (x0 + x1) / 2 / im.width, (y0 + y1) / 2 / im.height
    if abs(im.width / im.height - RATIO) < 0.004 and 0.95 <= k0 <= 1.05 and abs(cx - 0.5) < 0.03 and abs(cy - 0.5) < 0.04:
        return None
    sw, sh = max(1, round(im.width * k)), max(1, round(im.height * k))
    a = np.asarray(im.resize((sw, sh), Image.LANCZOS))
    ox = round(W / 2 - (x0 + x1) / 2 * k); oy = round(H / 2 - (y0 + y1) / 2 * k)
    # Окно кадра W×H в координатах увеличенного фото; чего не хватает — продолжаем краевым фоном
    left, top = max(0, ox), max(0, oy)
    right, bottom = max(0, W - (ox + sw)), max(0, H - (oy + sh))
    b = np.pad(a, ((top, bottom), (left, right), (0, 0)), mode="edge")
    sx, sy = max(0, -ox), max(0, -oy)
    out = Image.fromarray(b[sy:sy + H, sx:sx + W])
    if left or top or right or bottom:
        # Продолженный фон слегка размываем, чтобы не было «потёков» от отдельных пикселей края
        soft = out.filter(ImageFilter.GaussianBlur(12))
        mask = Image.new("L", out.size, 255)
        mask.paste(0, (max(0, ox), max(0, oy), min(W, ox + sw), min(H, oy + sh)))
        out.paste(soft, (0, 0), mask.filter(ImageFilter.GaussianBlur(6)))
    return out


# Лица: фронтальные и в профиль (детектор OpenCV, без нейросети) — признак фото на модели
_faces = [cv2.CascadeClassifier(cv2.data.haarcascades + n) for n in ("haarcascade_frontalface_default.xml", "haarcascade_profileface.xml")]


def has_person(im: Image.Image) -> bool:
    g = im.convert("L"); g.thumbnail((800, 800))
    a = np.asarray(g)
    m = max(24, int(min(a.shape) * 0.06))
    return any(len(c.detectMultiScale(a, 1.1, 6, minSize=(m, m))) for c in _faces)


def ratio_only(im: Image.Image, crop_on: bool = True) -> dict:
    """Только 3:4: однотонный фон продолжаем по краям (ничего не отрезаем), иначе — обрезка по центру"""
    if abs(im.width / im.height - RATIO) < 0.004:
        return {"action": "skip"}
    _bgc, _sd, far, _spread = border_stats(im)
    if far < 0.02:
        return {"action": "pad", "image": to_jpeg(extend(im))}
    return {"action": "crop", "image": to_jpeg(crop(im))} if crop_on else {"action": "skip"}


def process(data: bytes, force: bool = False, rest: bool = False, kind: str = "clothes",
            align_on: bool = True, cut_on: bool = True, crop_on: bool = True) -> dict:
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    # Остальные фото товара — только 3:4, больше ничего
    if rest:
        return ratio_only(im, crop_on)
    bgc, sd, far, spread = border_stats(im)
    ratio_ok = abs(im.width / im.height - RATIO) < 0.004
    # Менеджер нажал «Заменить фон всё равно»: без проверки, что вещь не слилась с фоном
    if force:
        out = remove(im, session=session, post_process_mask=True)
        alpha = np.asarray(out.split()[-1]); ys, xs = np.where(alpha > 20)
        if len(ys) < 500:
            return {"action": "review", "reason": "вещь не найдена на фото"}
        item = out.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
        return {"action": "cut", "image": to_jpeg(place(item, im, kind))}
    # Первое фото с человеком — только 3:4 (сетку и замену фона делаем лишь для предметной съёмки)
    if has_person(im):
        return ratio_only(im, crop_on)
    # Фото фотографа: ровный фон почти #eaeaea — фон не вырезаем, приводим к общей сетке целиком (align).
    # Крупный план (вещь упирается в край кадра) не уменьшаем — только дополняем фоном до 3:4
    photographer = sd < 6 and float(np.abs(bgc - np.array(BG)).max()) <= 8 and far < 0.5
    if photographer:
        if far < 0.02 and align_on:
            res = align(im, kind)
            if res is not None:
                return {"action": "align", "image": to_jpeg(res)}
        return {"action": "skip"} if ratio_ok else {"action": "pad", "image": to_jpeg(extend(im))}
    # Студийное фото на другом однотонном фоне (край кадра — один фон, вещь в край не упирается) — нейросеть
    studio = far < 0.02 and bgc.mean() > 140
    if studio and cut_on:
        res, why = cut(im, bgc, spread, kind)
        if res is not None:
            return {"action": "cut", "image": to_jpeg(res)}
        return {"action": "review", "reason": why}
    if studio:
        # Замена фона выключена в настройках — только 3:4, фон продолжаем по краям
        return {"action": "skip"} if ratio_ok else {"action": "pad", "image": to_jpeg(extend(im))}
    # Модель, интерьер, улица: фон не трогаем, только 3:4 (если обрезка включена)
    if ratio_ok or not crop_on:
        return {"action": "skip"}
    return {"action": "crop", "image": to_jpeg(crop(im))}


def apply_settings(q: dict) -> None:
    """Настройки из админки на этот запрос: цвет фона и размер вещи (сервис обрабатывает фото по одному)"""
    global BG, SIZE
    bg = q.get("bg", ["eaeaea"])[0]
    BG = tuple(int(bg[i:i + 2], 16) for i in (0, 2, 4)) if len(bg) == 6 and all(c in "0123456789abcdefABCDEF" for c in bg) else DEFAULT_BG
    try:
        w = min(0.95, max(0.3, float(q.get("w", [DEFAULT_SIZE[0]])[0])))
        h = min(0.95, max(0.3, float(q.get("h", [DEFAULT_SIZE[1]])[0])))
    except ValueError:
        w, h = DEFAULT_SIZE
    SIZE = {"clothes": (w, h), "small": (w, h)}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path == "/health" else 404); self.end_headers(); self.wfile.write(b"ok")

    def do_POST(self):
        path, _, query = self.path.partition("?")
        if path != "/process":
            self.send_response(404); self.end_headers(); return
        n = int(self.headers.get("content-length", "0"))
        if not 0 < n <= 30_000_000:
            self.send_response(413); self.end_headers(); return
        try:
            q = parse_qs(query)
            apply_settings(q)
            flag = lambda k: q.get(k, ["1"])[0] != "0"
            body = json.dumps(process(self.rfile.read(n), force="force=1" in query, rest="rest=1" in query or "mode=ratio" in query,
                                      kind="small" if "kind=small" in query else "clothes",
                                      align_on=flag("align"), cut_on=flag("cut"), crop_on=flag("crop"))).encode()
            self.send_response(200)
        except Exception as e:  # битая картинка и т. п.
            body = json.dumps({"action": "review", "reason": f"не удалось открыть фото: {e}"[:200]}).encode()
            self.send_response(200)
        self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(body))); self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    # По одному фото за раз: нейросети хватает одного процесса, память не растёт
    HTTPServer(("0.0.0.0", int(os.environ.get("PORT", "8000"))), Handler).serve_forever()
