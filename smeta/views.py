"""SmetaGo sahifalari va API.

Bo'limlar:
  1. Ommaviy sahifalar  — bosh sahifa (smetalar ro'yxati — APK bosh ekrani bilan bir xil), namuna, yordam, maxfiylik
  2. Kabinet            — obyekt muharriri
  3. Obyekt amallari    — yaratish, nusxa, o'chirish, zaxiradan tiklash
  4. API                — holatni saqlash (PUT), Excel fayl
  5. Hisob              — kirish, ro'yxatdan o'tish (ixtiyoriy; mehmon hisobi avtomatik — smeta/guest.py)

Hisob-kitob brauzerda (static/smeta/js/calc.js); server faqat saqlaydi va Excel faylni formatlaydi.
"""
import json

from django.contrib import messages
from django.contrib.auth import login
from django.contrib.auth import views as auth_views
from django.http import Http404, HttpResponse, HttpResponseNotAllowed, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.utils.http import content_disposition_header
from django.views.decorators.http import require_POST

from .excel import DEMO_LIMITS, build_workbook
from .forms import RegisterForm
from .guest import ensure_user
from .i18n import current_lang, tr
from .malumotnoma import cached_reference
from .models import Obyekt

XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
DEMO_MAX_BODY = 300_000  # bayt; namuna smetasi odatda 20–60 KB


def _ref():
    """Joriy tildagi ma'lumotnoma (katalog, narxlar, xona turlari) — keshdan."""
    return cached_reference(current_lang())


def _my_obyekt(request, pk):
    """Faqat egasining obyekti; begonasiga va hisobsiz mehmonga 404."""
    if not request.user.is_authenticated:
        raise Http404
    return get_object_or_404(Obyekt, pk=pk, owner=request.user)


# ---------- 1. Ommaviy sahifalar ----------

def obyekt_list(request):
    """Bosh sahifa — "Mening smetalarim": Android ilova (offline/src/shell.html) bosh ekrani bilan bir xil.
    Mehmonga ham shu sahifa: "+ Yangi smeta" bosilganda hisob o'zi ochiladi (smeta/guest.py)."""
    return render(request, "smeta/home.html", _dash_context(request))


def app_redirect(request):
    """Eski /app/ manzili (namuna muharriri) — u yerdagi smeta ro'yxatga tushmas edi; endi "Mening smetalarim"ga."""
    return redirect("obyekt_list")


def demo(request):
    """Namuna smeta: ro'yxatdan o'tmasdan to'liq ilova. Holat faqat brauzerda saqlanadi."""
    return render(request, "smeta/app.html", {"o": None, "ref": _ref()})


def help_page(request):
    return render(request, "smeta/yordam.html")


def privacy_page(request):
    return render(request, "smeta/maxfiylik.html")


# ---------- 2. Kabinet ----------

def loyihalar(request):
    """Eski manzil (smeta loyihalari) — endi hammasi bosh sahifada."""
    return redirect("obyekt_list")


def _dash_context(request):
    """Bosh sahifa uchun obyektlar. Pol maydoni brauzerda calc.js bilan hisoblanadi — ilovadagi bilan aynan bir xil."""
    obyektlar = list(request.user.obyektlar.all()) if request.user.is_authenticated else []
    ref = _ref()
    return {
        "obyektlar": obyektlar,
        "dash": [{"id": o.pk, "name": o.name, "url": reverse("obyekt_app", args=[o.pk]),
                  "created": o.created.isoformat(), "updated": o.updated.isoformat(), "state": o.state}
                 for o in obyektlar],
        "ref": {"prices": ref["prices"]},
        "prices_updated": ref.get("pricesUpdated", ""),
    }


def obyekt_app(request, pk):
    """Obyekt muharriri: xonalar, beton, narxlar, smeta."""
    if not request.user.is_authenticated:
        return redirect("app")
    return render(request, "smeta/app.html", {"o": _my_obyekt(request, pk), "ref": _ref()})


# ---------- 3. Obyekt amallari ----------

@require_POST
def obyekt_create(request):
    """Login shart emas: mehmonga shu yerda hisob ochiladi (smeta/guest.py)."""
    is_namuna = request.POST.get("namuna") == "1"
    o = Obyekt.objects.create(
        owner=ensure_user(request),
        name=tr("Yangi obyekt"),
        state={"namuna": True} if is_namuna else {},
    )
    return redirect("obyekt_app", pk=o.pk)


@require_POST
def obyekt_copy(request, pk):
    o = _my_obyekt(request, pk)
    state = json.loads(json.dumps(o.state))
    name = f"{o.name} {tr('(nusxa)')}"[:200]
    if isinstance(state.get("obj"), dict):
        state["obj"]["name"] = name
    Obyekt.objects.create(owner=request.user, name=name, state=state)
    messages.success(request, tr("Nusxa olindi"))
    return redirect("obyekt_list")


@require_POST
def obyekt_delete(request, pk):
    _my_obyekt(request, pk).delete()
    return redirect("obyekt_list")


BACKUP_MAX_PROJECTS = 200


@require_POST
def zaxira_tiklash(request):
    """Zaxira nusxadan tiklash: Android ilova yoki sayt yaratgan .json fayl (bir xil format:
    {"app": "SmetaGo", "v": 1, "projects": [{"name", "state"}]}). Har smeta yangi obyekt bo'lib qo'shiladi."""
    try:
        data = json.loads(request.body)
        projects = data["projects"] if isinstance(data, dict) and data.get("app") == "SmetaGo" else None
        if not isinstance(projects, list):
            raise ValueError
    except (ValueError, KeyError, UnicodeDecodeError):
        return JsonResponse({"error": tr("Fayl SmetaGo zaxira nusxasi emas")}, status=400)
    owner, n = None, 0
    for p in projects[:BACKUP_MAX_PROJECTS]:
        state = p.get("state") if isinstance(p, dict) else None
        if not isinstance(state, dict) or state.get("v") != 1:
            continue
        if state.pop("__fresh", None):   # ilovada ochilmagan yangi smeta — sayt bo'sh holatdan boshlaydi
            state = {}
        name = p.get("name") if isinstance(p.get("name"), str) and p["name"].strip() else tr("Yangi obyekt")
        owner = owner or ensure_user(request)
        o = Obyekt(owner=owner, name=name.strip()[:200], state=state)
        o.sync_from_state()
        o.save()
        n += 1
    return JsonResponse({"ok": True, "count": n})


# ---------- 4. API ----------

def obyekt_state(request, pk):
    """Brauzerdagi `S` holatini o'qish (GET) va saqlash (PUT)."""
    o = _my_obyekt(request, pk)
    if request.method == "GET":
        return JsonResponse(o.state, safe=False)
    if request.method != "PUT":
        return HttpResponseNotAllowed(["GET", "PUT"])
    try:
        state = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        return JsonResponse({"error": "JSON noto'g'ri"}, status=400)
    if not isinstance(state, dict) or state.get("v") != 1:
        return JsonResponse({"error": "Holat tuzilishi noto'g'ri"}, status=400)
    o.state = state
    o.sync_from_state()
    o.save()
    return JsonResponse({"ok": True, "updated": o.updated.isoformat()})


def _xlsx_response(request, filename, **limits):
    """Brauzer yuborgan varaq modeli -> .xlsx fayl (smeta/excel.py)."""
    try:
        content = build_workbook(json.loads(request.body), **limits)
    except (ValueError, UnicodeDecodeError):
        return JsonResponse({"error": "Varaq ma'lumoti noto'g'ri"}, status=400)
    resp = HttpResponse(content, content_type=XLSX_TYPE)
    resp["Content-Disposition"] = content_disposition_header(True, filename)
    return resp


@require_POST
def obyekt_excel(request, pk):
    o = _my_obyekt(request, pk)
    return _xlsx_response(request, f"{o.name or 'Smeta'}.xlsx")


@require_POST
def demo_excel(request):
    """Namuna sahifasi uchun: hech narsa saqlanmaydi (CSRF bilan). Anonim so'rov — chegaralar qattiqroq,
    umumiy serverda CPU band qilinmasin."""
    if len(request.body) > DEMO_MAX_BODY:
        return JsonResponse({"error": "Varaq juda katta"}, status=413)
    return _xlsx_response(request, "Smeta.xlsx", **DEMO_LIMITS)


# ---------- 5. Hisob ----------

class Login(auth_views.LoginView):
    """Kirish: "Eslab qolish" belgilanmasa — sessiya brauzer yopilganda tugaydi (umumiy kompyuter uchun)."""

    def form_valid(self, form):
        response = super().form_valid(form)
        if not self.request.POST.get("remember"):
            self.request.session.set_expiry(0)
        return response


def register(request):
    if request.user.is_authenticated:
        return redirect("obyekt_list")
    form = RegisterForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        login(request, form.save(), backend="django.contrib.auth.backends.ModelBackend")
        return redirect("obyekt_list")
    return render(request, "registration/register.html", {"form": form})
