"""Biblioteca das cidades da Rodovia do Mar (Jua, Tupi, Maracá e Pitanga): ver tools/gerar_cidades_mar.py.

Cada cidade é desenhada num grafo de ruas (nós e trechos curvos), passa pelo planejamento urbano de
tools/urbanismo.py (meios-fios, quadras, lotes, árvores e mobiliário) e ganha "marcos" feitos à mão: praças
com chafariz, igreja, lago, coreto, torre do relógio... O jogo (CityMap + city/Town.js) só lê o JSON.
"""
import json
import math
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import urbanismo as U  # noqa: E402

RAIZ = Path(__file__).resolve().parent.parent
dm = U.dm

# espécies de árvore e mobiliário (ver urbanismo.py e StreetFurniture.js)
REDONDA, IPE_AMARELO, IPE_ROSA, PALMEIRA, PINHEIRO, ARBUSTO, COQUEIRO, SIBIPIRUNA, IPE_ROXO = range(9)
CANTEIRO = 16
POSTE, BANCO, LIXEIRA, BANCA = 0, 5, 6, 10

# floresta em volta: o jogador anda dentro de `limite` (as ruas são cortadas nele)
FLORESTA = {"inner": 680, "outer": 930, "limit": 800}
PORTAL_R = 708                      # raio da boca do túnel (a mata começa em 680)


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


# ====================================================================== formas reservadas (livre)
class Forma:
    """Retângulo girado (cx, cz, a, meia largura, meia profundidade) ou círculo (cx, cz, r)."""

    def __init__(self, cx, cz, hw, hd=None, a=0.0, margem=0.0):
        self.cx, self.cz, self.a = cx, cz, a
        self.hw, self.hd = hw + margem, (hw if hd is None else hd) + margem
        self.circ = hd is None
        self.R = math.hypot(self.hw, self.hd) + 1

    def dentro(self, x, z):
        dx, dz = x - self.cx, z - self.cz
        if abs(dx) > self.R or abs(dz) > self.R:
            return False
        if self.circ:
            return dx * dx + dz * dz <= self.hw * self.hw
        c, s = math.cos(self.a), math.sin(self.a)
        return abs(dx * c + dz * s) <= self.hw and abs(-dx * s + dz * c) <= self.hd


def poly_dentro(poly, x, z):
    dentro = False
    n = len(poly)
    for i in range(n):
        (x0, z0), (x1, z1) = poly[i], poly[(i + 1) % n]
        if (z0 > z) != (z1 > z) and x < (x1 - x0) * (z - z0) / (z1 - z0) + x0:
            dentro = not dentro
    return dentro


def earclip(poly):
    pts = list(poly)
    if sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts))) > 0:
        pts.reverse()
    idx = list(range(len(pts)))
    tris = []

    def inside(p, a, b, c):
        def s(p1, p2, p3):
            return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
        d1, d2, d3 = s(p, a, b), s(p, b, c), s(p, c, a)
        return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))

    guard = 0
    while len(idx) > 3 and guard < 20000:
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


# ====================================================================== a cidade
class Cidade:
    def __init__(self, id, nome, seed, warp=None):
        self.id, self.nome, self.seed = id, nome, seed
        self.rnd = random.Random(seed)
        self.warp_fn = warp or (lambda x, z: (x, z))
        self.nomes, self._nome_idx = [], {}
        self.vias = []                 # (código, índice do nome, [(x, z), ...])
        self.nos = {}
        self.marcos = []               # dicts para o JSON (ver Town.js)
        self.formas = []               # áreas reservadas (sem lotes nem quadras)
        self.solidos = []              # construções dos marcos (sem árvores nem mobiliário)
        self.aguas = []                # polígonos d'água [(x, z), ...] (também reservados)
        self.pisos = []                # polígonos pavimentados (calçadão/praça), viram "pracas" (triângulos)
        self.gramados = []             # polígonos de gramado (areas tipo 0)
        self.arvores = []              # (x, z, escala, espécie)
        self.mobiliario = []           # (tipo, x, z, ang, var)
        self.postos = []
        self.tunel = None
        self.inicio = None
        self.paleta = None
        self.zona_fn = None
        # medidas (as das quatro cidades pequenas; Monte Aurora, muito maior, troca: ver gerar_aurora.py)
        self.floresta = FLORESTA
        self.meia = 1000.0
        self.raio_livre = 695
        self.urbano_fn = lambda x, z: math.hypot(x, z) < 660
        self.raio_mata = 0                     # até onde vão as árvores do campo (0 = até raio_livre)
        self.mata = []                         # (x, z) onde também tentar árvores do campo, antes das sorteadas (beira de estrada)
        self.rurais = (700, 120, 600)          # árvores do campo: quantas e entre quais raios (mínimo, faixa)
        self.gerador = "gerar_cidades_mar.py"
        self.extras = {}                       # outros campos do JSON (ex.: autodromo)

    # ---------------------------------------------------------------- ruas
    def nome_idx(self, n):
        if n not in self._nome_idx:
            self._nome_idx[n] = len(self.nomes)
            self.nomes.append(n)
        return self._nome_idx[n]

    def W(self, p):
        """Ponto abstrato -> mundo (aplica a deformação)."""
        return self.warp_fn(p[0], p[1])

    def via(self, cod, nome, a, b, curva=0.0, passo=14.0):
        """Trecho reto (ou em arco, `curva` m de flecha no meio) entre dois pontos abstratos; a deformação vale em cada ponto."""
        pa, pb = a, b
        L = math.dist(pa, pb)
        n = max(1, int(round(L / passo)))
        nx, nz = -(pb[1] - pa[1]) / L, (pb[0] - pa[0]) / L
        pts = []
        for k in range(n + 1):
            t = k / n
            f = curva * math.sin(math.pi * t)
            pts.append(self.W((pa[0] + (pb[0] - pa[0]) * t + nx * f, pa[1] + (pb[1] - pa[1]) * t + nz * f)))
        self.vias.append((cod, self.nome_idx(nome), pts))
        return len(self.vias) - 1

    def curva(self, cod, nome, ctrl, passo=12.0, abstrato=True):
        """Curva suave (Catmull-Rom) por pontos de controle; os extremos são pontos exatos."""
        P = [self.W(p) if abstrato else p for p in ctrl]
        Q = [P[0]] + P + [P[-1]]
        out = []
        for i in range(1, len(Q) - 2):
            p0, p1, p2, p3 = Q[i - 1], Q[i], Q[i + 1], Q[i + 2]
            seg = math.dist(p1, p2)
            n = max(1, int(round(seg / passo)))
            for k in range(n):
                t = k / n
                t2, t3 = t * t, t * t * t
                out.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2
                                        + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in (0, 1)))
        out.append(P[-1])
        self.vias.append((cod, self.nome_idx(nome), out))
        return len(self.vias) - 1

    def arco(self, cod, nome, c, r, a0, a1, passo=12.0):
        """Arco de circunferência (ângulos em graus a partir de +x, sentido de z crescente), já em coordenadas do mundo."""
        n = max(2, int(round(abs(math.radians(a1 - a0)) * r / passo)))
        pts = []
        for k in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * k / n)
            pts.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a)))
        self.vias.append((cod, self.nome_idx(nome), [self.W(p) for p in pts]))
        return len(self.vias) - 1

    def inicio_em(self, via_idx, frac, inverso=False):
        P = self.vias[via_idx][2]
        L = sum(math.dist(a, b) for a, b in zip(P, P[1:]))
        alvo, acc = L * frac, 0.0
        for a, b in zip(P, P[1:]):
            d = math.dist(a, b)
            if acc + d >= alvo:
                t = (alvo - acc) / d
                h = math.atan2(b[0] - a[0], b[1] - a[1]) + (math.pi if inverso else 0)
                self.inicio = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, h]
                return
            acc += d

    # ---------------------------------------------------------------- marcos
    def ponto(self, p):
        """Ponto abstrato -> (x, z, rumo da deformação): para posicionar marcos de acordo com a malha."""
        x, z = self.W(p)
        x1, z1 = self.W((p[0] + 4, p[1]))
        return x, z, math.atan2(z1 - z, x1 - x)

    def reservar(self, forma, solido=False):
        self.formas.append(forma)
        if solido:
            self.solidos.append(forma)

    def marco(self, tipo, x, z, a=0.0, reservar=None, solido=False, **kw):
        """Marco para o JSON (ver Town.js). `a`: rumo da frente do marco (0: frente para +z). `reservar`: (meia
        largura, meia profundidade) do retângulo no referencial do marco, ou (raio,) para um círculo."""
        m = {"t": tipo, "x": round(x, 2), "z": round(z, 2), "a": round(a, 4)}
        m.update(kw)
        self.marcos.append(m)
        if reservar:
            f = Forma(x, z, reservar[0], a=-a) if len(reservar) == 1 else Forma(x, z, reservar[0], reservar[1], a=-a)
            self.reservar(f, solido=solido)
        return m

    def piso_rect(self, cx, cz, hw, hd, a=0.0):
        c, s = math.cos(a), math.sin(a)
        P = [(cx + c * u - s * v, cz + s * u + c * v) for u, v in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
        self.pisos.append(P)
        return P

    def piso_circ(self, cx, cz, r, n=28):
        self.pisos.append([(cx + r * math.cos(2 * math.pi * k / n), cz + r * math.sin(2 * math.pi * k / n)) for k in range(n)])

    def gramado_rect(self, cx, cz, hw, hd, a=0.0):
        c, s = math.cos(a), math.sin(a)
        self.gramados.append([(cx + c * u - s * v, cz + s * u + c * v) for u, v in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))])

    def gramado_circ(self, cx, cz, r, n=24):
        self.gramados.append([(cx + r * math.cos(2 * math.pi * k / n), cz + r * math.sin(2 * math.pi * k / n)) for k in range(n)])

    def agua(self, poly, **kw):
        self.aguas.append({"pts": [(round(x, 2), round(z, 2)) for x, z in poly], **kw})

    def arvore(self, x, z, esp=REDONDA, esc=1.0, canteiro=False):
        self.arvores.append((x, z, esc, esp | (CANTEIRO if canteiro else 0)))

    def mob(self, t, x, z, ang=0.0, var=0):
        self.mobiliario.append((t, x, z, ang, var))

    def banco_para(self, x, z, cx, cz):
        """Banco em (x, z) de frente para (cx, cz)."""
        self.mob(BANCO, x, z, math.atan2(cx - x, cz - z) + math.pi)

    def anel_bancos_postes(self, cx, cz, r, n_bancos=8, n_postes=0, fase=0.0):
        for k in range(n_bancos):
            a = fase + 2 * math.pi * k / n_bancos
            self.banco_para(cx + r * math.cos(a), cz + r * math.sin(a), cx, cz)
        for k in range(n_postes):
            a = fase + math.pi / max(1, n_postes) + 2 * math.pi * k / n_postes
            self.mob(POSTE, cx + (r + 1.6) * math.cos(a), cz + (r + 1.6) * math.sin(a), a)

    def linha(self, x0, z0, x1, z1, passo, fn, ini=0.0):
        L = math.dist((x0, z0), (x1, z1))
        s = ini
        while s <= L + 1e-6:
            t = s / L if L else 0
            fn(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, s)
            s += passo

    # ---------------------------------------------------------------- posto de combustível
    def posto(self, id, rua, via_idx, frac, lado):
        """Posto ao lado do trecho `via_idx` (ou da última via com esse nome), na fração `frac` do comprimento."""
        cod, ni, P = self.vias[via_idx]
        L = sum(math.dist(a, b) for a, b in zip(P, P[1:]))
        alvo, acc = L * frac, 0.0
        for a, b in zip(P, P[1:]):
            d = math.dist(a, b)
            if acc + d >= alvo:
                t = (alvo - acc) / d
                x, z = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
                dx, dz = (b[0] - a[0]) / d, (b[1] - a[1]) / d
                break
            acc += d
        if lado < 0:                   # o terreno fica do outro lado: inverte o sentido (v aponta para dentro do terreno)
            dx, dz = -dx, -dz
        # v = (-dz, dx): para dentro do terreno
        off = U.LARGURAS[cod] + U.CALCADAS[cod] + 0.15
        px, pz = x + (-dz) * off, z + dx * off
        a = math.atan2(dz, dx)
        p = {"id": id, "rua": rua, "x": round(px, 2), "z": round(pz, 2), "a": round(a, 4)}
        self.postos.append(p)
        # terreno do posto: u -14..14 ao longo da rua, v 0..24 para dentro (com folga)
        f = Forma(px - math.sin(a) * 12.0, pz + math.cos(a) * 12.0, 17.0, 15.0, a=a)
        self.formas.append(f)
        self.solidos.append(f)
        return p

    # ---------------------------------------------------------------- túnel e largada
    def portal(self, via_nome, x, z, h, destino="Rodovia do Mar"):
        self.tunel = {"x": round(x, 2), "z": round(z, 2), "h": round(h, 4), "para": "rodovia",
                      "nome": "Túnel do Mar", "destino": destino}
        self.formas.append(Forma(x, z, 60, 60, margem=0))

    def livre(self, x, z):
        if math.hypot(x, z) > self.raio_livre:
            return False
        for f in self.formas:
            if f.dentro(x, z):
                return False
        for w in self.aguas:
            if poly_dentro(w["pts"], x, z):
                return False
        return True

    def eh_solido(self, x, z, r=0.0):
        for f in self.solidos:
            if f.dentro(x, z):
                return True
        return False

    # ---------------------------------------------------------------- geração
    def gerar(self, log=print):
        urbano = self.urbano_fn

        for cod, ni, P in self.vias:
            for a, b in zip(P, P[1:]):
                if math.dist(a, b) < 0.5:
                    raise ValueError(f"trecho degenerado em {self.nomes[ni]} {a}")
        # garante conexão: pontas de vias que se encostam têm de coincidir (arredondadas a 0,1 m)
        plano = U.gerar(self.vias, urbano, (0.0, 0.0), livre=self.livre, seed=self.seed, log=log, zona_fn=self.zona_fn)
        g, F, ocup, asf = plano.pop("_grade")
        rnd = self.rnd

        # árvores do campo (entre a cidade e a mata), longe das ruas, dos lotes e dos marcos
        CEL = 20.0
        segs, hash_seg = [], {}
        for c, _n, r in self.vias:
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

        rurais, tent = [], 0
        self.raio_livre = max(self.raio_livre, self.raio_mata)
        n_rurais, r_min, r_faixa = self.rurais
        while len(rurais) < n_rurais and tent < 120000:
            tent += 1
            if tent <= len(self.mata):
                x, z = self.mata[tent - 1]
            else:
                ang, rr = rnd.uniform(0, 2 * math.pi), r_min + r_faixa * math.sqrt(rnd.random())
                x, z = rr * math.cos(ang), rr * math.sin(ang)
            if folga_rua(x, z) < 7.0 or not self.livre(x, z):
                continue
            if any(abs(x - p['x']) < 25 and abs(z - p['z']) < 25 for p in self.postos):
                continue
            i, j = int((z - g.z0) / U.RES), int((x - g.x0) / U.RES)
            if 0 <= i < g.H and 0 <= j < g.W and (ocup[i, j] or F[i, j] < 6.0):
                continue
            rurais.append((x, z, rnd.uniform(0.75, 1.35)))
        log(f"  árvores do campo: {len(rurais)}")

        # triângulos dos pisos (praças, calçadões) e polígonos de gramado
        pracas = [[dm(v) for tri in earclip(P) for p in tri for v in p] for P in self.pisos]
        areas = []
        for poli in self.gramados:
            P = np.round(np.asarray(poli) * 10).astype(np.int64)
            areas.append([0, int(P[0, 0]), int(P[0, 1])] + np.diff(P, axis=0).ravel().tolist())
        plano["areas"] = plano.get("areas", []) + areas
        plano["arvores_urbanas"] = plano["arvores_urbanas"] + [v for x, z, s, e in self.arvores for v in (dm(x), dm(z), int(s * 100), e)]
        plano["mobiliario"] = plano["mobiliario"] + [v for t, x, z, a, var in self.mobiliario for v in (t, dm(x), dm(z), U.ang10(a), int(var))]

        saida = {
            "fonte": f"Cidade fictícia ({self.nome}) gerada por tools/{self.gerador}",
            "versao": 2,
            "meia": self.meia,
            "calcada": U.CALCADAS[3],
            "nomes": self.nomes,
            "ruas": [[c, n] + [dm(v) for p in r for v in p] for c, n, r in self.vias],
            "pracas": pracas,
            "arvores": [v for x, z, s in rurais for v in (dm(x), dm(z), int(s * 100))],
            "construcoes": [],
            "inicio": [round(v, 4) for v in self.inicio],
            "postos": self.postos,
            "tunel": self.tunel,
            "marcos": self.marcos,
            "aguas": self.aguas,
            "floresta": self.floresta,
        }
        if self.paleta:
            saida["paleta"] = self.paleta
        saida.update(self.extras)
        saida.update(plano)
        return saida

    def salvar(self, saida):
        d = RAIZ / "assets" / "maps" / self.id
        d.mkdir(parents=True, exist_ok=True)
        f = d / f"{self.id}.json"
        f.write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{f.relative_to(RAIZ).as_posix()}: {f.stat().st_size / 1e3:.0f} kB")

    def desenho(self, saida, caminho):
        """PNG de conferência (vista de cima)."""
        try:
            import matplotlib
            matplotlib.use("Agg")
            import matplotlib.pyplot as plt
            from matplotlib.patches import Polygon as Pg, Rectangle
        except ImportError:
            return
        fig, ax = plt.subplots(figsize=(11, 11), dpi=110)
        ax.set_facecolor("#6f9a55")
        for w in self.aguas:
            ax.add_patch(Pg(w["pts"], closed=True, fc="#4a90c8", ec="#2b5f8a", zorder=1))
        for P in self.pisos:
            ax.add_patch(Pg(P, closed=True, fc="#d8c9a8", ec="none", zorder=2))
        for P in self.gramados:
            ax.add_patch(Pg(P, closed=True, fc="#4f8a3f", ec="none", zorder=2))
        cores = {0: "#fff", 1: "#f2c94c", 2: "#fff", 3: "#ddd", 4: "#ccc"}
        for c, n, P in self.vias:
            xs, zs = zip(*P)
            ax.plot(xs, zs, color="#33363b", lw=max(1.0, U.LARGURAS[c] * 0.55), solid_capstyle="round", zorder=3)
        L = saida["lotes"]
        for k in range(0, len(L), 11):
            x, z, a, w, d, tipo = L[k] / 10, L[k + 1] / 10, math.radians(L[k + 2] / 10), L[k + 3] / 10, L[k + 4] / 10, L[k + 5]
            c, s = math.cos(a), math.sin(a)
            P = [(x + c * u - s * v, z + s * u + c * v) for u, v in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))]
            ax.add_patch(Pg(P, closed=True, fc="#c9b79b" if tipo in (0, 1, 2) else "#9aa7b5", ec="#444", lw=0.2, zorder=4))
        for f in self.formas:
            if f.circ:
                ax.add_patch(plt.Circle((f.cx, f.cz), f.hw, fc="none", ec="#e33", lw=0.6, zorder=6))
            else:
                c, s = math.cos(f.a), math.sin(f.a)
                P = [(f.cx + c * u - s * v, f.cz + s * u + c * v) for u, v in ((-f.hw, -f.hd), (f.hw, -f.hd), (f.hw, f.hd), (-f.hw, f.hd))]
                ax.add_patch(Pg(P, closed=True, fc="none", ec="#e33", lw=0.6, zorder=6))
        for m in self.marcos:
            ax.plot([m["x"]], [m["z"]], "o", color="#b00", ms=3, zorder=7)
            ax.annotate(m["t"], (m["x"], m["z"]), fontsize=5, zorder=8)
        for x, z, s, e in self.arvores:
            ax.plot([x], [z], ".", color="#1f5a1f", ms=2, zorder=5)
        if self.tunel:
            ax.plot([self.tunel["x"]], [self.tunel["z"]], "s", color="k", ms=6, zorder=9)
        for p in self.postos:
            ax.plot([p["x"]], [p["z"]], "^", color="#0a8", ms=6, zorder=9)
        ax.add_patch(plt.Circle((0, 0), self.floresta["inner"], fc="none", ec="#173", lw=1.2, zorder=6))
        R = self.floresta["limit"] + 20
        ax.set_xlim(-R, R), ax.set_ylim(R, -R)
        ax.set_aspect("equal")
        fig.savefig(caminho, bbox_inches="tight")
        plt.close(fig)
