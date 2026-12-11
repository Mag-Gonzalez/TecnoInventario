"""Configuración local aislada. Usar --settings=config.demo."""

from .settings import *

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "demo.sqlite3",
    }
}
DEMO = True
ROOT_URLCONF = "config.demo_urls"
