"""Genera data/datos.js con conteos agregados (sin nombres, DNI ni filas individuales)
a partir de las copias limpias de MGPP y MCPRI.

Uso: python3 -I build_data.py <carpeta_excel> <salida_datos.js>
"""
import json
import math
import re
import sys
from collections import defaultdict
from datetime import date

import pandas as pd

SRC = sys.argv[1]
OUT = sys.argv[2]
CORTE = (2026, 2)  # semestre de corte de los datos

ETAPAS = [
    "No interesado", "No candidato", "No postulante", "No admitido",
    "Admitido no matriculado", "Estudiante activo", "Egresado", "No matriculado (2026-2)",
]

NOTA_CATS = ["Excelente (18-20)", "Muy bueno (15-17)", "Bueno (12-14)", "Regular (10-11)",
             "Deficiente (1-9)", "Muy deficiente (0)", "Sin dato"]
SIN = "Sin dato"


def s(v):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    t = str(v).strip()
    return t if t and t.lower() not in ("nan", "none", "-") else None


def num(v):
    t = s(v)
    if t is None:
        return None
    try:
        return float(t.replace(",", "."))
    except ValueError:
        return None


def nota_cat(v):
    x = num(v)
    if x is None or x == 999:
        return SIN
    r = math.floor(x + 0.5)
    if r >= 18: return NOTA_CATS[0]
    if r >= 15: return NOTA_CATS[1]
    if r >= 12: return NOTA_CATS[2]
    if r >= 10: return NOTA_CATS[3]
    if r >= 1: return NOTA_CATS[4]
    return NOTA_CATS[5]


def bins(x, edges, labels):
    for e, l in zip(edges, labels):
        if x < e:
            return l
    return labels[-1]


SOLES_LAB = ["Hasta 2,5 mil", "2,5 a 5 mil", "5 a 10 mil", "10 a 15 mil",
             "15 a 20 mil", "20 mil a más", SIN]


def soles_cat(v):
    x = num(v)
    if x is None or x <= 0:
        return SIN
    return bins(x, [2500, 5000, 10000, 15000, 20000], SOLES_LAB[:-1])


EDAD_LAB = ["<26", "26-30", "31-35", "36-40", "41-45", "46-50", "51-55", "56-60", "61+", SIN]


def edad_cat(v):
    x = num(v)
    if x is None or x <= 0:
        return SIN
    return bins(x, [26, 31, 36, 41, 46, 51, 56, 61], EDAD_LAB[:-1])


ANIOS_LAB = ["0-9", "10-19", "20-29", "30-39", "40 a más", SIN]


def anios_cat(v):
    x = num(v)
    if x is None or x < 0:
        return SIN
    return bins(x, [10, 20, 30, 40], ANIOS_LAB[:-1])


CRA_LAB = ["0-10", "11-20", "21-30", "31-40", "41-50", "51-60", "61-70", "71 a más", SIN]


def craest_cat(v):
    x = num(v)
    if x is None or x == 999:
        return SIN
    return bins(x, [10.5, 20.5, 30.5, 40.5, 50.5, 60.5, 70.5], CRA_LAB[:-1])


ECAP_LAB = ["0", "1-39", "40-49", "50-59", "60-69", "70 a más", SIN]


def ecap_cat(v):
    x = num(v)
    if x is None:
        return SIN
    if x == 0:
        return "0"
    return bins(x, [40, 50, 60, 70], ECAP_LAB[1:-1])


def escala(v):
    x = num(v)
    if x is None:
        return SIN
    return ("%g" % x)


def sem_add(adm, k):
    y, p = int(adm[:4]), int(adm[-1])
    idx = y * 2 + (p - 1) + k
    return "%d-%d" % (idx // 2, idx % 2 + 1)


def elapsed(adm):
    y, p = int(adm[:4]), int(adm[-1])
    return (CORTE[0] * 2 + CORTE[1]) - (y * 2 + p) + 1


def etapa_de(row, e5first, e5last):
    e1, e2, e3, e4 = row["E1"], row["E2"], row["E3"], row["E4"]
    if e1 == "No Interesados": return "No interesado"
    if e2 == "No Candidatos": return "No candidato"
    if e3 == "No Postulantes": return "No postulante"
    if e4 == "No Admitido": return "No admitido"
    f = s(row[e5first]) or ""
    if not f.startswith("Matriculados"):
        return "Admitido no matriculado"
    last = s(row[e5last]) or ""
    if last.startswith("Egresado"): return "Egresado"
    if last.startswith("Matriculados"): return "Estudiante activo"
    return "No matriculado (2026-2)"


def tray_status(v):
    t = s(v) or ""
    if t.startswith("Matriculados"): return "Matriculado"
    if t.startswith("No Matriculados"): return "No matriculado"
    if t.startswith("Egresado"): return "Egresado"
    if t.startswith("Pendiente"): return "Pendiente"
    return None


class Agg:
    def __init__(self):
        self.keys = []
        self.kidx = {}
        self.dims = defaultdict(lambda: defaultdict(int))
        self.nums = defaultdict(lambda: defaultdict(lambda: [0.0, 0]))
        self.tray = defaultdict(int)

    def k(self, adm, mod, et):
        key = (adm or SIN, mod or SIN, et or SIN)
        if key not in self.kidx:
            self.kidx[key] = len(self.keys)
            self.keys.append(key)
        return self.kidx[key]

    def add(self, dim, k, cat):
        self.dims[dim][(k, cat if cat is not None else SIN)] += 1

    def addnum(self, metric, k, x):
        if x is None:
            return
        a = self.nums[metric][k]
        a[0] += x
        a[1] += 1

    def out(self):
        return {
            "keys": [list(k) for k in self.keys],
            "dims": {d: [[k, c, n] for (k, c), n in sorted(v.items(), key=lambda t: (t[0][0], str(t[0][1])))]
                     for d, v in self.dims.items()},
            "nums": {m: [[k, round(a[0], 4), a[1]] for k, a in sorted(v.items())] for m, v in self.nums.items()},
            "tray": [[k, i, st, n] for (k, i, st), n in sorted(self.tray.items())],
        }


def find_col(df, *pats):
    for p in pats:
        for c in df.columns:
            if re.sub(r"\s+", " ", str(c)).strip().lower().startswith(p.lower()):
                return c
    return None


def sheet(xl, name):
    for sn in xl.sheet_names:
        if sn.strip() == name:
            return xl.parse(sn, dtype=str)
    raise KeyError(name)


def build(prog, path, pendientes):
    xl = pd.ExcelFile(path)
    A = Agg()
    checks = {}

    d = sheet(xl, "Datos")
    idc = "Codigo_P" if "Codigo_P" in d.columns else "Codigo"
    d = d.rename(columns={find_col(d, "E1"): "E1", find_col(d, "E2"): "E2",
                          find_col(d, "E3"): "E3", find_col(d, "E4"): "E4"})
    e5 = [c for c in d.columns if str(c).startswith("E5")]
    has_mod = "Modulo" in d.columns
    d["_mod"] = d["Modulo"] if has_mod else None
    d["_et"] = d.apply(lambda r: etapa_de(r, e5[0], e5[-1]), axis=1)
    d["_k"] = [A.k(a, m, e) for a, m, e in zip(d["Admisión"], d["_mod"], d["_et"])]
    for k in d["_k"]:
        A.add("embudo", k, "n")

    # trayectoria por semestre de estudio (solo semestres transcurridos hasta 2026-2)
    mism = 0
    for _, r in d.iterrows():
        if r["_et"] in ("Admitido no matriculado", "Estudiante activo", "Egresado", "No matriculado (2026-2)"):
            n = min(elapsed(r["Admisión"]), len(e5))
            for i in range(n):
                st = tray_status(r[e5[i]])
                if st is None:
                    continue
                v = s(r[e5[i]])
                m = re.search(r"(\d{4}-\d)", v or "")
                if m and m.group(1) != sem_add(r["Admisión"], i):
                    mism += 1
                A.tray[(r["_k"], i, st)] += 1
    checks["trayectoria_semestre_no_coincide"] = mism

    # índices de unión hacia Datos
    by_code_adm = {}
    by_code = {}
    for c, a, k in zip(d[idc], d["Admisión"], d["_k"]):
        by_code_adm.setdefault((s(c), s(a)), k)
        by_code.setdefault(s(c), k)
    by_dni_adm = {}
    if "DNI" in d.columns:
        for c, a, k in zip(d["DNI"], d["Admisión"], d["_k"]):
            by_dni_adm.setdefault((s(c), s(a)), k)
    key_of = A.keys

    def kfor(code, adm, extra=None):
        code, adm = s(code), s(adm)
        if (code, adm) in by_code_adm:
            return by_code_adm[(code, adm)]
        if extra and (code, adm) in extra:
            return extra[(code, adm)]
        if adm is None and code in by_code:
            return by_code[code]
        return None

    def kfallback(adm, mod=None, et=None):
        return A.k(adm, mod, et)

    # ---------- Perfil sociodemográfico ----------
    so = sheet(xl, "P_Sociodemográfico")
    sid = "Codigo_P" if "Codigo_P" in so.columns else "Codigo"
    shifted = set(str(x) for x in pendientes.loc[
        (pendientes["Archivo"] == prog) & (pendientes["Problema"].str.startswith("Fila desplazada")), "Fila Excel"])
    miss = 0
    coords = {}
    for i, r in so.iterrows():
        k = kfor(r[sid], r["ADMISION"])
        if k is None:
            miss += 1
            k = kfallback(r["ADMISION"], r.get("Modulo"), None)
        A.add("so_edad", k, edad_cat(r["Edad"]))
        A.addnum("so_edad", k, num(r["Edad"]) if (num(r["Edad"]) or 0) > 0 else None)
        A.add("so_escala", k, s(r["ESCALA"]))
        A.add("so_genero", k, s(r["Genero"]))
        A.add("so_hijos", k, s(r["Hijos Dependientes"]))
        A.add("so_vivienda", k, s(r["Tenencia de Vivienda"]))
        A.add("so_civil", k, s(r["Estado Civil (Alumno o Padre)"]))
        A.add("so_ingreso", k, soles_cat(r["Ingreso familiar total"]))
        egr = r["Egreso familiar total"] if str(i + 2) not in shifted else None
        A.add("so_egreso", k, soles_cat(egr))
        dep = s(r["Departamento Residencia"])
        A.add("so_depto", k, dep)
        reg = SIN if dep is None else ("Lima" if dep == "Lima" else ("Callao" if dep == "Callao" else "Otras regiones"))
        A.add("so_region", k, reg)
        la, lo = num(r["Latitud Resid"]), num(r["Longitud Resid"])
        if dep and la is not None and lo is not None:
            coords.setdefault(dep, [round(la, 4), round(lo, 4)])
    checks["socio_sin_union"] = miss
    checks["socio_filas_desplazadas_egreso_sin_dato"] = len(shifted)

    # ---------- Perfil académico / estudios / resultados ----------
    ac = sheet(xl, "P_Académico")
    aid = "Codigo_P" if "Codigo_P" in ac.columns else "Codigo"
    has_adm = "ADMISION" in ac.columns
    item_cols = [
        ("Motivación", find_col(ac, "Motivación")),
        ("Conocimiento del gobierno y políticas públicas", find_col(ac, "Conocimiento del gobierno")),
        ("Opinión sobre coyuntura política y gobierno", find_col(ac, "Opinión sobre coyuntura")),
        ("Disposición personal y académica", find_col(ac, "Disposición personal y académica (Peso")),
        ("Argumentación del problema", find_col(ac, "Argumentación del problema")),
        ("Alternativas de solución", find_col(ac, "Alternativas de solución")),
        ("Disposición personal y académica (rúbrica nueva)", find_col(ac, "Disposición personal y académica (20%)")),
        ("Comunicación verbal y escrita", find_col(ac, "Comunicación verbal")),
        ("Experiencia profesional", find_col(ac, "Experiencia profesional")),
        ("Notas del pregrado y/o maestría", find_col(ac, "Notas del pregrado")),
        ("Universidad de procedencia (puntaje)", find_col(ac, "Universidad de procedencia (")),
        ("Estudios adicionales", find_col(ac, "Estudios adicionales")),
    ]
    item_cols = [(n, c) for n, c in item_cols if c is not None]
    estudios = [("Cursos", ["Curso1", "Curso2"]), ("Diplomaturas", ["Diplomatura1", "Diplomatura2"]),
                ("Especializaciones", ["Especializacion1", "Especializacion2"]),
                ("Diplomados", ["Diplomado1", "Diplomado2"]), ("Maestrías", ["maestria1", "maestria2"]),
                ("Doctorados", ["doctorado1", "doctorado2"])]
    c_ent = find_col(ac, "Entrevista Personal ponderada")
    c_exp = find_col(ac, "Expediente Ponderado")
    c_fin = find_col(ac, "Resultado notas finales")
    c_exam = find_col(ac, "Examen escrito (25%)")
    c_ecap = find_col(ac, "ECAP (20%)")
    c_notas = "Notas" if "Notas" in ac.columns else None
    c_carr = find_col(ac, "Carrera agrupada")
    miss = 0
    for _, r in ac.iterrows():
        k = kfor(r[aid], r["ADMISION"] if has_adm else None)
        if k is None:
            miss += 1
            k = kfallback(r["ADMISION"] if has_adm else None)
        A.add("ac_top", k, s(r["Top"]))
        A.add("ac_univ", k, s(r["Universidad de procedencia"]))
        A.add("ac_tipo", k, s(r["Universidad tipo"]))
        A.add("ac_prof", k, s(r["Profesion"]))
        if c_carr:
            A.add("ac_carrera", k, s(r[c_carr]))
        A.add("ac_grado", k, s(r["Máximo grado obtenido"]))
        A.add("ac_anios", k, anios_cat(r["Hace cuántos años obtuvo su último grado académico"]))
        for tipo, cols in estudios:
            for c in cols:
                if c in ac.columns and s(r[c]):
                    org = s(r.get(c + "_Organizacion")) or SIN
                    A.add("es_" + tipo, k, org)
                    y = num(r.get(c + "_Año"))
                    A.add("esy_" + tipo, k, "%s¦%s" % (int(y) if y else SIN, org))
        # resultados intermedios (solo quienes tienen puntaje registrado)
        for n_, c in item_cols:
            v = num(r[c])
            if v is not None:
                A.add("ri_" + n_, k, escala(v))
        if c_exam and num(r[c_exam]) is not None:
            A.add("ri_Examen escrito (nota)", k, nota_cat(r[c_exam]))
        if c_ecap and num(r[c_ecap]) is not None:
            A.add("ri_ECAP (puntaje)", k, ecap_cat(r[c_ecap]))
        if c_notas and s(r[c_notas]):
            A.add("ri_Promedio de notas de pregrado", k, nota_cat(r[c_notas]) if num(r[c_notas]) is not None and num(r[c_notas]) <= 20 else SIN)
        for m, c in [("Entrevista", c_ent), ("Expediente", c_exp), ("Examen escrito", c_exam), ("Nota final", c_fin)]:
            v = num(r[c]) if c else None
            if v is not None and 0 < v <= 20:
                A.addnum("ac_" + m, k, v)
    checks["academico_sin_union"] = miss

    # ---------- Perfil laboral ----------
    la = sheet(xl, "P_Laboral")
    lid = "Codigo_P" if "Codigo_P" in la.columns else "Codigo"
    ladm = "ADMISION" if "ADMISION" in la.columns else "Admisión"
    miss = 0
    MINC = 5  # centros con menos de 5 personas se agrupan (evita identificar personas)
    ctot = la["Centro de Trabajo"].map(s).value_counts()
    OTROS = "Otros centros (menos de %d personas c/u)" % MINC
    gen = set(pendientes.loc[(pendientes["Archivo"] == prog) &
                             (pendientes["Problema"].str.startswith("Centro de trabajo genérico")), "Valor"].astype(str))
    for _, r in la.iterrows():
        code = s(r[lid])
        k = kfor(code, r[ladm])
        if k is None and code and "-" in code:
            k = by_dni_adm.get((code.split("-")[0], s(r[ladm])))
        if k is None:
            miss += 1
            k = kfallback(r[ladm])
        ct = s(r["Centro de Trabajo"])
        if ct is not None and ctot.get(ct, 0) < MINC:
            ct = OTROS
        A.add("la_centro", k, ct)
        A.add("la_exp", k, escala(num(r["Experiencia profesional"])) if num(r["Experiencia profesional"]) is not None else SIN)
        A.add("la_org", k, s(r[find_col(la, "Tipo de organización")]))
        A.add("la_poder", k, s(r["Tipo de poder"]))
        A.add("la_organismo", k, s(r["Tipo de organismo"]))
        A.add("la_minmuni", k, s(r[find_col(la, "Ministerio")]))
        A.add("la_nivel", k, s(r["Nivel cargo"]))
        A.add("la_grupo", k, s(r["Grupo Cargo"]))
        A.add("la_sector", k, s(r[find_col(la, "Sector Economico")]))
        A.add("la_actividad", k, s(r[find_col(la, "actividad Economico")]))
        A.add("la_sueldo", k, soles_cat(r["SUELDO"]))
        x = num(r["SUELDO"])
        A.addnum("la_sueldo", k, x if x and x > 0 else None)
    checks["laboral_sin_union"] = miss
    genericos = sorted(gen)

    # ---------- Desempeño académico ----------
    de = sheet(xl, "Desemp_Acad")
    did = "Codigo_P" if "Codigo_P" in de.columns else "Codigo"
    notas_cols = [c for c in de.columns if str(c).startswith("Nota")]
    mts = [c for c in de.columns if str(c).startswith("MT ")]
    miss = 0
    for _, r in de.iterrows():
        k = kfor(r[did], r["CIC_INGRESO"])
        if k is None:
            miss += 1
            adm = s(r["CIC_INGRESO"])
            last = tray_status(r[mts[-1]]) if mts else None
            et = {"Egresado": "Egresado", "Matriculado": "Estudiante activo",
                  "No matriculado": "No matriculado (2026-2)"}.get(last)
            k = kfallback(adm, None, et)
        for j, c in enumerate(notas_cols):
            A.add("de_nota%d" % j, k, nota_cat(r[c]))
        A.add("de_craest", k, craest_cat(r[find_col(de, "Craest")]))
        pr = r[find_col(de, "Promedio general")]
        A.add("de_promedio", k, nota_cat(pr))
        x = num(pr)
        A.addnum("de_promedio", k, x if x is not None and x != 999 and x > 0 else None)
        x = num(r[find_col(de, "Craest")])
        A.addnum("de_craest", k, x if x is not None and x != 999 and x > 0 else None)
        A.add("de_escala", k, s(r["ESCALA"]))
    checks["desempeno_sin_union"] = miss

    o = A.out()
    o.update({
        "periods": sorted(d["Admisión"].dropna().unique().tolist()),
        "modalities": sorted(d["Modulo"].dropna().unique().tolist()) if has_mod else None,
        "coords": coords,
        "notasLabels": [re.sub(r"\s+", " ", str(c)).replace("Nota ", "").strip().capitalize() for c in notas_cols],
        "genericos": genericos,
        "checks": checks,
        "filas": {"Datos": len(d), "P_Sociodemográfico": len(so), "P_Académico": len(ac),
                  "P_Laboral": len(la), "Desemp_Acad": len(de)},
    })
    return o


pend = pd.read_excel(f"{SRC}/Registro_de_cambios_y_pendientes.xlsx", sheet_name="Pendientes", dtype=str)
data = {
    "generado": date.today().isoformat(),
    "corte": "2026-2",
    "etapas": ETAPAS,
    "orden": {"nota": NOTA_CATS, "soles": SOLES_LAB, "edad": EDAD_LAB, "anios": ANIOS_LAB,
              "craest": CRA_LAB, "ecap": ECAP_LAB},
    "programas": {
        "MGPP": build("MGPP", f"{SRC}/MGPP_2026-2_limpio.xlsx", pend),
        "MCPRI": build("MCPRI", f"{SRC}/MCPRI_2026-2_limpio.xlsx", pend),
    },
}
for p, v in data["programas"].items():
    print(p, v["checks"], v["filas"], "keys", len(v["keys"]))
with open(OUT, "w", encoding="utf-8") as f:
    f.write("// Datos agregados (conteos). No contiene nombres, DNI ni registros individuales.\n")
    f.write("window.DATA = ")
    json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")
