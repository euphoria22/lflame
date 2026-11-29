# Сервис замены фона первого фото товара (infra/photobg/app.py). Модель скачивается при сборке, работа — без интернета.
FROM python:3.13-slim
# NUMBA_CACHE_DIR — своя папка для заготовок numba, доступная пользователю сервиса (иначе он падает при запуске)
ENV PYTHONUNBUFFERED=1 U2NET_HOME=/models NUMBA_CACHE_DIR=/cache
# opencv — поиск лиц на первом фото (фото на модели не ставим по сетке)
RUN pip install --no-cache-dir rembg==2.0.87 onnxruntime==1.29.0 pillow==12.3.0 numpy==2.5.3 opencv-python-headless==4.11.0.86
# Модель: если уже лежит в infra/photobg/models — берём её, иначе качаем с докачкой и повторами
COPY models/ /models/
COPY download_model.py /tmp/
RUN python /tmp/download_model.py && python -c "from rembg import new_session; new_session('isnet-general-use')" \
    && chmod -R a+rX /models && mkdir -p /cache && chown -R nobody /cache
WORKDIR /app
COPY app.py .
USER nobody
EXPOSE 8000
CMD ["python", "app.py"]
