"""Gera Itaverá (assets/maps/itavera/): a cidade serrana das pedreiras, ligada a Salto de Pirapora por um túnel.

Etapas:
  1. malha viária (malha_organica.py): avenidas em curva desenhadas à mão, rotatórias, viadutos sobre o vale e ruas de
     bairro que acompanham as avenidas e o relevo; cada bairro tem direção e tamanho de quadra próprios;
  2. planejamento urbano (urbanismo.py, pela classe Cidade de cidades_mar.py): meios-fios, canteiros centrais,
     cruzamentos, lotes por zona, árvores e mobiliário; terrenos dos serviços em src/environment/maps/itavera.sites.json;
  3. relevo sintético (funções de gerar_terreno.py): vale no meio da cidade, morro do mirante, serra em volta; ruas com
     rampa limitada, lotes em platôs, praças planas; alturas dos tabuleiros dos viadutos.

Uso:  python tools/gerar_itavera.py [--so-malha | --so-relevo]
      (depois: node tools/gerar_entregas.mjs, gerar_fretes.mjs, gerar_pontos_taxi.mjs, gerar_corridas.mjs e
       python tools/embed_assets.py)
"""
import json
import math
import hashlib
import pickle
import random
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import urbanismo as U  # noqa: E402
from cidades_mar import (  # noqa: E402
    Cidade, Forma, smooth, RAIZ, REDONDA, IPE_AMARELO, IPE_ROSA, PALMEIRA, PINHEIRO, SIBIPIRUNA, IPE_ROXO, ARBUSTO,
    POSTE, BANCO, LIXEIRA, BANCA, poly_dentro,
)
from gerar_aurora import Aurora  # noqa: E402  (terrenos dos serviços e praças)
from malha_organica import Malha, catmull, comprimentos, ponto_em, conferir, dif_ang  # noqa: E402

U.LARGURAS.update({9: 6.0, 10: 10.0, 11: 1.7})
U.CALCADAS.update({9: 0.0, 10: 3.6, 11: 0.45})
U.MEIO_FIO.update({9: 0.0, 10: 0.17, 11: 0.17})
U.CANTEIRO_CENTRAL[10] = 1.7

sin, cos, pi, hypot = math.sin, math.cos, math.pi, math.hypot
DEG = pi / 180

LIMITE = 2900
FLORESTA = {"inner": 2790, "outer": 3030, "limit": LIMITE}
PORTAL_R = 2815

# ---------------------------------------------------------------------------------------------- avenidas (à mão)
VALE = [(-2230, -1130), (-1800, -990), (-1400, -790), (-960, -700), (-560, -470), (-190, -340), (190, -370), (560, -260),
        (870, 20), (1190, 190), (1570, 230), (1980, 470), (2310, 860)]
CONTORNO = [(2310, 860), (2230, 1140), (2050, 1390), (1720, 1590), (1330, 1930), (820, 2060), (470, 2000), (120, 2120), (-250, 2330), (-640, 2270),
            (-980, 2040), (-1310, 1830), (-1720, 1640), (-2010, 1290), (-2070, 960), (-2240, 700), (-2470, 380), (-2400, 20), (-2270, -270),
            (-2390, -560), (-2430, -860), (-2230, -1130), (-1960, -1370), (-1800, -1680), (-1500, -1940), (-1150, -1990), (-780, -1980), (-420, -2190),
            (-20, -2210), (300, -1990), (640, -1850), (980, -1960), (1340, -1840), (1600, -1570), (1870, -1340), (2070, -1050), (2190, -720),
            (2370, -430), (2500, -120), (2440, 200), (2300, 520), (2310, 860)]
NACOES = [(-2400, 20), (-1900, 130), (-1400, 40), (-900, 200), (-450, 170), (0, 330), (450, 410), (900, 640), (1310, 930), (1700, 1160), (2050, 1390)]
NORTE_SUL = [(300, -1990), (180, -1590), (340, -1180), (210, -800), (40, -560), (-40, -200), (0, 330), (70, 700), (-80, 1130), (50, 1560),
             (-40, 1880), (120, 2120)]
OESTE = [(-1150, -1990), (-1040, -1590), (-1220, -1200), (-1160, -900), (-1060, -480), (-900, 200), (-990, 700), (-830, 1180), (-900, 1610), (-740, 1940), (-640, 2270)]
LESTE = [(1600, -1570), (1420, -1150), (1510, -700), (1330, -240), (1290, 180), (1380, 560), (1310, 930), (1080, 1370), (820, 2060)]
PERIMETRAL = [(210, -800), (620, -730), (880, -430), (870, 20), (800, 330), (900, 640), (640, 980), (300, 1130), (-80, 1130), (-520, 980),
              (-990, 700)]
PERIMETRAL_N = [(-960, -700), (-720, -960), (-280, -970), (210, -800)]


def natural(x, z):
    """Relevo natural (m), antes das ruas: vale no meio, morro do mirante ao norte, colinas nos bairros e serra em volta."""
    r = hypot(x, z)
    # colinas largas
    h = 9.0 * sin(x / 610 + 0.7) * cos(z / 540 - 0.4) + 5.0 * sin(x / 290 - z / 370 + 1.9) + 3.0 * sin((x + 1.6 * z) / 210)
    h *= 0.45 + 0.55 * smooth((r - 350) / 700)
    h += 26
    # bairros altos ao sul-sudoeste, baixada industrial a sudeste
    h += 20 * math.exp(-(((x + 1250) / 620) ** 2 + ((z - 1050) / 560) ** 2))
    h += 14 * math.exp(-(((x - 250) / 520) ** 2 + ((z - 1650) / 380) ** 2))
    w = smooth((x - 900) / 700) * smooth((z + 150) / 500)
    h = h * (1 - 0.72 * w) + 15 * 0.72 * w
    # morro do mirante
    d = hypot((x + 470) / 1.25, z + 1330)
    h += 62 * math.exp(-(d / 235) ** 2)
    # colina do bairro nordeste
    h += 22 * math.exp(-(((x - 950) / 420) ** 2 + ((z + 1230) / 330) ** 2))
    # vale do ribeirão: a avenida corre no fundo dele
    dv, s = dist_vale(x, z)
    fundo = 14 - 9 * s                                        # desce de oeste para leste
    prof = smooth((dv - 46) / 118)
    prof = min(prof, 1.0)
    alto = max(h, fundo + 10.5)
    h = fundo + (alto - fundo) * prof
    # pedreira de granito a sudoeste, em bancadas
    d = hypot(x + 1935, (z - 1665) * 1.15)
    if d < 190:
        q = (190 - d) / 190 * 5
        h -= 7.5 * (math.floor(q) + smooth((q % 1) * 3.2))
    # serra em volta
    a = math.atan2(z, x)
    cume = 62 + 24 * sin(3 * a + 0.6) + 15 * sin(7 * a + 1.8)
    portal = math.exp(-((z - 215) / 210) ** 2) if x > 0 else 0   # garganta da rodovia, a leste
    h += cume * smooth((r - 2480) / 900) * (1 - 0.93 * portal)
    if r > 2300:
        h += smooth((r - 2300) / 400) * (6 * sin(x / 95) * cos(z / 120) + 4 * sin((x - z) / 70)) * (1 - portal)
    return h


_VP = np.array(catmull(VALE, 30.0))
_VS = np.array(comprimentos([tuple(p) for p in _VP]))
_VS = _VS / _VS[-1]


def dist_vale(x, z):
    d = np.hypot(_VP[:, 0] - x, _VP[:, 1] - z)
    k = int(d.argmin())
    return float(d[k]), float(_VS[k])


# ---------------------------------------------------------------------------------------------- bairros
# (nome, centro, alcance, direção das ruas compridas em graus, distância entre elas, entre travessas, tipo de zona)
BAIRROS = [
    ("Centro", (0, 60), 560, 12, 84, 118, "centro"),
    ("Santa Luzia", (330, -640), 330, 100, 82, 120, "centro"),
    ("Mercês", (-560, 560), 380, 35, 78, 132, "comercial"),
    ("Jardim das Pedras", (420, 730), 330, 150, 78, 128, "bairro"),
    ("Autonomistas", (-1650, -420), 520, 168, 104, 178, "automotivo"),
    ("Vila Operária", (-1750, 460), 470, 70, 74, 150, "bairro"),
    ("Alto da Serra", (-1380, 1130), 480, "nivel", 80, 150, "nobre"),
    ("Bela Vista", (-420, 1580), 480, "nivel", 78, 146, "bairro"),
    ("Granito", (560, 1720), 430, 25, 78, 140, "bairro"),
    ("Distrito Industrial", (1650, 760), 560, 28, 172, 250, "industrial"),
    ("Porto Seco", (1450, 1420), 380, 125, 176, 260, "logistica"),
    ("Vila das Flores", (1080, -230), 330, 60, 76, 136, "bairro"),
    ("Parque dos Ipês", (1890, -380), 470, "nivel", 84, 158, "nobre"),
    ("Nova Itaverá", (980, -1240), 520, "nivel", 82, 160, "expansao"),
    ("Cantareira", (-60, -1660), 420, 5, 80, 150, "bairro"),
    ("São Bento", (-1560, -1360), 420, 130, 80, 150, "bairro"),
]


def bairro(x, z):
    return min(BAIRROS, key=lambda b: hypot(x - b[1][0], z - b[1][1]) / b[2])


def dica(x, z):
    b = bairro(x, z)
    if b[3] == "nivel":                                        # ruas compridas em curva de nível
        e = 40
        gx, gz = natural(x + e, z) - natural(x - e, z), natural(x, z + e) - natural(x, z - e)
        return math.atan2(gx, -gz) if hypot(gx, gz) > 0.4 else 0.6
    return b[3] * DEG + 0.42 * sin(x / 260 + z / 410) + 0.3 * sin(z / 230 - 1.3)


RAIZES = """Violetas Margaridas Orquídeas Azaleias Hortênsias Camélias Begônias Magnólias Tulipas Dálias Bromélias Rosas Papoulas
Quaresmeiras Paineiras Aroeiras Figueiras Araucárias Pitangueiras Jabuticabeiras Mangueiras Imbuias Cerejeiras Oliveiras""".split()
MASC = """Jasmins Lírios Cravos Jacarandás Cedros Jequitibás Manacás Angicos Carvalhos Sabiás Canários Tucanos Curiós Colibris
Pedreiros Canteiros Ferroviários Tropeiros Bandeirantes Artesãos Marmoristas""".split()
PEDRAS = "Quartzo Granito Basalto Mármore Ametista Turmalina Topázio Esmeralda Ágata Safira Opala Citrino Berilo Jaspe Ônix Calcário Ardósia".split()
PRENOMES = """Antônio Benedito Carlos Joaquim Amélia Helena Francisco Sebastião Rosa Tereza Vicente Laura Otávio Cecília Augusto
Honório Matilde Olavo Regina Tomás Eduardo Inácio Lúcia Raul Sílvia Bento Clara Estevão Júlia Marcelino""".split()
SOBRENOMES = """Almeida Barreto Camargo Duarte Esteves Ferraz Guimarães Junqueira Leme Macedo Nogueira Oliveira Pacheco Queiroz
Ribeiro Sampaio Teixeira Vasconcelos Xavier Moraes Prado Cardoso Toledo Arruda Bicudo Penteado Rezende""".split()


class Itavera(Aurora):
    def __init__(self):
        Cidade.__init__(self, "itavera", "Itaverá", 4127)
        self.floresta = FLORESTA
        self.meia = 3080.0
        self.raio_livre = 2560
        self.rurais = (9000, 200, 2560)
        self.raio_mata = 2780
        self.gerador = "gerar_itavera.py"
        self.urbano_fn = self.urbano
        self.sites = {}
        self._celulas, self._celulas_de = {}, -1
        self.planos = []                                      # (x, z, raio): o relevo fica plano ali (praças, terrenos, rotatórias)
        rnd = self.rnd
        a = [f"Rua das {f}" for f in RAIZES] + [f"Rua dos {f}" for f in MASC] + [f"Rua {p}" for p in PEDRAS]
        b = [f"Rua {p} {s}" for p in PRENOMES for s in SOBRENOMES]
        rnd.shuffle(a), rnd.shuffle(b)
        self.ruas_n = b + a

    # ------------------------------------------------------------ malha
    def malha(self):
        M = self.M = Malha(77)
        self.contorno = catmull(CONTORNO, 30.0)
        M.avenida(0, "Anel Viário das Pedreiras", CONTORNO, passo=12)
        M.avenida(10, "Avenida do Vale", VALE)
        M.avenida(10, "Avenida das Nações", NACOES)
        M.avenida(1, "Avenida Itaverá", NORTE_SUL, [(-10, -355, 150, 145, "Viaduto da Matriz")])
        M.avenida(1, "Avenida dos Canteiros", OESTE, [(-1115, -745, 145, 150, "Viaduto dos Canteiros")])
        M.avenida(1, "Avenida Leste", LESTE, [(1290, 200, 150, 165, "Viaduto Santa Bárbara"), (1310, 930, 215, 215, "Elevado Leste")])
        M.avenida(2, "Avenida Perimetral", PERIMETRAL)
        M.avenida(2, "Avenida Perimetral Norte", PERIMETRAL_N)
        # ligações entre bairros
        M.avenida(2, "Avenida das Acácias", [(-2240, 700), (-1720, 640), (-1330, 800), (-990, 700)])
        M.avenida(2, "Avenida Alto da Serra", [(-1310, 1830), (-1420, 1450), (-1180, 1230), (-830, 1180), (-480, 1290), (-80, 1130)])
        M.avenida(2, "Avenida Bela Vista", [(-900, 1610), (-480, 1730), (-40, 1880), (420, 1790), (820, 2060)])
        M.avenida(2, "Avenida do Granito", [(50, 1560), (560, 1480), (1080, 1370), (1290, 1600), (1330, 1930)])
        M.avenida(2, "Avenida dos Expedicionários", [(1420, -1150), (1820, -900), (1960, -480), (2370, -430)])
        M.avenida(2, "Avenida Parque dos Ipês", [(1510, -700), (1960, -480), (1800, -60), (1570, 230)])
        M.avenida(2, "Avenida Nova Itaverá", [(-1040, -1590), (-560, -1690), (180, -1590), (740, -1440), (1420, -1150)])
        M.avenida(2, "Avenida Santa Luzia", [(340, -1180), (820, -1080), (1090, -760), (1330, -240)])
        M.avenida(2, "Avenida São Bento", [(-1800, -1680), (-1560, -1330), (-1220, -1200)])
        M.avenida(2, "Avenida dos Autonomistas", [(-2390, -560), (-1960, -470), (-1540, -330), (-1060, -480)])
        M.avenida(2, "Avenida das Oficinas", [(-1800, -990), (-1640, -640), (-1540, -330), (-1400, 40)])
        M.avenida(2, "Avenida das Indústrias", [(1570, 230), (1830, 800), (1700, 1160)])
        M.avenida(2, "Avenida do Porto Seco", [(1520, 1050), (1420, 1290), (1720, 1450), (2050, 1390)])
        M.avenida(3, "Alameda da Represa", catmull([(-690 + (190 + 22 * sin(2 * t + 1) + 12 * sin(3 * t)) * cos(t), -130 + (165 + 18 * cos(3 * t)) * sin(t))
                                                    for t in [2 * pi * k / 16 for k in range(16)]], 9, True))
        # rodovia do túnel, estrada da serra (sobe e desce a encosta norte) e as estradas de terra
        M.avenida(0, "Rodovia da Serra", [(2440, 200), (2620, 238), (2760, 215), (PORTAL_R, 215)])
        M.avenida(3, "Estrada da Serra", [(-1800, -1680), (-1960, -1850), (-1840, -2010), (-1640, -1990), (-1550, -2130), (-1350, -2300), (-1170, -2190),
                                          (-1000, -2300), (-850, -2470), (-640, -2390), (-560, -2260), (-420, -2190)], passo=7)
        M.avenida(7, "Estrada da Pedreira", [(-2010, 1290), (-2230, 1400), (-2180, 1690), (-1860, 1920), (-1560, 2170), (-1200, 2150), (-980, 2040)])
        M.avenida(7, "Estrada do Sítio Velho", [(1330, 1930), (1620, 2070), (1980, 1840), (2260, 1520), (2230, 1140)])
        # estrada do mirante: sobe o morro em curvas e desce do outro lado
        M.avenida(3, "Estrada do Mirante", [(-720, -960), (-640, -1080), (-430, -1100), (-300, -1180), (-330, -1270), (-520, -1250), (-640, -1310),
                                            (-560, -1400), (-380, -1390), (-250, -1450), (-330, -1550), (-560, -1690)], passo=6)
        M.avenida(4, "Largo do Cruzeiro", [(-470 + 21 * cos(t), -1330 + 21 * sin(t)) for t in [2 * pi * k / 14 - pi / 2 for k in range(15)]], passo=5)
        M.avenida(4, "Subida do Cruzeiro", [(-560, -1400), (-522, -1402), (-478, -1375), (-470, -1351)], passo=5)
        M.cruzar_avenidas()
        self.rotatorias = []
        for x, z, R, c in ((-2230, -1130, 40, 1), (2310, 860, 40, 1), (0, 330, 46, 1), (-900, 200, 32, 2), (900, 640, 32, 2),
                           (2050, 1390, 36, 1), (-990, 700, 27, 2), (50, 1560, 27, 2), (1420, -1150, 27, 2), (180, -1590, 27, 2), (870, 20, 34, 2),
                           (-830, 1180, 24, 2), (1960, -480, 24, 2), (-1540, -330, 26, 2), (1570, 230, 34, 2), (2440, 200, 40, 1), (120, 2120, 34, 1), (-1150, -1990, 34, 1)):
            cx, cz = M.rotatoria(x, z, R, c, "Praça das Nações" if (x, z) == (0, 330) else "Rotatória")
            self.rotatorias.append((cx, cz, R, c))

    def bairros(self):
        M, rnd = self.M, self.rnd
        cont = np.array(self.contorno)

        def urbano(x, z):
            r = hypot(x, z)
            if r > 2600:
                return False
            k = int(np.hypot(cont[:, 0] - x, cont[:, 1] - z).argmin())
            return r < hypot(*cont[k]) + 4
        viad = [np.array(l.P) for l in M.linhas if l.c == 9]
        M.proibido.append(lambda x, z: any(np.hypot(P[:, 0] - x, P[:, 1] - z).min() < 30 for P in viad))
        for f in self.reservas:
            M.proibido.append(f)
        M.campo(2700, 25, dica)

        def sep(x, z):
            b = bairro(x, z)
            return b[4], b[5]

        def classe(x, z, fam):
            t = bairro(x, z)[6]
            if t in ("industrial", "logistica"):
                return 2
            if t in ("centro", "comercial", "automotivo"):
                return 3
            q = rnd.random()
            return (4 if q < 0.16 else 3) if fam else (3 if q < 0.93 else 4)

        nomes = iter(self.ruas_n[::-1])
        M.bairros(urbano, dica, sep, classe, lambda x, z, fam: next(nomes), passadas=5)
        E = M.arestas()
        E = M.largar_trechos(E, 0.16, random.Random(5))
        self.soltas, _c, self.ruins = conferir(E)
        self.arestas = E

    def montar(self):
        """Malha pronta (guardada em cache pelo conteúdo deste arquivo até aqui e do gerador da malha)."""
        fonte = Path(__file__).read_text(encoding="utf-8").split("# ==== fim da malha")[0]
        fonte += (Path(__file__).parent / "malha_organica.py").read_text(encoding="utf-8")
        f = Path(tempfile.gettempdir()) / f"itavera_malha_{hashlib.md5(fonte.encode()).hexdigest()[:12]}.pkl"
        if f.exists():
            self.arestas, self.rotatorias, self.contorno, self.soltas, self.ruins = pickle.loads(f.read_bytes())
        else:
            self.malha()
            self.bairros()
            f.write_bytes(pickle.dumps((self.arestas, self.rotatorias, self.contorno, self.soltas, self.ruins)))
        for q, (c, n, P, e) in enumerate(self.arestas):
            self.vias.append((c, self.nome_idx(n), P))
            if e == "anel":
                U.ANEIS.add(q)

    reservas = [lambda x, z: hypot(x + 690, z + 130) < 150 or (x > 2420 and abs(z - 215) < 90),
                lambda x, z: hypot((x + 470) / 1.2, z + 1330) < 250]          # morro do mirante

    # ==== fim da malha
    def urbano(self, x, z):
        r = hypot(x, z)
        if r > 2600:
            return False
        if not hasattr(self, "_cont"):
            self._cont = np.array(self.contorno)
        k = int(np.hypot(self._cont[:, 0] - x, self._cont[:, 1] - z).argmin())
        return r < hypot(*self._cont[k]) + 12

    # ------------------------------------------------------------ quadras (faces da malha)
    def faces(self):
        """Quadras da malha: polígonos fechados pelas ruas (sem os viadutos)."""
        E = [(q, P) for q, (c, _n, P, _e) in enumerate(self.arestas) if c != 9]
        saem = {}
        for q, P in E:
            for sent, L in ((0, P), (1, P[::-1])):
                saem.setdefault(L[0], []).append((math.atan2(L[1][1] - L[0][1], L[1][0] - L[0][0]), q, sent))
        for v in saem.values():
            v.sort()
        pts = {q: P for q, P in E}
        vistos, out = set(), []
        for q0, _P in E:
            for s0 in (0, 1):
                if (q0, s0) in vistos:
                    continue
                q, s, poli, lados = q0, s0, [], []
                while (q, s) not in vistos:
                    vistos.add((q, s))
                    L = pts[q] if s == 0 else pts[q][::-1]
                    poli += L[:-1]
                    lados.append(q)
                    fim = L[-1]
                    volta = next(i for i, e in enumerate(saem[fim]) if e[1] == q and e[2] == 1 - s)
                    _a, q, s = saem[fim][volta - 1]
                area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poli, poli[1:] + poli[:1])) / 2
                if 900 < abs(area) < 90000 and area > 0:
                    out.append((poli, area, lados))
        return out

    def retangulo(self, poli, lados):
        """Maior retângulo (cx, cz, a, hu, hv) dentro da quadra, já fora das calçadas."""
        folga = max(U.LARGURAS[self.arestas[q][0]] + U.CALCADAS[self.arestas[q][0]] for q in lados) + 1.2
        P = np.array(poli)
        A, B = P, np.roll(P, -1, axis=0)

        D = B - A
        L2 = np.maximum((D ** 2).sum(1), 1e-9)
        t7 = np.arange(-3, 4) / 3
        BU = np.r_[t7, t7, np.ones(7), -np.ones(7)]
        BV = np.r_[np.ones(7), -np.ones(7), t7, t7]

        def cabe(cx, cz, a, hu, hv):
            c, s = cos(a), sin(a)
            x, z = (cx + c * hu * BU - s * hv * BV)[:, None], (cz + s * hu * BU + c * hv * BV)[:, None]
            t = np.clip(((x - A[:, 0]) * D[:, 0] + (z - A[:, 1]) * D[:, 1]) / L2, 0, 1)
            if np.hypot(x - A[:, 0] - t * D[:, 0], z - A[:, 1] - t * D[:, 1]).min() < folga:
                return False
            cruza = (A[:, 1] > z) != (B[:, 1] > z)
            xi = A[:, 0] + (z - A[:, 1]) * D[:, 0] / np.where(D[:, 1] == 0, 1e-9, D[:, 1])
            return bool((((cruza & (x < xi)).sum(1) % 2) == 1).all())
        m = P.mean(0)
        melhor = (0, None)
        angs = {round(math.atan2(*(q[::-1])) % (pi / 2), 2) for q in (B - A) if hypot(*q) > 6}
        for a in sorted(angs)[::max(1, len(angs) // 6)]:
            for dx in (-9, 0, 9):
                for dz in (-9, 0, 9):
                    cx, cz = m[0] + dx, m[1] + dz
                    for prop in (1.0, 1.6, 2.3):
                        lo, hi = 0.0, 90.0
                        for _ in range(7):
                            k = (lo + hi) / 2
                            lo, hi = (k, hi) if cabe(cx, cz, a, k * math.sqrt(prop), k / math.sqrt(prop)) else (lo, k)
                        if lo * lo > melhor[0]:
                            melhor = (lo * lo, (cx, cz, a, lo * math.sqrt(prop), lo / math.sqrt(prop)))
        cx, cz, a, hu, hv = melhor[1]
        if hv > hu:
            a, hu, hv = a + pi / 2, hv, hu
        return cx, cz, a, min(hu, 46), min(hv, 34)

    def quadra(self, ri, k, i, j):
        return self._quadra

    # ------------------------------------------------------------ praças, rotatórias e parque
    def pracas(self):
        F = self.faces()
        usadas = set()
        for k, (x, z, tipo, nome) in enumerate(PRACAS):
            cand = sorted((hypot(sum(p[0] for p in f[0]) / len(f[0]) - x, sum(p[1] for p in f[0]) / len(f[0]) - z), i) for i, f in enumerate(F)
                          if i not in usadas and 4500 < f[1] < 26000)
            for d, i in cand[:14]:
                r = self.retangulo(F[i][0], F[i][2])
                if r[3] < 27 or r[4] < 19 or any(hypot(r[0] - p[0], r[1] - p[1]) < p[2] + 30 for p in self.planos):
                    continue
                usadas.add(i)
                self._quadra = r
                poli = F[i][0]
                n = len(self.formas)
                if tipo == "mercado":
                    self.mercado(*r, nome)
                elif tipo == "bosque":
                    self.bosque(*r)
                else:
                    self.praca(k, 0, 0, 0, tipo, nome)
                del n
                # a quadra inteira é da praça (nenhum lote nela)
                self.reservar(Poligono(poli))
                self.gramados.append(encolher(poli, max(U.LARGURAS[self.arestas[q][0]] + U.CALCADAS[self.arestas[q][0]] for q in F[i][2]) + 0.3))
                R = max(hypot(p[0] - r[0], p[1] - r[1]) for p in poli)
                self.planos.append((r[0], r[1], min(R + 6, 105)))
                print(f"  praça {tipo:11s} a {d:3.0f} m do lugar pedido: {2 * r[3]:.0f} x {2 * r[4]:.0f} m em ({r[0]:.0f}, {r[1]:.0f})")
                break
            else:
                raise ValueError(f"sem quadra para a praça {tipo} em {(x, z)}")

    def mercado(self, cx, cz, a, hu, hv, nome):
        self.piso_rect(cx, cz, hu, hv, a)
        w, d = min(40, hu * 1.3), min(22, hv * 0.95)
        self.marco("mercado", cx, cz, -a, w=w, d=d, h=7.5, reservar=(w / 2 + 1, d / 2 + 1), solido=True, nome=nome)
        for q in range(9):
            for sv in (-1, 1):
                u, v = -hu + 4 + (2 * hu - 8) * q / 8, sv * (hv - 2.2)
                x, z = cx + cos(a) * u - sin(a) * v, cz + sin(a) * u + cos(a) * v
                self.mob(POSTE, x, z, a) if q % 4 == 2 else self.arvore(x, z, [SIBIPIRUNA, IPE_AMARELO][q % 2], 1.1)

    def bosque(self, cx, cz, a, hu, hv):
        for _ in range(int(hu * hv / 22)):
            u, v = self.rnd.uniform(-hu, hu), self.rnd.uniform(-hv, hv)
            if abs(v) > 3 and abs(u) > 3:
                self.arvore(cx + cos(a) * u - sin(a) * v, cz + sin(a) * u + cos(a) * v, self.rnd.choice([REDONDA, SIBIPIRUNA, IPE_ROXO, REDONDA, IPE_AMARELO]), self.rnd.uniform(1, 1.5))
        self.piso_rect(cx, cz, hu, 1.6, a)
        self.piso_rect(cx, cz, 1.6, hv, a)

    def ilhas(self):
        """Miolo das rotatórias: gramado, jardim, palmeiras e, em cada uma, uma coisa diferente no centro."""
        for k, (cx, cz, R, c) in enumerate(self.rotatorias):
            r = R - U.LARGURAS[c] - U.CALCADAS[c] - 0.3
            self.reservar(Forma(cx, cz, R - U.LARGURAS[c] - 0.5))
            self.gramado_circ(cx, cz, r)
            self.planos.append((cx, cz, R + 18))
            if k == 2:                                        # Praça das Nações: a fonte grande
                self.marco("chafariz", cx, cz, 0, r=11, estilo="monumental", reservar=(13,), solido=True)
                self.anel_bancos_postes(cx, cz, 18, n_bancos=10, n_postes=6)
            elif r > 17 and k % 2:
                self.marco("relogio_flores", cx, cz, k, r=min(11, r - 6), reservar=(min(11, r - 6) + 2,), solido=True)
            elif r > 17:
                self.marco("monumento", cx, cz, k * 0.8, estilo="obelisco" if k % 4 else "estatua", reservar=(4.5,), solido=True)
                self.marco("jardim", cx, cz, 0, r=10, estilo="aneis")
            else:
                self.marco("jardim", cx, cz, 0, r=min(7, r - 3), estilo="mandala", reservar=(min(7, r - 3) + 1,), solido=True)
            n = max(5, int(2 * pi * (r - 2.5) / 9))
            for q in range(n):
                a = 2 * pi * q / n + k
                x, z = cx + (r - 2.2) * cos(a), cz + (r - 2.2) * sin(a)
                if q % 4 == 3 and r > 16:
                    self.mob(POSTE, x, z, a)
                else:
                    self.arvore(x, z, [PALMEIRA, IPE_AMARELO, PALMEIRA, SIBIPIRUNA, IPE_ROXO][k % 5], 1.15)

    def represa(self):
        """Parque da Represa: lago com prainha e píer, calçadão, brinquedos e bosque, a oeste do centro."""
        cx, cz = -690, -130
        rl = lambda t: 88 + 13 * sin(2 * t + 1) + 8 * sin(3 * t + 0.4)  # noqa: E731
        self.agua([(cx + 1.12 * rl(t) * cos(t), cz + rl(t) * sin(t)) for t in [2 * pi * k / 72 for k in range(72)]], tipo="lago", borda="praia")
        self.reservar(Forma(cx, cz, 162))
        self.planos.append((cx, cz, 168))
        for q in range(64):
            a = 2 * pi * (q + 0.5) / 64
            self.piso_rect(cx + 134 * cos(a), cz + 134 * sin(a), 2 * pi * 134 / 128 + 0.5, 2.2, a + pi / 2)
            if q % 4 == 0:
                self.mob(POSTE, cx + 137.5 * cos(a), cz + 137.5 * sin(a), a)
            elif q % 4 == 2:
                self.banco_para(cx + 137.5 * cos(a), cz + 137.5 * sin(a), cx, cz)

        def marco(tipo, g, dist, res, frente=pi, **kw):
            x, z = cx + dist * cos(g * DEG), cz + dist * sin(g * DEG)
            self.marco(tipo, x, z, pi / 2 - g * DEG + frente, reservar=res, solido=True, **kw)
        marco("coreto", 20, 151, (7,), r=5.2)
        marco("playground", 140, 150, (11, 8))
        marco("pergolado", 250, 150, (14, 4), w=26, d=5)
        # concha acústica com o palco de costas para o lago e a plateia na grama (a 310 graus a Alameda passa rente ao parque:
        # ali só cabe um gramado livre)
        self.reservar(Forma(cx + 152 * cos(310 * DEG), cz + 152 * sin(310 * DEG), 18, 10, a=310 * DEG - pi / 2), solido=True)
        ga, da = 352, 146
        ax, az = cx + da * cos(ga * DEG), cz + da * sin(ga * DEG)
        marco("anfiteatro", ga, da, None, frente=0, r=22)
        self.reservar(Forma(ax + 10 * cos(ga * DEG), az + 10 * sin(ga * DEG), 25))
        # píer: do calçadão para dentro do lago
        gp, lago = 8, self.aguas[0]["pts"]
        dp = next(d for d in range(100, 134) if ate_margem(lago, cx + d * cos(gp * DEG), cz + d * sin(gp * DEG)) >= 7.5)   # antes de a areia descer
        marco("trapiche", gp, dp, None, comp=48, larg=3.4)
        dm, hp = (dp - 0.4 + 132.5) / 2, (132.5 - dp + 0.4) / 2
        self.piso_rect(cx + dm * cos(gp * DEG), cz + dm * sin(gp * DEG), hp, 1.7, gp * DEG)
        px, pz = cx + dp * cos(gp * DEG), cz + dp * sin(gp * DEG)
        for _ in range(150):
            a, r = self.rnd.uniform(0, 2 * pi), self.rnd.choice([self.rnd.uniform(116, 129), self.rnd.uniform(140, 160)])
            x, z = cx + r * cos(a), cz + r * sin(a)
            if not self.eh_solido(x, z) and not poly_dentro(self.aguas[0]["pts"], cx + (r - 9) * cos(a), cz + (r - 9) * sin(a)):
                esp, esc = self.rnd.choice([IPE_ROXO, SIBIPIRUNA, REDONDA, IPE_AMARELO, PINHEIRO, IPE_ROSA]), self.rnd.uniform(0.9, 1.4)
                if ate_margem(lago, x, z) > 10 and hypot(x - ax - 10 * cos(ga * DEG), z - az - 10 * sin(ga * DEG)) > 27 and hypot(x - px, z - pz) > 13:
                    self.arvore(x, z, esp, esc)
        for k in range(0, 72, 4):                                # coqueiros na beira da areia
            (x0, z0), a = lago[k], math.atan2(lago[k][1] - cz, lago[k][0] - cx)
            x, z = x0 + 8.5 * cos(a), z0 + 8.5 * sin(a)
            if hypot(x - px, z - pz) > 11:
                self.arvore(x, z, PALMEIRA, 0.95 + 0.05 * (k % 3))
        # alto do morro: o cruzeiro e o mirante
        self.reservar(Forma(-470, -1330, 60))
        self.planos.append((-470, -1330, 32))
        self.piso_circ(-470, -1330, 14.6)
        self.marco("monumento", -470, -1330, 0.4, estilo="obelisco", reservar=(5,), solido=True)
        self.anel_bancos_postes(-470, -1330, 10, n_bancos=7, n_postes=4)

    def palmeiras(self):
        """Árvores no canteiro central das avenidas."""
        for c, ni, P in self.vias:
            if c != 10:
                continue
            S = comprimentos(P)
            esp = PALMEIRA if self.nomes[ni].endswith("Nações") else IPE_AMARELO
            s = 34.0
            while s < S[-1] - 34:
                x, z = ponto_em(P, S, s)
                self.arvore(x, z, esp, 1.05 if esp == PALMEIRA else 0.85)
                s += 13.0

    # ------------------------------------------------------------ serviços
    def servicos(self):
        self.ocupados = []
        S = self.sites
        S["parking"] = self.terreno("edifício-garagem", (330, -30), -39, 72, 54, (10, 1, 2, 3), 0.05, raio=1500)
        p = S["parking"]
        a = p.pop("a")
        p["x"], p["z"] = round(p["x"] - sin(a) * 31, 3), round(p["z"] + cos(a) * 31, 3)
        p["rotation"] = round(-a, 5)

        def lote(id, alvo, u0, u1, fundo, classes, folga, raio=700):
            t = self.terreno(id, alvo, -u1, -u0, fundo, classes, folga, raio=raio)
            a = t.pop("a")
            return {**t, "rotation": round(math.atan2(sin(a), -cos(a)), 5)}
        S["freight"] = {"carga": self.terreno("centro de carga", (1900, 1000), -28, 28, 37, (0, 1, 2), 0.0, raio=900),
                        "descarga": self.terreno("centro de descarga", (-1900, -700), -28, 28, 37, (0, 1, 2, 3), 0.0, raio=900)}
        S["dealer"] = lote("concessionária", (-1650, -30), -17.6, 17.6, 33, (10, 1, 2), 0.05)
        S["club"] = lote("boate", (520, -560), -18.8, 18.8, 41, (1, 2, 3), 0.55, raio=900)
        S["workshop"] = lote("oficina", (-1650, -520), -13.6, 13.6, 32, (1, 2, 3), 0.45)
        S["residence"] = lote("residência", (-640, 900), -5.9, 5.9, 26, (3,), 0.0)
        S["garages"] = [{"id": f"itavera-{i + 1}", "number": i + 1, **lote(f"garagem {i + 1}", q, -8.6, 8.6, 21, (1, 2, 3), 0.05)}
                        for i, q in enumerate(((-250, 520), (1700, -600), (-300, 1500)))]
        S["restaurants"] = {}
        for id, x, z, w, d in (("cantina-da-serra", 260, 560, 30, 22), ("pedra-branca", -330, -160, 32, 22), ("temaki-do-vale", 640, -470, 32, 22),
                               ("chapa-da-vila", -1700, 560, 30, 21), ("doca-7", 1560, 1000, 36, 24), ("parada-dos-canteiros", -1150, 60, 36, 24),
                               ("la-catrina", -560, 420, 30, 22), ("forno-do-alto", -1180, 1330, 30, 22), ("padaria-cantareira", -60, -1520, 30, 21),
                               ("costelao-itavera", 1700, -820, 32, 24), ("burger-do-elevado", 1200, 1150, 34, 22), ("mirante-grill", -760, -1080, 32, 22)):
            t = self.terreno("restaurante " + id, (x, z), -w / 2, w / 2, d, (10, 1, 2, 3), 0.05, raio=650, longe=200)
            S["restaurants"][id] = {"x": t["x"], "z": t["z"], "a": t["a"], "w": w, "d": d, "walk": t["sidewalk"], "street": t["street"]}
        for id, x, z in (("itavera-nacoes", -1500, 60), ("itavera-vale", 420, -330), ("itavera-leste", 1430, -900), ("itavera-porto", 1600, 1500),
                         ("itavera-granito", 100, 1350), ("itavera-serra", -1000, 1450), ("itavera-norte", 150, -1750), ("itavera-oeste", -2100, -480),
                         ("itavera-industrial", 1850, 620)):
            t = self.terreno("posto " + id, (x, z), -15, 15, 24, (10, 1, 2), 0.15, raio=800, longe=200)
            self.postos.append({"id": id, "rua": t["street"], "x": round(t["x"], 2), "z": round(t["z"], 2), "a": round(t["a"], 4)})

    def terreno(self, id, alvo, u0, u1, fundo, *a, **k):
        t = super().terreno(id, alvo, u0, u1, fundo, *a, **k)
        um = (u0 + u1) / 2
        x, z = t["x"] + cos(t["a"]) * um - sin(t["a"]) * fundo / 2, t["z"] + sin(t["a"]) * um + cos(t["a"]) * fundo / 2
        self.planos.append((x, z, hypot((u1 - u0) / 2, fundo / 2) + 16))
        return t


class Poligono(Forma):
    def __init__(self, P):
        x, z = [p[0] for p in P], [p[1] for p in P]
        cx, cz = (min(x) + max(x)) / 2, (min(z) + max(z)) / 2
        super().__init__(cx, cz, hypot(max(x) - cx, max(z) - cz))
        self.P = P

    def dentro(self, x, z):
        return hypot(x - self.cx, z - self.cz) <= self.hw and poly_dentro(self.P, x, z)


def encolher(P, d):
    """Polígono recuado d m para dentro (raster fino: aguenta quinas e curvas)."""
    x0, z0 = min(p[0] for p in P) - 2, min(p[1] for p in P) - 2
    W, H = int(max(p[0] for p in P) + 2 - x0) + 1, int(max(p[1] for p in P) + 2 - z0) + 1
    from scipy import ndimage
    from gerar_terreno import dentro_poligono
    X, Z = np.meshgrid(x0 + (np.arange(W * 2) + .5) / 2, z0 + (np.arange(H * 2) + .5) / 2)
    m = dentro_poligono(X.ravel(), Z.ravel(), np.array(P)).reshape(X.shape)
    D = ndimage.distance_transform_edt(m, sampling=.5) - d
    g = U.Grade.__new__(U.Grade)
    g.x0, g.z0, g.H, g.W = x0, z0, D.shape[0], D.shape[1]
    pts = max(U.contornos(D.astype(np.float32), g), key=lambda l: len(l[0]))[0]
    return [pts[i] for i in U.rdp(pts, 0.25)][:-1]


# praças: (x, z desejados, tipo, nome)
PRACAS = [
    (-210, 60, "matriz", "Matriz de Nossa Senhora do Rosário"), (260, 190, "civica", "Prefeitura de Itaverá"), (330, -650, "relogio", None),
    (-520, 560, "mercado", "MERCADO MUNICIPAL"), (440, 760, "monumental", None), (-1720, 480, "infantil", None), (-1250, 1080, "capela", "Capela do Alto"),
    (-400, 1500, "flores", None), (520, 1690, "feira", None), (1150, -300, "infantil", None), (1900, -350, "flores", None), (980, -1220, "bosque", None),
    (30, -1700, "matriz", "Igreja de São Bento"), (-1500, -1150, "capela", "Capela de Santa Bárbara"), (-1800, 850, "bosque", None), (1150, 1700, "infantil", None),
]

ZONAS = {
    "centro": {U.COMERCIO: 24, U.MISTO: 22, U.PREDIO: 10, U.COMERCIAL: 20, U.TORRE: 13, U.ESTACIONAMENTO: 5, U.SOBRADO: 3},
    "comercial": {U.COMERCIO: 42, U.MISTO: 24, U.COMERCIAL: 5, U.PREDIO: 6, U.MERCADO: 3, U.ESTACIONAMENTO: 5, U.SOBRADO: 8, U.CASA: 6, U.OFICINA: 2},
    "avenida": {U.COMERCIO: 26, U.MISTO: 14, U.GALPAO: 5, U.MERCADO: 5, U.PREDIO: 11, U.COMERCIAL: 8, U.TORRE: 6, U.CASA: 6, U.SOBRADO: 7, U.VAGO: 3,
                U.ESTACIONAMENTO: 4, U.OFICINA: 2, U.CONCESSIONARIA: 2},
    "automotivo": {U.CONCESSIONARIA: 26, U.OFICINA: 34, U.COMERCIO: 14, U.GALPAO: 10, U.ESTACIONAMENTO: 9, U.MISTO: 5, U.VAGO: 3},
    "bairro": {U.CASA: 44, U.SOBRADO: 22, U.CASA_SIMPLES: 9, U.PREDIO: 5, U.COMERCIO: 7, U.MISTO: 4, U.VAGO: 5, U.OFICINA: 1},
    "nobre": {U.SOBRADO: 46, U.CASA: 30, U.PREDIO: 7, U.TORRE: 5, U.VAGO: 7, U.COMERCIO: 2},
    "expansao": {U.VAGO: 34, U.CASA: 22, U.CASA_SIMPLES: 18, U.SOBRADO: 10, U.OBRA: 9, U.GALPAO: 3, U.COMERCIO: 3},
    "industrial": {U.INDUSTRIA: 40, U.GALPAO: 24, U.LOGISTICO: 12, U.PATIO: 9, U.VAGO: 5, U.OFICINA: 6},
    "logistica": {U.LOGISTICO: 50, U.PATIO: 20, U.GALPAO: 14, U.INDUSTRIA: 8, U.VAGO: 5, U.ESTACIONAMENTO: 3},
    "contorno": {U.GALPAO: 22, U.VAGO: 24, U.OFICINA: 10, U.MERCADO: 5, U.LOGISTICO: 8, U.CASA_SIMPLES: 10, U.CASA: 8, U.COMERCIO: 8, U.CONCESSIONARIA: 4},
}


def zona(x, z, c):
    t = bairro(x, z)[6]
    if t in ("industrial", "logistica", "automotivo"):
        return t
    if hypot(x, z - 60) < 430:
        return "centro"
    if c == 0:
        return "contorno"
    if c in (1, 10):
        return "centro" if t == "centro" else "avenida"
    if c == 2 and t in ("bairro", "nobre"):
        return "comercial" if ruido_zona(x, z) > 0.5 else t
    return t



def ate_margem(P, x, z):
    """Distância de (x, z) à margem do lago P (negativa dentro d'água)."""
    d = min(dist_trecho(x, z, a, b) for a, b in zip(P, P[1:] + P[:1]))
    return -d if poly_dentro(P, x, z) else d


def dist_trecho(x, z, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]
    t = max(0, min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)))
    return hypot(x - a[0] - dx * t, z - a[1] - dz * t)


ruido_zona = U.ruido(31, 420.0)


def cidade():
    T = Itavera()
    T.montar()
    if "--so-malha" in sys.argv:
        return T
    T.portal("Rodovia da Serra", PORTAL_R, 215, pi / 2, destino="Salto de Pirapora")
    T.tunel.update(para="salto", nome="Túnel de Itaverá")
    T.vias[:] = [(c, n, P + [(PORTAL_R + 30, 215.0), (PORTAL_R + 85, 215.0)]) if P[-1] == (float(PORTAL_R), 215.0) else (c, n, P) for c, n, P in T.vias]
    T.ilhas()
    T.represa()
    for (c, _n, P) in T.vias:                                  # nada debaixo nem rente aos viadutos
        if c == 9:
            for a, b in zip(P, P[1:]):
                T.reservar(Forma((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 13))
    T.pracas()
    T.indice()
    T.servicos()
    T.palmeiras()
    q = next(i for i, (c, n, P) in enumerate(T.vias) if T.nomes[n] == "Avenida Itaverá" and c == 1 and 60 < P[0][1] < 250 or
             T.nomes[n] == "Avenida Itaverá" and c == 1 and -150 < P[-1][1] < 250)
    T.inicio_em(q, 0.4)
    T.paleta = {                                               # terracota, granito e concreto claro: a cor das pedreiras
        "casa": ["#efe3d0", "#e3c9a8", "#d9a98a", "#c98f6b", "#f2ead9", "#d8d2c4", "#e8bf9a", "#bfc4bb", "#f5f1e8", "#cdb08e"],
        "loja": ["#a4472c", "#3b4a54", "#c97b3d", "#6d7f6a", "#8c2f39", "#d9b26a", "#2f5d62", "#5b4a42", "#e8e0d0"],
        "predio": ["#d9d4ca", "#c4b8a6", "#b9b6b0", "#e6ddcf", "#a89f94", "#cdbfae", "#8f9498"],
        "vidro": ["#5b7480", "#46605f", "#6f7f86", "#3e5566", "#7d8a86"],
        "telha": ["#9c4a30", "#8a3d28", "#ad5a3a", "#7b3b2a", "#94523a"],
        "galpao": ["#8f989c", "#b4b0a6", "#7a6a5c", "#5d7280", "#a8704c", "#c9c4b8"],
        "arrimo": ["#9a958c", "#a8a196", "#8c8780", "#b3aca0"],
    }
    U.ZONAS.update(ZONAS)
    U.DIM[U.COMERCIAL] = ((18, 28), (20, 32), (0, 3), (5, 14))
    U.DIM[U.TORRE] = ((22, 30), (26, 36), (6, 9), (9, 17))
    U.DIM = {t: ((w[0] * 1.2, w[1] * 1.25), d, r, h) if t in (U.CASA, U.SOBRADO, U.CASA_SIMPLES, U.COMERCIO, U.MISTO, U.VAGO) else (w, d, r, h)
             for t, (w, d, r, h) in U.DIM.items()}
    T.zona_fn = zona
    serra = [p for c, n, P in T.vias if T.nomes[n] == "Estrada da Serra" for p in P][::2]     # mata dos dois lados da estrada da serra
    T.mata = [(x + T.rnd.uniform(-75, 75), z + T.rnd.uniform(-75, 75)) for _ in range(12) for x, z in serra]
    for _ in range(9000):                                      # fundos de quintal e miolo das quadras
        a, r = T.rnd.uniform(0, 2 * pi), 2250 * math.sqrt(T.rnd.random())
        T.mata.append((r * cos(a), r * sin(a)))
    return T


# ============================================================================================== relevo
def relevo(T, D):
    """Relevo da cidade (funções de gerar_terreno.py, com o relevo sintético no lugar dos modelos de elevação)."""
    import zlib
    import gerar_terreno as G
    G.SIGMA.update({9: 20, 10: 24}), G.RAMPA_MAX.update({9: .10, 10: .08, 0: .08, 1: .10, 2: .10, 3: .13, 4: .15})
    c, X, Z = G.grade(G.MEIA, G.PASSO)
    gc, GX, GZ = G.grade(G.G_MEIA, G.G_PASSO)
    N16 = np.array([[natural(x, z) for x in c[::4]] for z in c[::4]])         # a cada 16 m e interpolado (curvas suaves)
    from scipy import ndimage
    n = len(c)
    ij = np.mgrid[0:n, 0:n] / 4.0
    N = ndimage.map_coordinates(N16, ij, order=3, mode="nearest")
    TG = np.array([[natural(x, z) for x in gc] for z in gc])
    for x, z, R in T.planos:                                                   # praças, rotatórias, terrenos: planos
        i0, i1 = max(0, int((z - R - 40 + G.MEIA) // G.PASSO)), min(n, int((z + R + 40 + G.MEIA) // G.PASSO) + 2)
        j0, j1 = max(0, int((x - R - 40 + G.MEIA) // G.PASSO)), min(n, int((x + R + 40 + G.MEIA) // G.PASSO) + 2)
        d = np.hypot(X[i0:i1, j0:j1] - x, Z[i0:i1, j0:j1] - z)
        sub = N[i0:i1, j0:j1]
        q = np.clip((R + 40 - d) / 40, 0, 1)
        q = q * q * (3 - 2 * q)
        sub[:] = sub * (1 - q) + sub[d < R].mean() * q
    larguras = {int(k): v for k, v in D["larguras"].items()}
    calcadas = {int(k): v for k, v in D["calcadas"].items()}
    todas = G.ler_ruas(D)
    # sob os viadutos o perfil não segue o vale: vai reto de uma ponta à outra
    Tr = N
    ruas = [r for r in todas if r["c"] != 9]
    nos = G.condicionar_ruas(ruas, Tr, larguras)
    leito, baixo, cima = G.gravar_ruas(ruas, N, larguras, calcadas, c)
    conflito = baixo > cima
    H = np.clip(N, baixo, cima)
    H[conflito] = (baixo[conflito] + cima[conflito]) / 2
    H = np.where(np.isfinite(leito), leito, H)
    corredor = np.isfinite(leito)
    # tabuleiros
    chave = lambda p: (int(round(p[0] * 10)), int(round(p[1] * 10)))  # noqa: E731
    viadutos = []
    for r in todas:
        if r["c"] != 9:
            continue
        Q, s = G.densificar(r["P"], 5.0)
        nomev = next(e[1] for (cc, _n, P, e) in T.arestas if cc == 9 and P[0] == tuple(r["P"][0]))
        L = s[-1]
        fim = []
        for ponta, p, dd in ((0, Q[0], Q[1] - Q[0]), (1, Q[-1], Q[-1] - Q[-2])):
            no = nos[chave(p)]
            v, pt = no["inc"][0]
            h, sv = v["h"], v["s"]
            k = min(len(h) - 1, 4)
            g = (h[k] - h[0]) / sv[k] if pt == "a" else (h[-1] - h[-1 - k]) / (sv[-1] - sv[-1 - k])
            u = (v["Q"][k] - v["Q"][0]) if pt == "a" else (v["Q"][-1] - v["Q"][-1 - k])
            if u @ dd < 0:
                g = -g
            fim.append((h[0] if pt == "a" else h[-1], g))
        (y0, g0), (y1, g1) = fim
        t = s / L
        y = (2 * t**3 - 3 * t**2 + 1) * y0 + (t**3 - 2 * t**2 + t) * L * g0 * .6 + (3 * t**2 - 2 * t**3) * y1 + (t**3 - t**2) * L * g1 * .6
        if nomev.startswith("Elevado"):
            m = np.clip(np.minimum(s, L - s) / 150, 0, 1)
            y = y + 5.4 * m * m * (3 - 2 * m)
        viadutos.append(dict(nome=nomev, i=r["i"], Q=Q, y=y, s=s))
    # o chão debaixo do tabuleiro (logo depois do encontro) fica abaixo dele
    from scipy.spatial import cKDTree
    for v in viadutos:
        i0, i1 = [int((q + G.MEIA) // G.PASSO) for q in (v["Q"][:, 1].min() - 30, v["Q"][:, 1].max() + 30)]
        j0, j1 = [int((q + G.MEIA) // G.PASSO) for q in (v["Q"][:, 0].min() - 30, v["Q"][:, 0].max() + 30)]
        d, k = cKDTree(v["Q"]).query(np.c_[X[i0:i1, j0:j1].ravel(), Z[i0:i1, j0:j1].ravel()])
        d, k = d.reshape(i1 - i0, -1), k.reshape(i1 - i0, -1)
        s, y = v["s"][k], v["y"][k]
        beira = np.minimum(s, v["s"][-1] - s)
        m = (d < 14) & (beira > 5)
        sub = H[i0:i1, j0:j1]
        sub[m] = np.minimum(sub[m], (y - np.clip((beira - 5) * .09, 0.12, .9))[m])
    cota, _dono, geo = G.gravar_lotes(D, H, c, corredor)
    em_praca = np.zeros(H.shape, bool)
    G.gravar_pracas(D, H, c, corredor, em_praca)
    cota, _desceu = G.platos_exatos(H, c, cota, geo, corredor | em_praca)
    # bacia dos lagos com prainha: a areia começa a descer 7 m antes da margem (Town.js põe a água 0,42 m abaixo do gramado)
    for w in T.aguas:
        if w.get("borda") != "praia":
            continue
        xs, zs = [p[0] for p in w["pts"]], [p[1] for p in w["pts"]]
        for i in range(int((min(zs) - 12 + G.MEIA) // G.PASSO), int((max(zs) + 12 + G.MEIA) // G.PASSO) + 2):
            for j in range(int((min(xs) - 12 + G.MEIA) // G.PASSO), int((max(xs) + 12 + G.MEIA) // G.PASSO) + 2):
                H[i, j] -= np.interp(-ate_margem(w["pts"], c[j], c[i]), [-7, 0, 6, 16, 30], [0, .42, 1.05, 2.4, 3.2])
    datum = float(G.bilinear(H, 0.0, 330.0))
    dentro = (np.abs(GX) <= G.MEIA) & (np.abs(GZ) <= G.MEIA)
    TG[dentro] = G.bilinear(H, GX[dentro], GZ[dentro])
    # conferência
    rampas = [np.abs(np.diff(r["h"]) / np.maximum(np.diff(r["s"]), 1e-6)).max() for r in ruas if len(r["s"]) > 1]
    muros = G.muros_dos_lotes(H, cota, geo)
    print(f"  relevo: y de {H.min() - datum:+.0f} a {H.max() - datum:+.0f} m; rampa máx. {max(rampas) * 100:.1f}%, média das máximas "
          f"{np.mean(rampas) * 100:.1f}%; {conflito.sum()} conflitos de talude; muros > 1,5 m: {len(muros)} (máx. {max([m[4] for m in muros] or [0]):.1f} m)")
    for v in viadutos:
        # altura livre sobre as ruas que passam embaixo
        livre = 99
        for r in ruas:
            dd, k = cKDTree(v["Q"]).query(r["Q"])
            b = np.minimum(v["s"][k], v["s"][-1] - v["s"][k])
            m = (dd < 6) & (b > 12)
            if m.any():
                livre = min(livre, float((v["y"][k][m] - r["h"][m]).min()))
        gr = np.abs(np.diff(v["y"]) / np.diff(v["s"])).max() * 100
        print(f"  {v['nome']}: {v['s'][-1]:.0f} m, y {v['y'].min() - datum:+.1f}..{v['y'].max() - datum:+.1f}, rampa {gr:.1f}%, livre sobre a rua {livre:.1f} m")
    D["viadutos"] = [{"nome": v["nome"], "via": v["i"], "meia": 6.0,
                      "pts": [q for (x, z), y in zip(v["Q"], v["y"]) for q in (round(x, 2), round(float(y - datum), 3), round(z, 2))]} for v in viadutos]
    base = float(np.floor(min(H.min(), TG.min())))
    blob = zlib.compress(G.codificar(H, base).tobytes() + G.codificar(TG, base).tobytes(), 9)
    d = RAIZ / "assets" / "maps" / "itavera"
    d.mkdir(parents=True, exist_ok=True)
    (d / "itavera.terrain.bin").write_bytes(blob)
    lotes = D["lotes"]
    meta = {"versao": 1, "gerador": "tools/gerar_itavera.py", "fontes": ["Relevo fictício"], "datum": round(datum, 2), "escala": 0.01, "base": base,
            "codificacao": "zlib; int16 little-endian em cm acima de base; cada linha guarda o 1o valor e as diferenças ao vizinho",
            "fina": {"meia": G.MEIA, "passo": G.PASSO, "n": G.N}, "grossa": {"meia": G.G_MEIA, "passo": G.G_PASSO, "n": G.GN},
            "mapa": {"arquivo": "itavera.json", "lotes": len(lotes) // 11, "soma_lotes": G.soma_lotes(lotes)},
            "lotes_cota_cm": [int(round((v - round(datum, 2)) * 100)) for v in cota]}
    (d / "itavera.terrain.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8")
    print(f"  itavera.terrain.bin: {len(blob) / 1e6:.2f} MB")
    return H - datum


def previa(T, caminho):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig, ax = plt.subplots(figsize=(13, 13), dpi=100)
    g = np.linspace(-3000, 3000, 151)
    Z = np.array([[natural(x, z) for x in g] for z in g])
    ax.contourf(g, g, Z, levels=20, cmap="terrain", alpha=.55)
    ax.contour(g, g, Z, levels=np.arange(-20, 140, 5), colors="k", linewidths=.25)
    cor = {0: "#c0392b", 10: "#e67e22", 1: "#e6b800", 2: "#2c5fa8", 3: "#222", 4: "#777", 9: "#d0f", 7: "#8a5a2b"}
    for c, _n, P, e in T.arestas:
        ax.plot([p[0] for p in P], [p[1] for p in P], color=cor.get(c, "k"), lw={0: 3, 10: 3.4, 1: 2.4, 2: 1.8, 9: 4}.get(c, .9))
    for p in T.soltas:
        ax.plot(*p, "rx")
    for p in T.ruins:
        ax.plot(*p, "m*", ms=9)
    ax.set_xlim(-3000, 3000), ax.set_ylim(3000, -3000), ax.set_aspect("equal")
    fig.tight_layout(), fig.savefig(caminho), plt.close(fig)


if __name__ == "__main__":
    import time
    t0 = time.time()
    if "--so-malha" in sys.argv:
        T = Itavera()
        T.montar()
        previa(T, str(RAIZ / "tools" / "_mapa_itavera.png"))
        sys.exit()
    T = cidade()
    saida = T.gerar()
    saida["aneis"] = sorted(U.ANEIS)                           # vias de mão única (rotatórias)
    M = saida["mobiliario"]                                    # no largo do mirante os fios cruzariam o monumento: cada poste fica sozinho
    for k in range(0, len(M), 5):
        if M[k] == POSTE and M[k + 4] and math.hypot(M[k + 1] / 10 + 470, M[k + 2] / 10 + 1330) < 36:
            M[k + 4] = 900000 + k
    relevo(T, saida)
    T.salvar(saida)
    f = RAIZ / "src" / "environment" / "maps" / "itavera.sites.json"
    f.write_text(json.dumps(T.sites, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if "--sem-imagem" not in sys.argv:
        T.desenho(saida, str(RAIZ / "tools" / "_mapa_itavera.png"))
    print(f"pronto em {time.time() - t0:.0f} s")
