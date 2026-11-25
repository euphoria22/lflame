"""
Фото товаров как у фотографа (сервис внутри сервера, наружу не открыт): фон #eaeaea, пропорция 3:4,
вещь по центру и стандартного размера (одежда крупнее, аксессуары мельче). Всё нужное делается за один раз.
POST /process?kind=clothes|small[&rest=1][&force=1] — тело: картинка (jpg/png/webp). Ответ — JSON:
  action: skip    — фото уже как у фотографа, ничего не меняем
          fit     — фон почти наш: подгоняем его ровно под #eaeaea, вещь — по центру и в стандартный размер, 3:4
          cut     — однотонный фон другого цвета: вырезаем вещь и ставим на наш фон, размер как у фотографа
          crop    — фото на модели или в интерьере: фон не трогаем, только обрезаем до 3:4 (без полос)
          pad     — (rest=1) вещь сливается с фоном: фон не меняем, только продолжаем его по краям до 3:4
          review  — (первое фото) вещь сливается с фоном (белое на белом): не трогаем, нужен человек
  image: новая картинка в base64 (JPEG), если фото изменено.
"""
import base64, io, json, os
from http.server import BaseHTTPRequestHandler, HTTPServer

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageFilter, ImageOps
from rembg import new_session, remove

BG = tuple(int(os.environ.get("PHOTO_BG", "eaeaea")[i:i + 2], 16) for i in (0, 2, 4))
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


def match_bg(im: Image.Image, bgc) -> Image.Image:
    """Фон почти наш (#ececec, #e8e8e8): сдвигаем цвета, чтобы фон стал ровно #eaeaea, как на остальных фото.
    Разница в 1–3%, на вещи не заметна, зато в сетке каталога нет вещей «чуть светлее» соседних"""
    k = np.array(BG, dtype=float) / np.maximum(bgc, 1)
    a = np.clip(np.asarray(im, dtype=float) * k, 0, 255).astype(np.uint8)
    return Image.fromarray(a)


def crop(im: Image.Image) -> Image.Image:
    w, h = im.size
    if w / h > RATIO:
        W = round(h * RATIO); x = (w - W) // 2
        return im.crop((x, 0, x + W, h))
    H = round(w / RATIO); y = (h - H) // 2
    return im.crop((0, y, w, y + H))


# Размер вещи в кадре — как у фотографа: одежда до 76% ширины и 68% высоты,
# аксессуары (шапки, сумки, обувь, бельё) — до 62% ширины и 50% высоты, чтобы шапка не была размером с куртку
SIZE = {"clothes": (0.76, 0.68), "small": (0.62, 0.50)}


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


def fit(im: Image.Image, bgc, spread: float, kind: str):
    """Фон почти наш: без нейросети. Фон подгоняем ровно под #eaeaea, вещь (с тенью) вырезаем прямоугольником
    и ставим по центру в стандартном размере; края прямоугольника растушёваны, стыка не видно — фон по обе стороны одинаковый.
    Возвращает None, если фото уже как у фотографа"""
    im = match_bg(im, bgc)
    a = np.asarray(im, dtype=float)
    obj = np.abs(a - np.array(BG)).max(axis=2) > max(14, spread + 6)
    # Одиночные шумные пиксели не считаем вещью
    rows, cols = np.where(obj.sum(axis=1) > 2)[0], np.where(obj.sum(axis=0) > 2)[0]
    if len(rows) < 10 or len(cols) < 10:
        return None, "вещь не найдена на фото"
    y0, y1, x0, x1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
    H = min(MAX_H, max(1200, im.height)); W = round(H * RATIO)
    wmax, hmax = SIZE.get(kind, SIZE["clothes"])
    k = min(W * wmax / (x1 - x0), H * hmax / (y1 - y0))
    # Уже как у фотографа: 3:4, фон наш, размер и положение почти стандартные
    k0 = min(im.width * wmax / (x1 - x0), im.height * hmax / (y1 - y0))
    cx, cy = (x0 + x1) / 2 / im.width, (y0 + y1) / 2 / im.height
    if abs(im.width / im.height - RATIO) < 0.004 and 0.93 <= k0 <= 1.07 and abs(cx - 0.5) < 0.03 and abs(cy - 0.5) < 0.04 \
            and float(np.abs(bgc - np.array(BG)).max()) <= 2:
        return None, None
    m = round(0.03 * max(x1 - x0, y1 - y0))  # запас вокруг вещи — мягкая тень
    box = (max(0, x0 - m), max(0, y0 - m), min(im.width, x1 + m), min(im.height, y1 + m))
    part = im.crop(box)
    part = part.resize((max(1, round(part.width * k)), max(1, round(part.height * k))), Image.LANCZOS)
    canvas = Image.new("RGB", (W, H), BG)
    pos = (round(W / 2 - ((x0 + x1) / 2 - box[0]) * k), round(H / 2 - ((y0 + y1) / 2 - box[1]) * k))
    mask = Image.new("L", part.size, 0)
    f = max(2, round(m * k * 0.6))
    mask.paste(255, (f, f, max(f + 1, part.width - f), max(f + 1, part.height - f)))
    canvas.paste(part, pos, mask.filter(ImageFilter.GaussianBlur(f / 2)))
    return canvas, None


def process(data: bytes, force: bool = False, rest: bool = False, kind: str = "clothes") -> dict:
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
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
    # Студийное фото: край кадра — один фон (допускаются тень и градиент), вещь в край не упирается.
    # У фото на модели или в интерьере край заметно отличается от фона
    studio = far < 0.02 and bgc.mean() > 140
    if not studio:
        # Крупный план на почти нашем фоне (вещь упирается в край) — подгоняем только цвет фона
        near = far < 0.5 and float(np.abs(bgc - np.array(BG)).max()) <= 12
        shifted = near and float(np.abs(bgc - np.array(BG)).max()) > 2
        if shifted:
            im = match_bg(im, bgc)
        if ratio_ok:
            return {"action": "fit", "image": to_jpeg(im)} if shifted else {"action": "skip"}
        return {"action": "crop", "image": to_jpeg(crop(im))}
    # Фон почти наш (#e6e6e6–#f0f0f0, ровный) — подгоняем без нейросети
    if sd < 4 and float(np.abs(bgc - np.array(BG)).max()) <= 12:
        res, why = fit(im, bgc, spread, kind)
        if res is not None:
            return {"action": "fit", "image": to_jpeg(res)}
        if why is None:
            return {"action": "skip"}
    res, why = cut(im, bgc, spread, kind)
    if res is not None:
        return {"action": "cut", "image": to_jpeg(res)}
    # Вещь сливается с фоном: первое фото — человеку, остальные — только 3:4, фон по краям продолжаем
    if not rest:
        return {"action": "review", "reason": why}
    return {"action": "skip"} if ratio_ok else {"action": "pad", "image": to_jpeg(extend(im))}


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
            body = json.dumps(process(self.rfile.read(n), force="force=1" in query, rest="rest=1" in query or "mode=ratio" in query, kind="small" if "kind=small" in query else "clothes")).encode()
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
