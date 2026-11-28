"""Gera a cidade da praia (inventada): assets/maps/enseada_do_sol/enseada_do_sol.json, lido por CityMap.

Enseada do Sol é uma cidade litorânea fictícia: a orla (Avenida Beira-Mar) acompanha a curva da enseada,
as ruas formam uma grade até o pé da serra e a Estrada da Serra sobe até o túnel que leva de volta a
Salto de Pirapora. O mar fica ao sul (z positivo).

Mesmo formato de tools/gerar_cidade.py (ruas, praças, construções, árvores e largada), mais:
  - postos:  o posto de combustível da cidade
  - tunel:   boca do túnel (posição e rumo para dentro) e o mapa de destino
  - litoral: linha da costa, borda da areia, pier, coqueiros, guarda-sóis, quiosques, morros, farol e
             os limites da área jogável

Uso:  python tools/gerar_praia.py   (depois: python tools/embed_assets.py, para abrir via file://)
"""
import json
import math
import random
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
SAIDA = RAIZ / "assets" / "maps" / "enseada_do_sol" / "enseada_do_sol.json"
random.seed(2026)

MEIA = 1700
CALCADA = 2.2
LARGURAS = {0: 4.2, 1: 4.0, 2: 3.8, 3: 3.3, 4: 2.8, 5: 2.3, 6: 3.2, 7: 2.0}


def costa(x):
    """Linha d'água: a enseada é mais funda no meio (z menor) e abre para o mar nas pontas."""
    return 520 + 150 * (x / 1300) ** 2


def avenida(x):
    return costa(x) - 75


XS = [-1150 + 115 * k for k in range(21)]                 # ruas norte-sul (x = 0 é a Avenida Central)
ZS = [400, 285, 170, 55, -60, -175, -290, -405]            # ruas leste-oeste
Z_NORTE = ZS[-1]
SERRA = [(0, -405), (12, -500), (60, -600), (55, -700), (-10, -790), (-55, -880), (-35, -980),
         (15, -1070), (10, -1160), (0, -1240)]
TUNEL = (0, -1240)
TUNEL_FIM = (0, -1325)                                     # a estrada continua dentro do túnel

NOMES_NS = ["Rua das Gaivotas", "Rua dos Coqueiros", "Rua das Conchas", "Rua dos Pescadores", "Rua das Ostras",
            "Rua das Marés", "Rua da Areia Branca", "Rua das Âncoras", "Rua dos Golfinhos", "Rua dos Corais",
            "Avenida Central", "Rua das Velas", "Rua do Sol Nascente", "Rua das Redes", "Rua dos Caiçaras",
            "Rua das Jangadas", "Rua do Mirante", "Rua das Algas", "Rua dos Navegantes", "Rua da Brisa", "Rua do Farol"]
NOMES_LO = ["Rua Sete Ondas", "Rua dos Guarás", "Avenida das Palmeiras", "Rua das Hortênsias", "Rua dos Ipês",
            "Rua das Bromélias", "Rua da Mata Atlântica", "Rua do Alto da Serra"]

nomes, idx = [], {}


def nome(n):
    if n not in idx:
        idx[n] = len(nomes)
        nomes.append(n)
    return idx[n]


ruas = []          # (código, nome, [(x, z), ...]) — cada trecho vai de cruzamento a cruzamento


def via(cod, n, pts):
    ruas.append((cod, nome(n), pts))


# ---------------------------------------------------------------- Avenida Beira-Mar (partida nas esquinas)
amostras = sorted(set([x for x in range(-1230, 1231, 30)] + XS))
trecho = []
for x in amostras:
    trecho.append((x, avenida(x)))
    if x in XS and len(trecho) > 1:
        via(1, "Avenida Beira-Mar", trecho)
        trecho = [(x, avenida(x))]
if len(trecho) > 1:
    via(1, "Avenida Beira-Mar", trecho)

# ---------------------------------------------------------------- grade
for i, x in enumerate(XS):
    cod = 1 if x == 0 else 3
    pts = [(x, avenida(x))] + [(x, z) for z in ZS]
    for a, b in zip(pts, pts[1:]):
        via(cod, NOMES_NS[i], [a, b])
for j, z in enumerate(ZS):
    cod = 1 if NOMES_LO[j].startswith("Avenida") else 3
    for a, b in zip(XS, XS[1:]):
        via(cod, NOMES_LO[j], [(a, z), (b, z)])

# ---------------------------------------------------------------- Estrada da Serra até o túnel (e dentro dele)
via(2, "Estrada da Serra", SERRA + [TUNEL_FIM])

# ---------------------------------------------------------------- índice das vias (folga até a rua)
segs = [(a[0], a[1], b[0], b[1], LARGURAS[c]) for c, n, P in ruas for a, b in zip(P, P[1:])]


def dist_seg(px, pz, s):
    x0, z0, x1, z1 = s[:4]
    dx, dz = x1 - x0, z1 - z0
    L2 = dx * dx + dz * dz
    t = 0 if L2 == 0 else max(0.0, min(1.0, ((px - x0) * dx + (pz - z0) * dz) / L2))
    return math.hypot(px - x0 - t * dx, pz - z0 - t * dz)


CEL = 40.0
hash_seg = {}
for k, s in enumerate(segs):
    m = s[4] + CALCADA + 30
    for i in range(int(math.floor((min(s[0], s[2]) - m) / CEL)), int(math.floor((max(s[0], s[2]) + m) / CEL)) + 1):
        for j in range(int(math.floor((min(s[1], s[3]) - m) / CEL)), int(math.floor((max(s[1], s[3]) + m) / CEL)) + 1):
            hash_seg.setdefault((i, j), []).append(k)


def folga(px, pz):
    best = 99.0
    for k in hash_seg.get((int(math.floor(px / CEL)), int(math.floor(pz / CEL))), ()):
        best = min(best, dist_seg(px, pz, segs[k]) - segs[k][4])
    return best


# ---------------------------------------------------------------- posto (lado leste da Avenida Central, perto da serra)
POSTO = {"id": "enseada", "rua": "Avenida Central", "x": round(4.0 + CALCADA, 2), "z": -347.5, "a": round(-math.pi / 2, 4)}


def no_posto(px, pz, margem=1.5):
    u, v = -(pz - POSTO["z"]), px - POSTO["x"]            # u ao longo da rua (norte), v para dentro (leste)
    return -14 - margem < u < 14 + margem and -margem < v < 24 + margem


# ---------------------------------------------------------------- construções
CB = 30.0
hash_b, constr = {}, []


def cantos(x, z, a, w, d):
    c, s = math.cos(a), math.sin(a)
    return [(x + c * u - s * v, z + s * u + c * v) for u, v in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]


def sat(A, B):
    for P in (A, B):
        for i in range(4):
            ex, ez = P[(i + 1) % 4][0] - P[i][0], P[(i + 1) % 4][1] - P[i][1]
            nx, nz = -ez, ex
            pa = [nx * x + nz * z for x, z in A]
            pb = [nx * x + nz * z for x, z in B]
            if max(pa) < min(pb) or max(pb) < min(pa):
                return False
    return True


def na_cidade(px, pz):
    return -1210 < px < 1210 and Z_NORTE - 32 < pz < avenida(px) - 6


def cabe(x, z, a, w, d):
    C = cantos(x, z, a, w + 1.2, d + 1.2)
    pts = C + [(x, z)] + [((C[i][0] + C[(i + 1) % 4][0]) / 2, (C[i][1] + C[(i + 1) % 4][1]) / 2) for i in range(4)]
    for px, pz in pts:
        if folga(px, pz) < CALCADA - 0.1 or not na_cidade(px, pz) or no_posto(px, pz):
            return False
    r = math.hypot(w, d) / 2
    for i in range(int(math.floor((x - r) / CB)), int(math.floor((x + r) / CB)) + 1):
        for j in range(int(math.floor((z - r) / CB)), int(math.floor((z + r) / CB)) + 1):
            for k in hash_b.get((i, j), ()):
                b = constr[k]
                if math.hypot(b[0] - x, b[1] - z) > r + math.hypot(b[3], b[4]) / 2:
                    continue
                if sat(C, cantos(*b[:5])):
                    return False
    return True


def guardar(b):
    k = len(constr)
    constr.append(b)
    r = math.hypot(b[3], b[4]) / 2
    for i in range(int(math.floor((b[0] - r) / CB)), int(math.floor((b[0] + r) / CB)) + 1):
        for j in range(int(math.floor((b[1] - r) / CB)), int(math.floor((b[1] + r) / CB)) + 1):
            hash_b.setdefault((i, j), []).append(k)


def tipo_para(n, px, pz):
    p = random.random()
    if n == "Avenida Beira-Mar":
        return "predio" if p < 0.6 else "comercio"
    perto_mar = pz > avenida(px) - 190
    if n in ("Avenida Central", "Avenida das Palmeiras"):
        return "predio" if p < (0.25 if perto_mar else 0.08) else "comercio" if p < 0.7 else "casa"
    return "predio" if p < (0.12 if perto_mar else 0.02) else "comercio" if p < 0.2 else "casa"


for cod, ni, P in ruas:
    n = nomes[ni]
    if n == "Estrada da Serra":
        continue
    hw = LARGURAS[cod]
    for lado in (-1, 1):
        resto = random.uniform(0, 6)
        for (x0, z0), (x1, z1) in zip(P, P[1:]):
            L = math.hypot(x1 - x0, z1 - z0)
            ux, uz = (x1 - x0) / L, (z1 - z0) / L
            nx, nz = -uz * lado, ux * lado
            if n == "Avenida Beira-Mar" and nz > 0:      # do lado do mar fica o calçadão e a areia
                break
            ang = math.atan2(uz, ux)
            t = resto
            while t < L:
                px, pz = x0 + ux * t, z0 + uz * t
                tipo = tipo_para(n, px, pz)
                if tipo == "casa":
                    w, d = random.uniform(7, 10.5), random.uniform(8, 13)
                    hgt = 3.0 if random.random() < 0.72 else 5.8
                    passo, recuo = w + random.uniform(1.0, 3.5), random.uniform(1.5, 4.5)
                elif tipo == "comercio":
                    w, d = random.uniform(9, 18), random.uniform(10, 18)
                    hgt = 3.6 * random.choice((1, 1, 2, 2, 3))
                    passo, recuo = w + random.uniform(0.3, 1.5), random.uniform(0.6, 1.4)
                else:
                    w, d = random.uniform(14, 22), random.uniform(14, 22)
                    hgt = 3.0 * random.randint(6 if n == "Avenida Beira-Mar" else 4, 15 if n == "Avenida Beira-Mar" else 9)
                    passo, recuo = w + random.uniform(4, 10), random.uniform(3, 7)
                cx = px + ux * (w / 2) + nx * (hw + CALCADA + recuo + d / 2)
                cz = pz + uz * (w / 2) + nz * (hw + CALCADA + recuo + d / 2)
                if cabe(cx, cz, ang, w, d):
                    guardar((cx, cz, ang, w, d, hgt, tipo, random.randrange(8)))
                    t += passo
                else:
                    t += 2.5
            resto = max(0.0, t - L)
print(f"construções: {len(constr)}")

# ---------------------------------------------------------------- árvores (quintais e o pé da serra)
arv = []
tent = 0
while len(arv) < 650 and tent < 60000:
    tent += 1
    if random.random() < 0.75:
        x, z = random.uniform(-1200, 1200), random.uniform(Z_NORTE - 20, 420)
    else:
        k = random.randrange(len(SERRA) - 1)
        (ax, az), (bx, bz) = SERRA[k], SERRA[k + 1]
        t = random.random()
        x, z = ax + (bx - ax) * t + random.uniform(-20, 20), az + (bz - az) * t
    if folga(x, z) < CALCADA + 2.5 or no_posto(x, z, 4) or z > avenida(x) - 8:
        continue
    if not cabe(x, z, 0, 2.5, 2.5) and na_cidade(x, z):
        continue
    if not na_cidade(x, z) and not any(dist_seg(x, z, (a[0], a[1], b[0], b[1])) < 22 for a, b in zip(SERRA, SERRA[1:])):
        continue
    arv.append((x, z, random.uniform(0.75, 1.3)))
print(f"árvores: {len(arv)}")

# ---------------------------------------------------------------- litoral
orla = [(x, avenida(x) + 16) for x in range(-1500, 1501, 30)]
calcadao = []                                             # calçadão entre a calçada da avenida e a areia
xs = list(range(-1230, 1231, 30))
for a, b in zip(xs, xs[1:]):
    p0, p1 = (a, avenida(a) + 4.0 + CALCADA), (b, avenida(b) + 4.0 + CALCADA)
    q0, q1 = (a, avenida(a) + 16), (b, avenida(b) + 16)
    calcadao.append((p0, p1, q1))
    calcadao.append((p0, q1, q0))

PIER_X, PIER_LARG, PIER_COMP = 180.0, 4.5, 210.0
pier = {"x": PIER_X, "z": round(costa(PIER_X) - 22, 2), "comprimento": PIER_COMP, "largura": PIER_LARG}


def longe_do_pier(x, margem=12):
    return abs(x - PIER_X) > margem


coqueiros = []
for x in range(-1215, 1216, 18):
    if not longe_do_pier(x, 8):
        continue
    for desl in (7.0, 15.0):
        if random.random() < 0.8:
            coqueiros.append((round(x + random.uniform(-3, 3), 1), round(avenida(x) + desl + random.uniform(-0.4, 0.4), 1), round(random.uniform(0.85, 1.2), 2)))
for _ in range(70):                                       # alguns na areia
    x = random.uniform(-1250, 1250)
    if longe_do_pier(x, 15):
        coqueiros.append((round(x, 1), round(avenida(x) + random.uniform(22, 40), 1), round(random.uniform(0.9, 1.3), 2)))

guardasois = []
for _ in range(26):
    gx = random.uniform(-1150, 1150)
    if not longe_do_pier(gx, 25):
        continue
    for _ in range(random.randint(2, 5)):
        x = gx + random.uniform(-14, 14)
        z = random.uniform(avenida(x) + 34, costa(x) - 9)
        guardasois.append((round(x, 1), round(z, 1), random.randrange(6)))

quiosques = [(x, round(avenida(x) + 21, 1)) for x in (-950, -520, 560, 930)]

# morros: [x, z, raio leste-oeste, altura, raio norte-sul]
morros = [
    (-800, -660, 380, 120, 190), (800, -660, 380, 135, 190),        # atrás da cidade
    (-340, -860, 230, 150, 330), (340, -860, 230, 170, 330),        # dos dois lados da serra
    (0, -1520, 420, 230, 240),                                      # serra atrás do túnel
    (-1520, -80, 310, 160, 640), (1520, -80, 310, 170, 640),         # laterais
    (-1620, 640, 270, 95, 270), (1620, 660, 270, 105, 270),          # pontas da enseada (costões)
    (-900, -1100, 420, 200, 300), (900, -1100, 420, 210, 300),       # fundo
]
farol = (1560, 760)

litoral = {
    "costa": [(x, round(costa(x), 2)) for x in range(-1800, 1801, 25)],
    "orla": orla,
    "pier": pier,
    "coqueiros": coqueiros,
    "guardasois": guardasois,
    "quiosques": quiosques,
    "morros": morros,
    "farol": farol,
    "limites": {"x": 1215, "zNorte": Z_NORTE - 28, "serra": SERRA + [TUNEL_FIM], "serraMeia": 22},
}

# ---------------------------------------------------------------- saída
dm = lambda v: int(round(v * 10))
saida = {
    "fonte": "Cidade fictícia gerada por tools/gerar_praia.py",
    "meia": MEIA,
    "calcada": CALCADA,
    "larguras": {str(c): hw for c, hw in LARGURAS.items()},
    "nomes": nomes,
    "ruas": [[c, n] + [dm(v) for p in P for v in p] for c, n, P in ruas],
    "pracas": [[dm(v) for tri in calcadao for p in tri for v in p]],
    "construcoes": [],
    "arvores": [v for x, z, s in arv for v in (dm(x), dm(z), int(s * 100))],
    "inicio": [140.0, round(avenida(140), 2), round(math.pi / 2, 4)],     # na orla, perto do pier, para o leste
    "postos": [POSTO],
    "tunel": {"x": TUNEL[0], "z": TUNEL[1], "h": round(math.pi, 4), "para": "salto",
              "nome": "Túnel da Serra", "destino": "Salto de Pirapora"},
    "litoral": litoral,
}
tcod = {"casa": 0, "comercio": 1, "predio": 2}
for x, z, a, w, d, hgt, tipo, cor in constr:
    saida["construcoes"] += [dm(x), dm(z), int(round(math.degrees(a) * 10)), dm(w), dm(d), dm(hgt), tcod[tipo], cor]

SAIDA.parent.mkdir(parents=True, exist_ok=True)
SAIDA.write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"{SAIDA.relative_to(RAIZ)}: {SAIDA.stat().st_size / 1e3:.0f} kB, {len(ruas)} trechos de rua")
