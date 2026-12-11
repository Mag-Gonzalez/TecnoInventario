from django.core.management import call_command
from django.urls import include, path
from django.views.static import serve
from django.conf import settings
from rest_framework.decorators import api_view
from rest_framework.response import Response


@api_view(["POST"])
def reiniciar(request):
    if request.data.get("confirmar") is not True:
        return Response(status=400)
    call_command("restablecer_demo")
    return Response({"ok": True})


dist = settings.BASE_DIR.parent / "frontend" / "dist"
urlpatterns = [
    path("api/demo/restablecer/", reiniciar),
    path("api/", include("inventory.urls")),
    path("", serve, {"path": "index.html", "document_root": dist}),
    path("assets/<str:path>", serve, {"document_root": dist / "assets"}),
]
