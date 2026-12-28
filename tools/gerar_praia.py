"""Gera a Enseada do Sol, a cidade da praia (inventada): assets/maps/enseada_do_sol/enseada_do_sol.json, lido por CityMap,
e os terrenos dos serviços dela (src/environment/maps/praia.sites.json).

A orla (Avenida Beira-Mar) acompanha a curva da enseada, as ruas formam uma grade até o pé da serra e a Estrada da
Serra sobe até o túnel que leva de volta a Salto de Pirapora. O mar fica ao sul (z positivo).

É feita com as mesmas ferramentas das outras cidades: a malha e as praças de cidades_mar.py e gerar_aurora.py e o
planejamento urbano de urbanismo.py (meios-fios, quadras, lotes, árvores e mobiliário; "versao": 2). O que é só dela:
  - travessas de bloquete ou paralelepípedo cortando as quadras de 115 m ao meio (sem elas, o miolo ficaria vazio);
  - as zonas (orla de torres e hotéis, centro, pousadas, bairros e os galpões junto da serra) e a paleta praiana;
  - "litoral": linha da costa, calçadão, pier, coqueiros, guarda-sóis, quiosques, morros, farol, peixaria e os
    limites da área jogável (ver Coast.js e FishMarket.js).

Os serviços (posto, garagens, centros de carga, restaurantes e peixaria) ficam nas mesmas ruas de sempre; o lugar exato
sai daqui, no fim da calçada, e vai para o JSON dos terrenos.

Uso:  python tools/gerar_praia.py   (depois: node tools/gerar_fretes.mjs, gerar_entregas.mjs, gerar_pontos_taxi.mjs,
      gerar_corridas.mjs, gerar_circuitos.mjs e python tools/embed_assets.py)
"""
import json
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import urbanismo as U  # noqa: E402
from cidades_mar import (  # noqa: E402
    Cidade, Forma, RAIZ, REDONDA, IPE_AMARELO, IPE_ROSA, PALMEIRA, ARBUSTO, COQUEIRO, SIBIPIRUNA, POSTE, BANCO, LIXEIRA, BANCA,
)
from gerar_aurora import Aurora  # noqa: E402

MEIA = 1700
pi, hypot = math.pi, math.hypot


def costa(x):
    """Linha d'água: a enseada é mais funda no meio (z menor) e abre para o mar nas pontas."""
    return 520 + 150 * (x / 1300) ** 2


def avenida(x):
    return costa(x) - 75


XS = [-1150 + 115 * k for k in range(21)]                  # ruas norte-sul (x = 0 é a Avenida Central)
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
TRAVESSAS = ["Siri", "Tatuí", "Marisco", "Robalo", "Tainha", "Garoupa", "Pitu", "Badejo", "Cavalo-Marinho", "Búzio", "Arraia",
             "Sardinha", "Pescada", "Estrela-do-Mar", "Lagosta", "Caranguejo", "Polvo", "Água-Viva", "Ouriço", "Manjuba"]
SUFIXO = ["", " de Dentro", " Velho", " Novo", " da Vila", " do Meio", " Pequeno", " Grande"]

BORDA_ORLA = 18.0                                          # do eixo da avenida à areia (fim do calçadão)
FIM_CALCADA = U.LARGURAS[1] + U.CALCADAS[1]                 # do eixo da avenida ao fim da calçada dela
LOCAL = U.LARGURAS[3] + U.CALCADAS[3]                       # idem nas ruas da grade
PIER_X, PIER_LARG, PIER_COMP = 180.0, 4.5, 210.0

# morros: [x, z, raio leste-oeste, altura, raio norte-sul]
MORROS = [
    (-800, -660, 380, 120, 190), (800, -660, 380, 135, 190),        # atrás da cidade
    (-340, -860, 230, 150, 330), (340, -860, 230, 170, 330),        # dos dois lados da serra
    (0, -1520, 420, 230, 240),                                      # serra atrás do túnel
    (-1520, -80, 310, 160, 640), (1520, -80, 310, 170, 640),         # laterais
    (-1620, 640, 270, 95, 270), (1620, 660, 270, 105, 270),          # pontas da enseada (costões)
    (-900, -1100, 420, 200, 300), (900, -1100, 420, 210, 300),       # fundo
]
FAROL = (1560, 760)

# praças: (coluna, linha, metade, tipo, nome). A coluna k vai da rua XS[k] à seguinte; a linha j, da rua ZS[j] para o norte.
# metade: "s"/"n" (travessa leste-oeste) ou "o"/"l" (travessa norte-sul); a outra metade continua com lotes
PRACAS = [
    (8, 1, "n", "matriz", "Igreja de Nossa Senhora dos Navegantes"),
    (12, 2, "s", "relogio", None),
    (4, 2, "s", "capela", "Capela de São Pedro Pescador"),
    (15, 2, "n", "monumental", None),
    (1, 3, "s", "infantil", None),
    (17, 4, "s", "infantil", None),
    (6, 5, "n", "bosque", None),
    (13, 3, "n", "bosque", None),
    (18, 1, "n", "flores", None),
    (2, 1, "s", "bosque", None),
    (8, 4, "s", "feira", None),
]


def altura_morro(x, z):
    h = 0.0
    for mx, mz, rx, alt, rz in MORROS:
        q = ((x - mx) / rx) ** 2 + ((z - mz) / rz) ** 2
        if q < 1:
            h = max(h, alt * (1 - q) ** 0.75)
    return h


def densa(P, passo=6.0):
    out = [P[0]]
    for a, b in zip(P, P[1:]):
        n = max(1, int(round(math.dist(a, b) / passo)))
        out += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(1, n + 1)]
    return out


class Enseada(Aurora):
    """Aproveita de Monte Aurora as praças de quadra (`praca`) e a busca de terrenos junto à calçada (`terreno`)."""

    def __init__(self):
        Cidade.__init__(self, "enseada_do_sol", "Enseada do Sol", 2026)
        self.floresta = {"inner": MEIA, "outer": MEIA, "limit": 1300}      # (só para o desenho de conferência: aqui não há mata em anel)
        self.meia = MEIA
        self.rurais = (0, 0, 0)
        self.gerador = "gerar_praia.py"
        self.urbano_fn = lambda x, z: z > Z_NORTE - 4
        self.zona_fn = self.zona
        self._celulas, self._celulas_de = {}, -1
        self.sites, self.ocupados = {}, []
        self.quadras = {}
        self.perto = None                                  # (x, z, raio) enquanto procura o terreno de um serviço

    def livre(self, x, z):
        self.raio_livre = 1e9
        if self.perto and math.dist((x, z), self.perto[:2]) > self.perto[2]:
            return False
        return -1206 < x < 1206 and Z_NORTE - 42 < z < avenida(x) - 2 and altura_morro(x, z) < 0.5 and super().livre(x, z)

    # ------------------------------------------------------------ zonas
    @staticmethod
    def zona(x, z, c):
        if z > avenida(x) - 14:
            return "orla"
        if abs(x) < 12:
            return "centro" if z > -120 else "avenida"
        if z < -170 and (x < -590 or 220 < x < 700):
            return "galpoes"
        if abs(x) < 300 and z > 40:
            return "centro"
        if c <= 1:
            return "avenida"
        return "pousadas" if z > 230 else "bairro"

    # ------------------------------------------------------------ malha
    def grade(self):
        """Eixos das ruas (cada item: código, nome, pontos), ainda sem as travessas; as vias são partidas nas esquinas."""
        ruas = []
        xs = sorted(set([x for x in range(-1230, 1231, 30)] + XS))
        trecho = []
        for x in xs:
            trecho.append((x, avenida(x)))
            if x in XS and len(trecho) > 1:
                ruas.append((1, "Avenida Beira-Mar", trecho))
                trecho = [(x, avenida(x))]
        if len(trecho) > 1:
            ruas.append((1, "Avenida Beira-Mar", trecho))
        for i, x in enumerate(XS):
            pts = [(x, avenida(x))] + [(x, z) for z in ZS]
            ruas += [(1 if x == 0 else 3, NOMES_NS[i], [a, b]) for a, b in zip(pts, pts[1:])]
        for j, z in enumerate(ZS):
            cod = 1 if NOMES_LO[j].startswith("Avenida") else 3
            ruas += [(cod, NOMES_LO[j], [(a, z), (b, z)]) for a, b in zip(XS, XS[1:])]
        ruas.append((2, "Estrada da Serra", SERRA + [TUNEL_FIM]))
        return ruas

    def por(self, ruas):
        self.vias = [(c, self.nome_idx(n), P) for c, n, P in ruas]

    def travessas(self, ruas):
        """Uma travessa por quadra (norte-sul ou leste-oeste), onde ela não encosta em nenhum terreno reservado."""
        rnd = random.Random(77)
        pracas = {(k, j): m for k, j, m, _t, _n in PRACAS}
        cortes, novas, nomes = {}, [], [t + s for s in SUFIXO for t in TRAVESSAS]

        def livre_corredor(a, b, formas):
            for q in range(41) if formas else ():
                x, z = a[0] + (b[0] - a[0]) * q / 40, a[1] + (b[1] - a[1]) * q / 40
                for w in (-6.5, 0, 6.5):
                    dx, dz = (w, 0) if a[0] == b[0] else (0, w)
                    if any(f.dentro(x + dx, z + dz) for f in formas):
                        return False
            return True

        for j in range(-1, len(ZS) - 1):
            for k in range(len(XS) - 1):
                x0, x1 = XS[k], XS[k + 1]
                m = pracas.get((k, j))
                if j < 0:                                  # quadra da praia: só onde ela é funda (pontas da enseada)
                    z0, z1 = 400.0, None
                    meio = min(avenida(x0), avenida(x1)) - 400
                    if meio < 95:
                        continue
                    zt = 400 + round(meio / 2)
                    opcoes = [((x0, zt), (x1, zt))]
                else:
                    z1, z0 = ZS[j], ZS[j + 1]              # z1 ao sul
                    zt, xt = (z0 + z1) / 2, (x0 + x1) / 2
                    lo, ns = ((x0, zt), (x1, zt)), ((xt, z0), (xt, z1))
                    opcoes = [lo] if m in ("s", "n") else [ns] if m else [lo, ns] if (k + j) % 2 else [ns, lo]
                    if not m and rnd.random() < 0.12:       # algumas quadras inteiras, com quintais no miolo
                        continue
                for a, b in opcoes:
                    if not livre_corredor(a, b, self.fixos if m else self.formas):
                        continue
                    nome = "Travessa do " + nomes[len(novas)] if nomes[len(novas)].split()[0] not in FEMININOS else "Travessa da " + nomes[len(novas)]
                    curva = 0 if (k, j) in pracas or j < 0 else rnd.choice((0, 0, 5.0, -5.0))
                    n = 10
                    dx, dz = b[0] - a[0], b[1] - a[1]
                    L = hypot(dx, dz)
                    P = [(a[0] + dx * t / n - dz / L * curva * math.sin(pi * t / n) ** 2, a[1] + dz * t / n + dx / L * curva * math.sin(pi * t / n) ** 2)
                         for t in range(n + 1)] if curva else [a, b]
                    novas.append((4 if rnd.random() < 0.45 else 5, nome, P))
                    for p in (a, b):
                        cortes.setdefault(p, True)
                    self.quadras[(k, j)] = "lo" if a[1] == b[1] else "ns"
                    break
        # as ruas que recebem uma travessa são partidas ali
        saida = []
        for c, n, P in ruas:
            if len(P) != 2:
                saida.append((c, n, P))
                continue
            a, b = P
            L = math.dist(a, b)
            no_meio = []
            for p in cortes:
                if abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / L < 0.01:
                    t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (L * L)
                    if 0.01 < t < 0.99:
                        no_meio.append((t, p))
            pts = [a] + [p for _t, p in sorted(no_meio)] + [b]
            saida += [(c, n, [p, q]) for p, q in zip(pts, pts[1:])]
        return saida + novas

    # ------------------------------------------------------------ praças
    def quadra(self, k, j, metade, _):
        """Centro, rumo e meias medidas da meia quadra, até o fim das calçadas (o referencial de Aurora.praca)."""
        x0, x1 = XS[k] + LOCAL, XS[k + 1] - LOCAL
        z0, z1 = ZS[j + 1] + LOCAL, ZS[j] - LOCAL
        if ZS[j] == 170:
            z1 = ZS[j] - FIM_CALCADA
        if ZS[j + 1] == 170:
            z0 = ZS[j + 1] + FIM_CALCADA
        if XS[k] == 0:
            x0 = FIM_CALCADA
        if XS[k + 1] == 0:
            x1 = -FIM_CALCADA
        t = max(U.LARGURAS[c] + U.CALCADAS[c] for c in (4, 5))
        if metade == "s":
            z0 = (ZS[j] + ZS[j + 1]) / 2 + t
        elif metade == "n":
            z1 = (ZS[j] + ZS[j + 1]) / 2 - t
        return (x0 + x1) / 2, (z0 + z1) / 2, 0.0, (x1 - x0) / 2, (z1 - z0) / 2

    def pracas_da_cidade(self):
        for k, j, metade, tipo, nome in PRACAS:
            n = len(self.arvores)
            cx, cz, _a, hu, hv = self.quadra(k, j, metade, 0)
            if any(f.dentro(cx + hu * u / 8, cz + hv * v / 8) for f in self.fixos for u in range(-8, 9) for v in range(-8, 9)):
                raise ValueError(f"a praça {tipo} em {(k, j)} cai num terreno de serviço")
            if tipo == "bosque":
                self.bosque(*self.quadra(k, j, metade, 0))
                continue
            self._praca(k, j, metade, tipo, nome)
            # as árvores da borda, à moda da praia: metade coqueiros
            for q in range(n, len(self.arvores)):
                if q % 2:
                    x, z, s, _e = self.arvores[q]
                    self.arvores[q] = (x, z, s, COQUEIRO)

    def _praca(self, k, j, metade, tipo, nome):
        """Aurora.praca usa (ri + k) só para variar as espécies: passa números no lugar da metade da quadra."""
        original = self.quadra
        medidas = original(k, j, metade, 0)
        self.quadra = lambda *_a: medidas
        try:
            Aurora.praca(self, k, j, 0, 0, tipo, nome)
        finally:
            del self.quadra

    def bosque(self, cx, cz, _a, hu, hv):
        """Praça arborizada: gramado, dois caminhos, parquinho num canto, coreto no meio, coqueiros e bancos."""
        rnd = self.rnd
        self.reservar(Forma(cx, cz, hu + 2.5, hv + 2.5))
        self.gramado_rect(cx, cz, hu, hv)
        self.piso_rect(cx, cz, hu, 1.6)
        for q in (-1, 1):
            self.piso_rect(cx + q * hu * 0.45, cz, 1.4, hv)
        self.piso_circ(cx, cz, 7.5)
        self.marco("coreto", cx, cz, 0, r=4.6, reservar=(6.5,), solido=True)
        x, z = cx + hu * 0.74, cz + hv * 0.52
        self.marco("playground", x, z, 0, reservar=(8.5, 7), solido=True)
        self.anel_bancos_postes(cx, cz, 9.5, n_bancos=6, n_postes=4, fase=0.5)
        for q in (-0.75, -0.22, 0.22, 0.75):
            self.banco_para(cx + hu * q, cz - 2.6, cx + hu * q, cz)
        x = cx - hu + 4
        while x < cx + hu - 3:
            z = cz - hv + 4
            while z < cz + hv - 3:
                px, pz = x + rnd.uniform(-2, 2), z + rnd.uniform(-1.5, 1.5)
                no_caminho = abs(pz - cz) < 3.6 or any(abs(px - cx - q * hu * 0.45) < 3.2 for q in (-1, 1)) or hypot(px - cx, pz - cz) < 12
                if not no_caminho and not self.eh_solido(px, pz) and rnd.random() < 0.72:
                    self.arvore(px, pz, rnd.choice((COQUEIRO, COQUEIRO, SIBIPIRUNA, REDONDA, IPE_AMARELO, IPE_ROSA, ARBUSTO, PALMEIRA)), rnd.uniform(0.85, 1.25))
                z += 7.5
            x += 7.5

    def praca_do_pier(self):
        """Feirinha de artesanato em frente ao pier: a quadra entre a Rua das Velas e a Rua do Sol Nascente, até a avenida."""
        x0, x1, z0 = 115 + LOCAL, 230 - LOCAL, 400 + LOCAL
        topo = [(x0 + (x1 - x0) * q / 6, avenida(x0 + (x1 - x0) * q / 6) - FIM_CALCADA) for q in range(7)]
        self.pisos.append([(x0, z0), (x1, z0)] + topo[::-1])
        cx, cz = (x0 + x1) / 2, (z0 + min(z for _x, z in topo)) / 2
        self.reservar(Forma(cx, cz, (x1 - x0) / 2 + 2.5, 20))
        self.marco("feira", cx - 16, cz, 0, w=48, d=22, reservar=(26, 12), solido=True)
        self.marco("relogio", cx + 22, cz, 0, h=22, reservar=(4,), solido=True)
        self.anel_bancos_postes(cx + 22, cz, 8.5, n_bancos=6, n_postes=4)
        self.marco("chafariz", cx + 40, cz, 0, r=4, estilo="jatos", n=9)
        for q in range(8):
            x = x0 + 3 + (x1 - x0 - 6) * q / 7
            self.arvore(x, z0 + 2.2, COQUEIRO, self.rnd.uniform(0.9, 1.15))

    # ------------------------------------------------------------ serviços
    def servicos(self, ruas):
        """Os mesmos lugares de sempre (rua e altura da rua), encostados no fim da calçada."""
        S = self.sites
        self.vias = [(c, self.nome_idx(n), densa(P)) for c, n, P in ruas]
        self.indice()

        def lote(id, alvo, u0, u1, fundo, classes, folga=0.05):
            self.perto = (*alvo, hypot(u1 + 7, fundo + 3.5))       # do mesmo lado da rua de sempre (ver livre)
            return self.terreno(id, alvo, u0, u1, fundo, classes, folga, raio=60, usar_longe=False)

        def garagem(n, alvo, classes):
            t = lote(f"garagem {n}", alvo, -8.6, 8.6, 21, classes)
            a = t.pop("a")                                 # referencial da garagem: v para a rua (ver GarageLayout.js)
            return {"id": f"praia-{n}", "number": n, **t, "rotation": round(math.atan2(math.sin(a), -math.cos(a)), 5)}

        S["garages"] = [garagem(1, (407.4, 453.5), (1,)), garagem(2, (-465.6, 123), (3,)), garagem(3, (810.6, 14), (3,))]
        S["freight"] = {"carga": lote("centro de carga", (-6.2, -232.5), -28, 28, 37, (1,), 0.0),
                        "descarga": lote("centro de descarga", (339.5, -347.5), -28, 28, 37, (3,), 0.0)}
        S["restaurants"] = {}
        for id, alvo, classes in (("moqueca-enseada", (45, 439), (1,)), ("sol-burger", (-435.5, 455.7), (1,)), ("temakeria-onda", (735.8, 486.8), (1,)),
                                  ("brisa-do-mar", (172.5, 163.8), (1,)), ("coqueiral", (-6.2, -2.5), (1,)), ("taco-surf", (-339.5, -2.5), (3,))):
            t = lote("restaurante " + id, alvo, -15, 15, 24, classes)
            S["restaurants"][id] = {"x": t["x"], "z": t["z"], "a": t["a"], "w": 30, "d": 24, "walk": t["sidewalk"], "street": t["street"]}
        t = lote("posto", (6.2, -347.5), -15, 15, 24, (1,), 0.15)
        self.postos.append({"id": "enseada", "rua": t["street"], "x": round(t["x"], 2), "z": round(t["z"], 2), "a": round(t["a"], 4)})
        t = lote("peixaria", (-632.5, -54.5), -9.5, 9.5, 16, (3,), 0.0)
        self.peixaria = {"x": t["x"], "z": t["z"], "a": t["a"], "rua": self.nome_idx(t["street"])}
        self.fixos, self.perto = list(self.formas), None

    # ------------------------------------------------------------ calçadão, areia e morros
    def litoral(self):
        rnd = random.Random(4041)
        longe_do_pier = lambda x, m=12: abs(x - PIER_X) > m  # noqa: E731
        orla = [(x, round(avenida(x) + BORDA_ORLA, 2)) for x in range(-1500, 1501, 30)]
        # calçadão de pedra portuguesa entre a calçada da avenida e a areia
        xs = list(range(-1230, 1231, 30))
        self.calcadao = []
        for a, b in zip(xs, xs[1:]):
            p0, p1 = (a, avenida(a) + FIM_CALCADA - 0.15), (b, avenida(b) + FIM_CALCADA - 0.15)
            q0, q1 = (a, avenida(a) + BORDA_ORLA), (b, avenida(b) + BORDA_ORLA)
            self.calcadao += [(p0, p1, q1), (p0, q1, q0)]
        # pérgolas, monumento e bandeiras no calçadão
        ocupado = [(PIER_X, 9)]
        rumo = lambda x: -math.atan(300 * x / 1300 ** 2)  # noqa: E731  (tangente da avenida)
        for x in (-1040, -760, -290, 300, 690, 1010):
            self.marco("pergolado", x, avenida(x) + 13.8, rumo(x), w=18, d=4.4)
            for q in (-5, 0, 5):
                self.mob(BANCO, x + q, avenida(x + q) + 14.6, rumo(x) + 0.0, 0)
            ocupado.append((x, 13))
        self.marco("monumento", 0, avenida(0) + 13.6, 0, estilo="estatua")
        self.marco("bandeiras", PIER_X - 24, avenida(PIER_X - 24) + 14.5, rumo(PIER_X), n=5)
        ocupado += [(0, 8), (PIER_X - 24, 14)]
        livre = lambda x, m=0: all(abs(x - c) > r + m for c, r in ocupado)  # noqa: E731
        coqueiros = []
        for x in range(-1215, 1216, 16):                     # fileira junto à areia (a da calçada vem do planejamento urbano)
            if livre(x, 1) and rnd.random() < 0.85:
                px = x + rnd.uniform(-2.5, 2.5)
                coqueiros.append((round(px, 1), round(avenida(px) + BORDA_ORLA - 1.7 + rnd.uniform(-0.3, 0.3), 1), round(rnd.uniform(0.85, 1.2), 2)))
        for _ in range(90):                                  # alguns na areia, em grupos soltos
            x = rnd.uniform(-1250, 1250)
            if longe_do_pier(x, 15):
                coqueiros.append((round(x, 1), round(avenida(x) + rnd.uniform(24, 42), 1), round(rnd.uniform(0.9, 1.3), 2)))
        for k, x in enumerate(range(-1200, 1201, 30)):        # bancos de frente para o mar, lixeiras e bancas de jornal
            if not livre(x, 2):
                continue
            self.mob(BANCO, x + 4, avenida(x + 4) + 14.2, rumo(x), 0)
            if k % 3 == 0:
                self.mob(LIXEIRA, x + 6.5, avenida(x + 6.5) + 14.2, 0.0, 0)
            if k % 13 == 6:
                self.mob(BANCA, x - 5, avenida(x - 5) + 12.6, rumo(x), 0)
        quiosques = [(x, round(avenida(x) + 23.5, 1)) for x in (-1100, -950, -700, -520, -230, 60, 420, 560, 780, 930, 1120)]
        guardasois = []
        for _ in range(44):
            gx = rnd.uniform(-1150, 1150)
            if not longe_do_pier(gx, 25):
                continue
            for _q in range(rnd.randint(2, 6)):
                x = gx + rnd.uniform(-14, 14)
                z = rnd.uniform(avenida(x) + 34, costa(x) - 9)
                if all(hypot(x - a, z - b) > 3.2 for a, b, _c in guardasois):
                    guardasois.append((round(x, 1), round(z, 1), rnd.randrange(6)))
        self.extras["litoral"] = {
            "costa": [(x, round(costa(x), 2)) for x in range(-1800, 1801, 25)],
            "orla": orla,
            "calcadao": [-1230, 1230],
            "pier": {"x": PIER_X, "z": round(costa(PIER_X) - 22, 2), "comprimento": PIER_COMP, "largura": PIER_LARG},
            "coqueiros": coqueiros,
            "guardasois": guardasois,
            "quiosques": quiosques,
            "morros": MORROS,
            "farol": FAROL,
            "peixaria": self.peixaria,
            "limites": {"x": 1215, "zNorte": Z_NORTE - 28, "serra": SERRA + [TUNEL_FIM], "serraMeia": 22},
        }

    def quintais(self):
        """Árvores no miolo vazio das quadras (fundos dos lotes), longe das ruas e das construções."""
        rnd, (g, F, ocup, _asf), out = random.Random(909), self.grade_px, []
        for i in range(12, g.H - 12, 13):
            for j in range(12, g.W - 12, 13):
                a, b = i + rnd.randrange(-4, 5), j + rnd.randrange(-4, 5)
                x, z = g.x0 + (b + 0.5) * U.RES, g.z0 + (a + 0.5) * U.RES
                if not (9 < F[a, b] < 60) or ocup[max(0, a - 5):a + 6, max(0, b - 5):b + 6].any() or rnd.random() > 0.6:
                    continue
                if -1206 < x < 1206 and Z_NORTE < z < avenida(x) - 14 and self.livre(x, z):
                    out.append((x, z, rnd.uniform(0.8, 1.25), rnd.choice((REDONDA, REDONDA, SIBIPIRUNA, COQUEIRO, ARBUSTO, IPE_AMARELO, PALMEIRA))))
        return out

    def mata_da_serra(self):
        """Árvores soltas ao longo da Estrada da Serra e no pé dos morros (fora dos lotes)."""
        rnd = random.Random(515)

        def dist(x, z, P):
            best = 1e9
            for (ax, az), (bx, bz) in zip(P, P[1:]):
                dx, dz = bx - ax, bz - az
                t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
                best = min(best, hypot(x - ax - t * dx, z - az - t * dz))
            return best
        out = []
        while len(out) < 330:
            k = rnd.randrange(len(SERRA) - 1)
            (ax, az), (bx, bz) = SERRA[k], SERRA[k + 1]
            t = rnd.random()
            x, z = ax + (bx - ax) * t + rnd.uniform(-34, 34), az + (bz - az) * t
            if z < -462 and dist(x, z, SERRA) > 9.5 and hypot(x - TUNEL[0], z - TUNEL[1]) > 26:
                out.append((x, z, rnd.uniform(0.8, 1.35)))
        while len(out) < 620:                                # o gramado entre as últimas casas e os morros
            x, z = rnd.uniform(-1190, 1190), rnd.uniform(Z_NORTE - 110, Z_NORTE - 46)
            if abs(x) > 30 and altura_morro(x, z) < 6:
                out.append((x, z, rnd.uniform(0.75, 1.3)))
        return out


FEMININOS = {"Tainha", "Garoupa", "Arraia", "Sardinha", "Pescada", "Estrela-do-Mar", "Lagosta", "Água-Viva", "Manjuba"}


def planejamento(T):
    """Zonas, medidas dos lotes e praças só desta cidade (as outras não rodam neste processo)."""
    U.ZONAS.update({
        "orla": {U.TORRE: 46, U.PREDIO: 18, U.COMERCIAL: 9, U.MISTO: 13, U.COMERCIO: 12, U.ESTACIONAMENTO: 4, U.SOBRADO: 4},
        "pousadas": {U.SOBRADO: 32, U.CASA: 22, U.MISTO: 11, U.COMERCIO: 11, U.PREDIO: 13, U.TORRE: 3, U.ESTACIONAMENTO: 3, U.CASA_SIMPLES: 3},
        "galpoes": {U.GALPAO: 40, U.COMERCIO: 13, U.CASA: 14, U.CASA_SIMPLES: 10, U.MERCADO: 4, U.ESTACIONAMENTO: 5, U.VAGO: 6, U.MISTO: 5, U.COMERCIAL: 3},
        "bairro": {U.CASA: 45, U.SOBRADO: 23, U.CASA_SIMPLES: 9, U.PREDIO: 5, U.TORRE: 0.6, U.COMERCIO: 7, U.MISTO: 5, U.VAGO: 3, U.GALPAO: 1},
        "avenida": {U.COMERCIO: 27, U.MISTO: 21, U.GALPAO: 5, U.MERCADO: 4, U.PREDIO: 13, U.COMERCIAL: 7, U.TORRE: 4, U.CASA: 6, U.SOBRADO: 8, U.VAGO: 1.5,
                    U.ESTACIONAMENTO: 3},
    })
    D = U.DIM
    U.DIM = {t: ((w[0] * 1.08, w[1] * 1.12), d, r, h) if t not in (U.MERCADO, U.TORRE) else (w, d, r, h) for t, (w, d, r, h) in D.items()}
    U.DIM[U.TORRE] = ((20, 28), (26, 32), (4, 7), (8, 14))
    # as praças são as de PRACAS: o sorteio automático (uma quadra a cada 430 m) fica só com os canteiros
    original = U.pracas_e_canteiros
    U.pracas_e_canteiros = lambda *a, **k: original(*a, **{**k, "max_raio": 0})
    # a orla e as avenidas escolhem os lotes antes das ruas laterais, e a cidade guarda a grade para plantar os quintais
    gerar = U.gerar

    def com_orla(*a, **k):
        plano = gerar(*a, **k, litoral=True, primeiro=lambda x, z, c: c <= 1)
        T.grade_px = plano["_grade"]
        return plano
    U.gerar = com_orla


def enseada():
    T = Enseada()
    planejamento(T)
    ruas = T.grade()
    T.servicos(ruas)                                         # primeiro os terrenos fixos; as travessas e as praças desviam deles
    T.pracas_da_cidade()
    T.praca_do_pier()
    T.por(T.travessas(ruas))
    T.litoral()
    T.inicio = [140.0, round(avenida(140), 2), round(pi / 2, 4)]              # na orla, perto do pier, para o leste
    T.tunel = {"x": TUNEL[0], "z": TUNEL[1], "h": round(pi, 4), "para": "salto", "nome": "Túnel da Serra", "destino": "Salto de Pirapora"}
    T.paleta = {
        "casa": ["#fbf4e4", "#f2cf9a", "#8fcfcb", "#f0a884", "#f8dd7c", "#a5cfe8", "#e98b74", "#bfe0b4", "#ffffff", "#5fb0bb", "#f6c667", "#f3b6b8"],
        "loja": ["#0a9396", "#ee6c4d", "#ffb703", "#3d5a80", "#e63946", "#94d2bd", "#f4a261", "#2a6f97", "#f7ede2"],
        "predio": ["#fbfaf6", "#d2e6ec", "#f1dcb8", "#a9d0dc", "#f3c3a4", "#ffffff", "#b5d9d2", "#f4e3a1"],
        "telha": ["#b4512e", "#9c3f26", "#c26a41", "#83412d", "#c97c50", "#737d83"],
        "vidro": ["#5fa3b5", "#3f7f97", "#7fb8bd", "#4d6f86"],
        "toldo": ["#0a9396", "#ee6c4d", "#ffb703", "#2a7fb8", "#d1495b"],
    }
    return T


if __name__ == "__main__":
    T = enseada()
    comp = sum(math.dist(a, b) for _c, _n, P in T.vias for a, b in zip(P, P[1:]))
    print(f"  {len(T.vias)} trechos, {comp / 1000:.1f} km de ruas, {len(T.quadras)} travessas")
    saida = T.gerar()
    T2 = T.calcadao                                          # um registro por trecho de 30 m: cada um vai para a malha da sua região
    saida["pracas"] += [[U.dm(v) for tri in T2[q:q + 2] for p in tri for v in p] for q in range(0, len(T2), 2)]
    saida["arvores"] = [v for x, z, s in T.mata_da_serra() for v in (U.dm(x), U.dm(z), int(s * 100))]
    quintais = T.quintais()
    print(f"  árvores dos quintais: {len(quintais)}")
    saida["arvores_urbanas"] += [v for x, z, s, e in quintais for v in (U.dm(x), U.dm(z), int(s * 100), e)]
    saida["reservados"] = True                               # os terrenos dos serviços já estão fora dos lotes (CityMap#buildLots)
    del saida["floresta"]
    # calçada portuguesa em toda a orla (o planejamento só a põe no centro)
    for rec in saida["meiosfios"]:
        n = rec[1]
        x, z = rec[2 + n * 3] / 100, rec[3 + n * 3] / 100
        pts, q = [(x, z)], 4 + n * 3
        while q < len(rec):
            x, z = x + rec[q] / 100, z + rec[q + 1] / 100
            pts.append((x, z))
            q += 2
        for i in range(n):
            px, pz = pts[rec[2 + i * 3]]
            if rec[3 + i * 3] == 1 and pz > avenida(px) - 9:
                rec[4 + i * 3] = U.PISO_PORTUGUES
    T.salvar(saida)
    T.desenho(saida, str(Path(__file__).resolve().parent / "_mapa_enseada.png"))
    f = RAIZ / "src" / "environment" / "maps" / "praia.sites.json"
    f.write_text(json.dumps(T.sites, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("terrenos:", f.relative_to(RAIZ).as_posix())
