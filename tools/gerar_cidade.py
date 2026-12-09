"""Converte data/export.geojson (ruas de Salto de Pirapora, OpenStreetMap) em
assets/maps/salto_de_pirapora/salto_de_pirapora.json, lido pelo jogo (CityMap).

O JSON gerado contém:
  - ruas: tipo, nome e pontos (em decímetros, sistema local em metros: x = leste, z = sul)
  - pracas: triângulos de áreas de pedestre (Calçadão)
  - o planejamento urbano (tools/urbanismo.py): larguras e calçadas por tipo de via, meios-fios com cantos
    arredondados, faixas de pedestres, rampas, retenções, quadras, lotes com o programa de cada construção,
    praças e canteiros, árvores e mobiliário urbano
  - arvores: árvores da zona rural (fora das quadras)
  - inicio: posição e rumo de largada

Uso:  python tools/gerar_cidade.py   (depois: python tools/embed_assets.py, para abrir via file://)
Dados das ruas © colaboradores do OpenStreetMap (licença ODbL).
"""
import json
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import urbanismo as U  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
ENTRADA = RAIZ / "data" / "export.geojson"
SAIDA = RAIZ / "assets" / "maps" / "salto_de_pirapora" / "salto_de_pirapora.json"

# Centro: o Calçadão, no centro da cidade
LON0, LAT0 = -47.5745, -23.6470
MEIA = 3200.0                      # o mapa jogável é um quadrado de 2*MEIA metros
KX = 111320 * math.cos(math.radians(LAT0))
KZ = 110540

# tipo OSM -> código da via (as larguras ficam em urbanismo.LARGURAS)
TIPOS = {
    "primary": 0, "secondary": 1, "tertiary": 2, "residential": 3, "unclassified": 3, "living_street": 4,
    "service": 5, "primary_link": 6, "secondary_link": 6, "track": 7,
}
random.seed(1554)                   # resultado sempre igual


def proj(lon, lat):
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)


def clip_seg(p, q):
    """Recorta o segmento p-q no quadrado [-MEIA, MEIA] (Liang-Barsky)."""
    x0, z0 = p
    dx, dz = q[0] - x0, q[1] - z0
    t0, t1 = 0.0, 1.0
    for pp, qq in ((-dx, x0 + MEIA), (dx, MEIA - x0), (-dz, z0 + MEIA), (dz, MEIA - z0)):
        if pp == 0:
            if qq < 0:
                return None
            continue
        r = qq / pp
        if pp < 0:
            t0 = max(t0, r)
        else:
            t1 = min(t1, r)
        if t0 > t1:
            return None
    return (x0 + dx * t0, z0 + dz * t0), (x0 + dx * t1, z0 + dz * t1)


def earclip(poly):
    """Triangulação simples por orelhas de um polígono sem furos."""
    pts = poly[:]
    if sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts))) < 0:
        pts.reverse()
    idx = list(range(len(pts)))
    tris = []

    def inside(p, a, b, c):
        def s(p1, p2, p3):
            return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
        d1, d2, d3 = s(p, a, b), s(p, b, c), s(p, c, a)
        return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))

    guard = 0
    while len(idx) > 3 and guard < 10000:
        guard += 1
        for k in range(len(idx)):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = pts[i0], pts[i1], pts[i2]
            if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 0:
                continue
            if any(inside(pts[j], a, b, c) for j in idx if j not in (i0, i1, i2)):
                continue
            tris.append((a, b, c))
            idx.pop(k)
            break
        else:
            break
    if len(idx) == 3:
        tris.append(tuple(pts[i] for i in idx))
    return tris


def ler_ruas():
    dados = json.loads(ENTRADA.read_text(encoding="utf-8"))
    ruas, pracas = [], []
    uso = {}                  # quantas vezes cada ponto aparece nas vias (> 1 = cruzamento)
    for f in dados["features"]:
        if f["geometry"]["type"] == "LineString" and f["properties"].get("highway") in TIPOS:
            for c in f["geometry"]["coordinates"]:
                key = (round(c[0], 7), round(c[1], 7))
                uso[key] = uso.get(key, 0) + 1
    for f in dados["features"]:
        g, p = f["geometry"], f["properties"]
        h = p.get("highway")
        if g["type"] == "Polygon" and h == "pedestrian":
            poly = [proj(*c) for c in g["coordinates"][0][:-1]]
            if all(abs(x) < MEIA and abs(z) < MEIA for x, z in poly):
                pracas.append(earclip(poly))
            continue
        if g["type"] != "LineString" or h not in TIPOS:
            continue
        # divide a via nos cruzamentos, para que a simplificação não apague o ponto em comum
        # (a rede de ruas precisa ficar conectada para o GPS calcular rotas)
        coords = g["coordinates"]
        pedacos, atual = [], [coords[0]]
        for i, c in enumerate(coords[1:], 1):
            atual.append(c)
            if i < len(coords) - 1 and uso[(round(c[0], 7), round(c[1], 7))] > 1:
                pedacos.append(atual)
                atual = [c]
        pedacos.append(atual)
        for ped in pedacos:
            pts = [proj(*c) for c in ped]
            run = []
            for a, b in zip(pts, pts[1:]):
                c = clip_seg(a, b)
                if c is None:
                    if len(run) > 1:
                        ruas.append((h, p.get("name") or "", run))
                    run = []
                    continue
                if not run or math.dist(run[-1], c[0]) > 0.01:
                    if len(run) > 1:
                        ruas.append((h, p.get("name") or "", run))
                    run = [c[0]]
                run.append(c[1])
            if len(run) > 1:
                ruas.append((h, p.get("name") or "", run))
    ruas = [(h, n, [r[k] for k in U.rdp(r, 0.35)]) for h, n, r in ruas]
    return ruas, pracas


def main():
    ruas, pracas = ler_ruas()
    print(f"ruas no mapa: {len(ruas)}, {sum(math.dist(a, b) for _, _, r in ruas for a, b in zip(r, r[1:])) / 1000:.0f} km")
    nomes, nome_idx = [], {}
    vias = []
    for h, n, r in ruas:
        if n not in nome_idx:
            nome_idx[n] = len(nomes)
            nomes.append(n)
        vias.append((TIPOS[h], nome_idx[n], r))

    # mancha urbana (densidade de ruas)
    CU = 100.0
    dens = {}
    for c, _n, r in vias:
        if c in (0, 1, 2, 3, 4):
            for (x0, z0), (x1, z1) in zip(r, r[1:]):
                k = (int(math.floor((x0 + x1) / 2 / CU)), int(math.floor((z0 + z1) / 2 / CU)))
                dens[k] = dens.get(k, 0) + math.hypot(x1 - x0, z1 - z0)

    def urbano(x, z):
        i, j = int(math.floor(x / CU)), int(math.floor(z / CU))
        tot = sum(dens.get((i + a, j + b), 0) for a in (-1, 0, 1) for b in (-1, 0, 1))
        return tot > 1100

    # a área jogável é o círculo da floresta (raio 3200; a mata começa em 3080)
    plano = U.gerar(vias, urbano, (0.0, 0.0), livre=lambda x, z: math.hypot(x, z) < 3040, seed=1554)
    g, F, ocup, asf = plano.pop("_grade")

    # ------------------------------------------------------------ árvores da zona rural
    CEL = 20.0
    segs, hash_seg = [], {}
    for c, _n, r in vias:
        hw = U.LARGURAS[c]
        for (x0, z0), (x1, z1) in zip(r, r[1:]):
            k = len(segs)
            segs.append((x0, z0, x1, z1, hw))
            m = hw + 6
            for i in range(int(math.floor((min(x0, x1) - m) / CEL)), int(math.floor((max(x0, x1) + m) / CEL)) + 1):
                for j in range(int(math.floor((min(z0, z1) - m) / CEL)), int(math.floor((max(z0, z1) + m) / CEL)) + 1):
                    hash_seg.setdefault((i, j), []).append(k)

    def folga_rua(px, pz):
        best = 99.0
        for k in hash_seg.get((int(math.floor(px / CEL)), int(math.floor(pz / CEL))), ()):
            x0, z0, x1, z1, hw = segs[k]
            dx, dz = x1 - x0, z1 - z0
            L2 = dx * dx + dz * dz
            t = 0 if L2 == 0 else max(0, min(1, ((px - x0) * dx + (pz - z0) * dz) / L2))
            best = min(best, math.hypot(px - x0 - t * dx, pz - z0 - t * dz) - hw)
        return best

    arv = []
    tent = 0
    while len(arv) < 3600 and tent < 200000:
        tent += 1
        x, z = random.uniform(-MEIA + 10, MEIA - 10), random.uniform(-MEIA + 10, MEIA - 10)
        if folga_rua(x, z) < 5.0:
            continue
        i, j = int((z - g.z0) / U.RES), int((x - g.x0) / U.RES)
        if 0 <= i < g.H and 0 <= j < g.W:
            if ocup[i, j] or F[i, j] < 6.0:
                continue
            if urbano(x, z) and random.random() < 0.75:
                continue
        arv.append((x, z, random.uniform(0.75, 1.35)))
    print(f"árvores rurais: {len(arv)}")

    # ------------------------------------------------------------ largada: rua principal mais perto do centro
    melhor = None
    for c, _n, r in vias:
        for (x0, z0), (x1, z1) in zip(r, r[1:]):
            if c in (1, 2) and math.hypot(x1 - x0, z1 - z0) > 25:
                mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
                dd = math.hypot(mx, mz)
                if melhor is None or dd < melhor[0]:
                    melhor = (dd, mx, mz, math.atan2(x1 - x0, z1 - z0))
    inicio = [round(melhor[1], 2), round(melhor[2], 2), round(melhor[3], 4)]

    dm = U.dm
    saida = {
        "fonte": "© colaboradores do OpenStreetMap (ODbL)",
        "versao": 2,
        "meia": MEIA,
        "calcada": U.CALCADAS[3],
        "nomes": nomes,
        "ruas": [[c, n] + [dm(v) for p in r for v in p] for c, n, r in vias],
        "pracas": [[dm(v) for tri in t for p in tri for v in p] for t in pracas],
        "arvores": [v for x, z, s in arv for v in (dm(x), dm(z), int(s * 100))],
        "construcoes": [],
        "inicio": inicio,
    }
    saida.update(plano)
    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{SAIDA.name}: {SAIDA.stat().st_size / 1e6:.2f} MB")
    tam = {k: len(json.dumps(v, separators=(",", ":"))) / 1e6 for k, v in saida.items() if isinstance(v, list)}
    print("  " + ", ".join(f"{k} {v:.2f}" for k, v in sorted(tam.items(), key=lambda kv: -kv[1])[:8]) + " (MB)")
    return saida, g, F, ocup, asf


if __name__ == "__main__":
    main()
