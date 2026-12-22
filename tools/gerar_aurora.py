"""Gera Monte Aurora, a cidade no fim da Rodovia do Mar (assets/maps/aurora/aurora.json) e os terrenos dos serviços dela
(src/environment/maps/aurora.sites.json).

É a maior cidade do jogo: plana (sem relevo), com 3,6 km de raio jogável (Salto de Pirapora tem 3,2). A malha é de anéis
e avenidas em volta de um grande parque com um lago no centro, deformada para não parecer desenhada a compasso. Entre os
anéis, cada bairro tem a sua própria grade de ruas. A sudeste fica o autódromo (via de classe 8: ver urbanismo.py e
src/environment/maps/city/Autodrome.js); em volta de tudo, o anel rodoviário, estradas de terra e a mata.

Os serviços (oficina, concessionária, boate, casa, garagens, edifício-garagem, centros de carga e descarga, postos e
restaurantes) ficam espalhados: cada um tem um lugar desejado, longe dos outros, e `Aurora.terreno` acha ali a frente de
rua onde ele cabe. O lugar achado vai para o JSON dos terrenos, que o jogo lê (src/environment/maps/citySites.js).

Uso:  python tools/gerar_aurora.py [--so-malha]    (depois: node tools/gerar_entregas.mjs, gerar_fretes.mjs,
      gerar_pontos_taxi.mjs, gerar_corridas.mjs e python tools/embed_assets.py)
"""
import json
import math
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import urbanismo as U  # noqa: E402
from cidades_mar import (  # noqa: E402
    Cidade, Forma, smooth, RAIZ, REDONDA, IPE_AMARELO, IPE_ROSA, PALMEIRA, PINHEIRO, COQUEIRO, SIBIPIRUNA, IPE_ROXO,
    POSTE, BANCO, LIXEIRA, BANCA,
)

sin, cos, pi, hypot = math.sin, math.cos, math.pi, math.hypot
DEG = pi / 180

LIMITE = 3600                                             # raio jogável (m)
FLORESTA = {"inner": 3480, "outer": 3730, "limit": LIMITE}
PORTAL_R = 3508                                           # boca do túnel

ANEIS = [560, 800, 1080, 1400, 1760, 2140, 2600]          # raios dos anéis (m)
CLASSE_ANEL = [1, 2, 1, 2, 1, 2, 0]
NOME_ANEL = ["Avenida do Lago", "Rua das Palmeiras", "Avenida Aurora", "Avenida dos Ipês", "Avenida Perimetral",
             "Rua do Contorno", "Anel Rodoviário"]
N = 16                                                    # avenidas radiais
NOME_RAIO = ["Avenida Leste", "Rua Dom Bosco", "Avenida do Autódromo", "Rua da Bandeirada", "Avenida Sul", "Rua das Acácias",
             "Avenida das Indústrias", "Rua Santa Clara", "Avenida Oeste", "Rua São Miguel", "Avenida da Universidade",
             "Rua dos Girassóis", "Avenida Norte", "Rua Santo Expedito", "Avenida das Nações", "Rua do Mirante"]
GIRO = [0, 2, -3, 3, 0, -3, 2, 3, 0, -2, 3, -3, 0, 3, -2, 2]                  # desvio de cada avenida (graus)
ANG = [22.5 * k + GIRO[k] for k in range(N)]
PRINCIPAIS = (0, 4, 8, 12)

AUTODROMO = (2, 3)                                        # setores (entre as avenidas 2 e 4) dos anéis 4 e 5
SATELITES = {0, 5, 6, 9, 14}                      # setores com bairro no último anel (os outros são campo)
INDUSTRIAL = {(4, 6), (5, 6), (3, 6)}                     # quadras grandes


def polar(r, graus):
    return r * cos(graus * DEG), r * sin(graus * DEG)


def deforma(x, z):
    """Deformação suave: nada no parque e no portal; até ~90 m nos bairros."""
    r = hypot(x, z)
    w = smooth((r - 570) / 700) * (1 - smooth((r - 2650) / 500))
    if w <= 0:
        return x, z
    return (x + w * (62 * sin(z / 430 + 1.1) + 26 * sin(z / 205 + x / 900)),
            z + w * (58 * sin(x / 460 + 0.4) + 24 * sin(x / 190 - z / 800 + 2)))


# ---------------------------------------------------------------------------------------------- nomes das ruas
FLORES = """Violetas Margaridas Orquídeas Azaleias Hortênsias Camélias Begônias Magnólias Tulipas Gardênias Dálias Petúnias
Bromélias Jasmins Lírios Cravos Rosas Papoulas Verbenas Prímulas""".split()
ARVORES = """Jacarandás Paineiras Cedros Aroeiras Jequitibás Figueiras Manacás Embaúbas Araucárias Pitangueiras Jabuticabeiras
Mangueiras Quaresmeiras Perobas Angicos Imbuias Sapucaias Cerejeiras Oliveiras Carvalhos""".split()
AVES = """Sabiás Canários Tucanos Garças Andorinhas Gaivotas Araras Curiós Tangarás Pardais Colibris Seriemas Juritis Jandaias
Periquitos Quero-Queros""".split()
PRENOMES = """Antônio Benedito Carlos Joaquim Amélia Helena Francisco Sebastião Rosa Tereza Vicente Laura Otávio Cecília Augusto
Honório Matilde Olavo Regina Tomás Eduardo Inácio Lúcia Raul Sílvia""".split()
SOBRENOMES = """Almeida Barreto Camargo Duarte Esteves Ferraz Guimarães Junqueira Leme Macedo Nogueira Oliveira Pacheco Queiroz
Ribeiro Sampaio Teixeira Vasconcelos Xavier Moraes Prado Cardoso Toledo Arruda""".split()


def lista_nomes(rnd):
    a = [f"Rua das {f}" if f[-2:] in ("as",) else f"Rua dos {f}" for f in FLORES] + [
        f"Rua d{'as' if f.endswith('as') else 'os'} {f}" for f in ARVORES] + [
        f"Rua d{'as' if f.endswith('as') and f != 'Curiós' else 'os'} {f}" for f in AVES]
    a = [n.replace("Rua dos Azaleias", "Rua das Azaleias") for n in a]
    b = [f"Rua {p} {s}" for p in PRENOMES for s in SOBRENOMES]
    c = [f"Travessa {p} {s}" for p in PRENOMES[:12] for s in SOBRENOMES[:12]]
    rnd.shuffle(a), rnd.shuffle(b), rnd.shuffle(c)
    return a + b, c


# ---------------------------------------------------------------------------------------------- a cidade
class Aurora(Cidade):
    def __init__(self):
        super().__init__("aurora", "Monte Aurora", 7707, deforma)
        self.floresta = FLORESTA
        self.meia = 3700.0
        self.raio_livre = 2560
        self.rurais = (4200, 620, 2840)
        self.gerador = "gerar_aurora.py"
        self.urbano_fn = self.urbano
        self._celulas, self._celulas_de = {}, -1
        self.arcos, self.raios = {}, {}                   # pontos (0..1) onde outras ruas encostam em cada trecho
        self.sites = {}
        self.ruas_n, self.trav_n = lista_nomes(self.rnd)
        self.trechos_arco, self.trechos_raio = {}, {}

    @staticmethod
    def setor(x, z):
        """Setor (índice da avenida anterior) de um ponto."""
        g = math.degrees(math.atan2(z, x)) % 360
        for k in range(N):
            a, b = ANG[k], ANG[(k + 1) % N] + (360 if k == N - 1 else 0)
            if a <= g < b or a <= g + 360 < b:
                return k
        return 0

    @staticmethod
    def urbano(x, z):
        r = hypot(x, z)
        return r < 2230 or (r < 2585 and Aurora.setor(x, z) in SATELITES)

    def livre(self, x, z):
        """O mesmo teste da classe Cidade, com as formas separadas por célula (aqui são dezenas de áreas e 1,7 milhão de testes)."""
        if hypot(x, z) > self.raio_livre:
            return False
        if self._celulas_de != len(self.formas):
            self._celulas, self._celulas_de = {}, len(self.formas)
            for f in self.formas:
                for i in range(int((f.cx - f.R) // 100), int((f.cx + f.R) // 100) + 1):
                    for j in range(int((f.cz - f.R) // 100), int((f.cz + f.R) // 100) + 1):
                        self._celulas.setdefault((i, j), []).append(f)
        return not any(f.dentro(x, z) for f in self._celulas.get((int(x // 100), int(z // 100)), ()))   # (o lago está dentro do parque)

    # ------------------------------------------------------------ malha
    def ang(self, k, t=0.0):
        a, b = ANG[k % N], ANG[(k + 1) % N]
        if b < a:
            b += 360
        return a + (b - a) * t

    def encaixe(self, d, chave, t, L):
        """Ponto t de um trecho para uma rua que encosta nele: aproveita um que já exista a menos de 34 m."""
        S = d.setdefault(chave, [0.0, 1.0])
        q = min(S, key=lambda v: abs(v - t))
        if abs(q - t) * L < 34:
            return q
        S.append(t)
        return t

    def bairro(self, ri, k, n, m, cod=3, falhas=0.1):
        """Grade de ruas do bairro entre os anéis ri e ri+1 e as avenidas k e k+1: n faixas por m colunas."""
        r0, r1 = ANEIS[ri], ANEIS[ri + 1]
        da = (self.ang(k, 1) - self.ang(k, 0)) * DEG
        dentro = [self.encaixe(self.arcos, (ri, k), j / m, r0 * da) for j in range(m + 1)]
        fora = [self.encaixe(self.arcos, (ri + 1, k), j / m, r1 * da) for j in range(m + 1)]
        esq = [self.encaixe(self.raios, (ri, k), i / n, r1 - r0) for i in range(n + 1)]
        dire = [self.encaixe(self.raios, (ri, (k + 1) % N), i / n, r1 - r0) for i in range(n + 1)]

        def no(i, j):
            t = dentro[j] + (fora[j] - dentro[j]) * i / n
            f = esq[i] + (dire[i] - esq[i]) * j / m
            return r0 + (r1 - r0) * f, self.ang(k, t)

        # trechos que faltam (quadras mais compridas): só no miolo e um por nó, para nenhuma rua ficar sem saída
        usados, faltam = set(), set()
        miolo = [(i, j) for i in range(1, n) for j in range(1, m - 1)]
        self.rnd.shuffle(miolo)
        for i, j in miolo[:int(len(miolo) * falhas * 2)]:
            if j < 1 or (i, j) in usados or (i, j + 1) in usados:
                continue
            usados |= {(i, j), (i, j + 1)}
            faltam.add((i, j))
        for j in range(1, m):                             # ruas que saem do centro
            nome = self.ruas_n.pop() if self.ruas_n else self.trav_n.pop()
            for i in range(n):
                self.via_polar(cod, nome, no(i, j), no(i + 1, j))
        for i in range(1, n):                             # ruas em volta
            nome = self.trav_n.pop() if (n > 3 and i % 3 == 0 and self.trav_n) else self.ruas_n.pop() if self.ruas_n else self.trav_n.pop()
            c = 4 if (n > 3 and i % 3 == 0) else cod
            for j in range(m):
                if (i, j) not in faltam:
                    self.via_polar(c, nome, no(i, j), no(i, j + 1))
        return no

    def via_polar(self, cod, nome, a, b, passo=15.0):
        """Trecho entre dois pontos (raio, graus): reto em coordenadas polares, deformado ponto a ponto."""
        L = hypot(b[0] - a[0], (b[1] - a[1]) * DEG * (a[0] + b[0]) / 2)
        n = max(1, int(round(L / passo)))
        P = [self.W(polar(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)) for i in range(n + 1)]
        P = [(round(x, 1), round(z, 1)) for x, z in P]
        self.vias.append((cod, self.nome_idx(nome), P))
        return len(self.vias) - 1

    def malha(self):
        rnd = self.rnd
        fora = {(ri, k) for ri in (4, 5) for k in AUTODROMO}
        self.nos_bairro = {}
        for ri in range(len(ANEIS) - 1):
            r0, r1 = ANEIS[ri], ANEIS[ri + 1]
            for k in range(N):
                if (ri, k) in fora or (ri == 5 and k not in SATELITES):
                    continue
                arco = (r0 + r1) / 2 * (self.ang(k, 1) - self.ang(k, 0)) * DEG
                if (ri, k) in INDUSTRIAL:
                    n, m, cod, f = max(2, round((r1 - r0) / 170)), max(2, round(arco / 210)), 3, 0
                else:
                    larg = rnd.choice([112, 124, 138, 150])
                    n, m = max(2, round((r1 - r0) / rnd.choice([76, 82, 90]))), max(2, round(arco / larg))
                    cod, f = 3, 0.12
                self.nos_bairro[(ri, k)] = (self.bairro(ri, k, n, m, cod, f), n, m)
        # anéis e avenidas, partidos onde as ruas encostam
        for ri, r in enumerate(ANEIS):
            for k in range(N):
                if ri == 5 and k in AUTODROMO:
                    continue
                S = sorted(set(self.arcos.get((ri, k), [0.0, 1.0])))
                for a, b in zip(S, S[1:]):
                    v = self.via_polar(CLASSE_ANEL[ri], NOME_ANEL[ri], (r, self.ang(k, a)), (r, self.ang(k, b)))
                    self.trechos_arco.setdefault((ri, k), []).append(v)
        for ri in range(len(ANEIS) - 1):
            for k in range(N):
                if ri in (4, 5) and k == AUTODROMO[1]:
                    continue
                cod = 1 if k in PRINCIPAIS else 2
                if ri == 5:
                    cod = 0 if k in PRINCIPAIS else 2
                S = sorted(set(self.raios.get((ri, k), [0.0, 1.0])))
                r0, d = ANEIS[ri], ANEIS[ri + 1] - ANEIS[ri]
                for a, b in zip(S, S[1:]):
                    v = self.via_polar(cod, NOME_RAIO[k], (r0 + d * a, ANG[k]), (r0 + d * b, ANG[k]))
                    self.trechos_raio.setdefault((ri, k), []).append(v)

    def campo(self):
        """Fora do anel rodoviário: a rodovia do túnel, três estradas que somem na mata e as estradas de terra."""
        R = ANEIS[-1]
        R2 = 3090
        # rodovia do túnel (oeste), reta e larga
        P0, d = self.W(polar(R, ANG[8])), polar(1, ANG[8])
        no2 = polar(R2, ANG[8])
        self.vias.append((0, self.nome_idx("Rodovia do Mar"), self.reta(P0, no2)))
        fim = polar(PORTAL_R + 85, ANG[8])
        self.vias.append((0, self.nome_idx("Rodovia do Mar"), self.reta(no2, polar(PORTAL_R, ANG[8])) + self.reta(polar(PORTAL_R, ANG[8]), fim)[1:]))
        self.portal("Rodovia do Mar", *polar(PORTAL_R, ANG[8]), math.atan2(d[0], d[1]))
        self.tunel["nome"] = "Túnel da Aurora"
        for k, nome in ((0, "Estrada da Serra Alta"), (4, "Estrada do Vale"), (12, "Estrada da Cachoeira")):
            self.vias.append((2, self.nome_idx(nome), self.reta(self.W(polar(R, ANG[k])), self.W(polar(R2, ANG[k])))))
            self.vias.append((2, self.nome_idx(nome), self.reta(self.W(polar(R2, ANG[k])), polar(LIMITE + 60, ANG[k]))))
        # estradas de terra: ligam as estradas pelo campo, com curvas
        nomes = ["Estrada do Sítio Novo", "Estrada da Fazenda Velha", "Estrada do Moinho", "Estrada das Porteiras"]
        for q, (k0, k1) in enumerate(((0, 4), (4, 8), (8, 12), (12, 16))):
            a0, a1 = ANG[k0 % N], ANG[k1 % N] + (360 if k1 == 16 else 0)
            ctrl = [self.W(polar(R2, a0))]
            for i in range(1, 12):
                t = i / 12
                ctrl.append(self.W(polar(R2 + 150 * sin(i * 1.7 + q) * sin(pi * t), a0 + (a1 - a0) * t)))
            ctrl.append(self.W(polar(R2, a1)))
            self.curva(7, nomes[q], ctrl, passo=22, abstrato=False)

    @staticmethod
    def reta(a, b, passo=28.0):
        n = max(1, int(round(math.dist(a, b) / passo)))
        return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]

    # ------------------------------------------------------------ autódromo
    def autodromo(self):
        """Pista de ~3,6 km no miolo dos setores do autódromo, com boxes, paddock, estacionamento e arquibancadas."""
        g = (ANG[2] + self.ang(3, 1)) / 2
        cx, cz = self.W(polar(2168, g))
        # v aponta para fora da cidade; u, para o lado
        v = (cos(g * DEG), sin(g * DEG))
        u = (v[1], -v[0])
        M = lambda a, b: (cx + u[0] * a + v[0] * b, cz + u[1] * a + v[1] * b)  # noqa: E731
        ctrl = [(-450, -170), (-300, -170), (-100, -170), (100, -170), (300, -170), (455, -170), (565, -135), (590, -30), (520, 45),
                (410, 40), (330, -40), (225, -75), (120, -45), (95, 45), (175, 110), (320, 125), (420, 165), (415, 255), (310, 285),
                (120, 285), (-80, 285), (-260, 280), (-350, 225), (-300, 150), (-170, 135), (-95, 75), (-130, -15), (-250, -60),
                (-345, -15), (-390, 75), (-455, 170), (-545, 175), (-590, 85), (-590, -60), (-555, -145)]
        dens = []
        for a, b in zip(ctrl, ctrl[1:] + ctrl[:1]):
            n = max(1, int(math.dist(a, b) / 2))
            dens += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n)]
        import numpy as np
        from scipy.ndimage import gaussian_filter1d
        P = np.array(dens)
        for _ in range(2):                                # reamostra em passo igual e suaviza as quinas
            d = np.hypot(*np.diff(np.vstack([P, P[:1]]), axis=0).T)
            acc = np.concatenate([[0], np.cumsum(d)])
            s = np.arange(0, acc[-1], 2.0)
            Q = np.vstack([P, P[:1]])
            P = np.stack([np.interp(s, acc, Q[:, 0]), np.interp(s, acc, Q[:, 1])], axis=1)
            P = gaussian_filter1d(P, 9.5, axis=0, mode="wrap")
        d = np.hypot(*np.diff(np.vstack([P, P[:1]]), axis=0).T)
        comp = float(d.sum())
        t = np.roll(P, -4, axis=0) - np.roll(P, 4, axis=0)
        h = np.unwrap(np.arctan2(t[:, 1], t[:, 0]))
        giro = np.abs(np.angle(np.exp(1j * (np.roll(h, -4) - np.roll(h, 4))))) / 16
        print(f"  autódromo: {comp:.0f} m, raio mínimo {1 / giro.max():.0f} m")
        # pontos da reta dos boxes: onde a via dos boxes sai e volta (a pista é partida neles)
        ia = int(np.argmin(np.hypot(P[:, 0] + 330, P[:, 1] + 170)))
        ib = int(np.argmin(np.hypot(P[:, 0] - 330, P[:, 1] + 170)))
        nome = "Autódromo de Monte Aurora"
        n = len(P)
        pts = lambda i0, i1: [M(*P[i % n]) for i in range(i0, i1 + 1, 4)] + [M(*P[i1 % n])]  # noqa: E731

        def pista(i0, i1):
            L = [tuple(round(q, 1) for q in p) for p in pts(i0, i1)]
            L = [p for i, p in enumerate(L) if i == 0 or p != L[i - 1]]
            if math.dist(L[-1], L[-2]) < 3 and len(L) > 2:
                L.pop(-2)
            self.vias.append((8, self.nome_idx(nome), L))
            return L
        reta = pista(ia, ib)
        volta = pista(ib, ia + n)
        # via dos boxes: paralela à reta, 24 m para o lado da cidade; o acesso vem da Avenida Perimetral
        vb = -196
        eb = M(150, vb)
        entra = [reta[0], M(-290, -178), M(-255, -190), M(-225, vb), M(-100, vb), M(0, vb), eb]
        sai = [eb, M(225, vb), M(255, -190), M(290, -178), reta[-1]]
        for q in (entra, sai):
            self.vias.append((5, self.nome_idx("Via dos Boxes"), [tuple(round(a, 1) for a in p) for p in q]))
        # acesso: até o nó da avenida mais perto do prolongamento
        alvo = M(150, -420)
        nos = [p for vv in self.trechos_arco[(4, 2)] + self.trechos_arco[(4, 3)] for p in (self.vias[vv][2][0], self.vias[vv][2][-1])]
        no = min(nos, key=lambda p: math.dist(p, alvo))
        meio = M(150, -300)
        self.vias.append((3, self.nome_idx("Alameda dos Pilotos"), [tuple(round(a, 1) for a in p) for p in
                                                                   [eb, M(150, -230), M(150, -265), meio, ((meio[0] + no[0]) / 2, (meio[1] + no[1]) / 2)]] + [no]))
        angulo = math.atan2(u[1], u[0])
        self.reservar(Forma(*M(0, 20), 760, 420, a=angulo))
        self.arvores_proibidas = Forma(*M(0, 0), 680, 330, a=angulo)
        R3 = lambda p: [round(p[0], 1), round(p[1], 1)]  # noqa: E731
        self.extras["autodromo"] = {
            "nome": nome, "comprimento": round(comp), "cx": round(cx, 2), "cz": round(cz, 2), "a": round(angulo, 5),
            "pista": [round(q * 10) for i in range(0, n, 2) for q in M(*P[i])],     # eixo da pista a cada 4 m (fechado)
            "largura": U.LARGURAS[8],
            # no referencial (u, v) do autódromo: [u0, u1, v0, v1]
            "boxes": [-150, 110, -222, -206], "torre": [118, 132, -222, -208], "paddock": [-170, 140, -282, -224],
            "patio": [170, 420, -330, -215], "murobox": [-215, 215, -183.5],
            "arquibancadas": [{"u": -180, "v": -139, "w": 110, "lado": 1}, {"u": 0, "v": -139, "w": 110, "lado": 1},
                              {"u": 180, "v": -139, "w": 110, "lado": 1}, {"u": 20, "v": 318, "w": 130, "lado": 1},
                              {"u": 480, "v": -205, "w": 80, "lado": -1}],
            "largada": R3(M(-20, -170)),
        }
        # áreas pavimentadas do paddock e do estacionamento do público (piso liso, dá para andar de carro)
        for u0, u1, v0, v1 in ((-172, 144, -284, -199.5), (156, 424, -334, -205)):
            c = M((u0 + u1) / 2, (v0 + v1) / 2)
            self.piso_rect(c[0], c[1], (u1 - u0) / 2, (v1 - v0) / 2, angulo)
        for k in range(24):                               # árvores na entrada
            x, z = M(-560 + k * 47, -352 - 8 * (k % 2))
            if abs(-560 + k * 47 - 150) > 22:
                self.arvore(x, z, [PALMEIRA, SIBIPIRUNA, IPE_AMARELO][k % 3], 1.15)
        self.pista_corrida = [M(-20, -170), M(300, -170), M(585, -40), M(410, 40), M(97, 0), M(320, 125), M(310, 285), M(-80, 285),
                              M(-300, 150), M(-130, -15), M(-390, 75), M(-590, 20), M(-450, -170)]

    # ------------------------------------------------------------ parque
    def parque(self):
        rnd = self.rnd

        def rl(th):                                       # raio do lago em função do ângulo
            return 318 + 34 * sin(2 * th + 0.6) + 22 * sin(3 * th + 2.1) + 12 * sin(5 * th)
        n = 132
        self.agua([(rl(2 * pi * t / n) * cos(2 * pi * t / n), rl(2 * pi * t / n) * sin(2 * pi * t / n)) for t in range(n)],
                  tipo="lago", borda="pedra", deck=5.0)
        self.reservar(Forma(0, 0, 545))
        # ilha com coreto, ligada à margem sul por uma ponte; outra ilha só de coqueiros
        self.marco("ilha", 0, 60, 0, r=34)
        self.marco("coreto", 0, 60, 0, r=6.4, y=0.5)
        self.marco("ponte", 0, 94, 0, x0=0, z0=93, x1=0, z1=rl(pi / 2) + 3.5, larg=4.4)
        self.marco("ilha", -150, -90, 0, r=24)
        self.marco("ilha", 165, -60, 0, r=18)
        for x, z, r, q in ((0, -110, 9, 15), (-95, 40, 6, 11), (110, 90, 6, 11), (60, -190, 6, 11), (-200, 60, 6, 11), (190, 60, 6, 11)):
            self.marco("chafariz", x, z, 0, r=r, estilo="jatos", n=q)
        # calçadão de caminhada e as alamedas que vêm da Avenida do Lago
        for q in range(120):
            a0 = 2 * pi * (q + 0.5) / 120
            self.piso_rect(452 * cos(a0), 452 * sin(a0), 2 * pi * 452 / 120 / 2 + 0.5, 3.2, a0 + pi / 2)
        for k in range(N):
            th = ANG[k] * DEG
            r0, r1 = rl(th) + 6.2, 549
            self.piso_rect(cos(th) * (r0 + r1) / 2, sin(th) * (r0 + r1) / 2, (r1 - r0) / 2, 3.0, th)
        for k in range(96):                               # bancos e postes na passarela e no calçadão
            th = 2 * pi * k / 96
            r = rl(th) + 8.4
            if k % 4 == 0:
                self.banco_para(r * cos(th), r * sin(th), (r - 5) * cos(th), (r - 5) * sin(th))
            if k % 3 == 1:
                self.mob(POSTE, (r + 1.6) * cos(th), (r + 1.6) * sin(th), th)
            if k % 2 == 0:
                self.mob(POSTE, 457.5 * cos(th + 0.02), 457.5 * sin(th + 0.02), th)
            else:
                self.banco_para(457.5 * cos(th), 457.5 * sin(th), 440 * cos(th), 440 * sin(th))
        # atrações na faixa entre o lago e a avenida
        def lugar(g, r):
            return r * cos(g * DEG), r * sin(g * DEG), pi / 2 - g * DEG
        x, z, h = lugar(101, 505)
        self.marco("anfiteatro", x, z, h + pi, r=34, reservar=(37, 20), solido=True)
        for g in (33, 192, 281):
            x, z, h = lugar(g, 500)
            self.marco("playground", x, z, h, reservar=(12, 10), solido=True)
        for g in (12, 146, 237, 326):
            x, z, h = lugar(g, 500)
            self.marco("jardim", x, z, h, w=44, d=15, estilo="tulipas", reservar=(23, 9), solido=True)
        x, z, h = lugar(259, 503)
        self.marco("estufa", x, z, h + pi, w=38, d=18, reservar=(21, 11), solido=True)
        for g in (57, 214, 304):
            x, z, h = lugar(g, 500)
            self.marco("pergolado", x, z, h, w=30, d=6, reservar=(16, 4), solido=True)
        x, z, h = lugar(79, 505)
        self.marco("moinho", x, z, h, reservar=(11,), solido=True)
        x, z, h = lugar(170, 500)
        self.marco("coreto", x, z, 0, r=5.6, reservar=(7,), solido=True)
        especies = [IPE_ROXO, SIBIPIRUNA, PALMEIRA, IPE_AMARELO, REDONDA, IPE_ROSA, PINHEIRO]
        feitas = tent = 0
        while feitas < 640 and tent < 9000:
            tent += 1
            th = rnd.uniform(0, 2 * pi)
            r = rnd.uniform(rl(th) + 14, 540)
            x, z = r * cos(th), r * sin(th)
            if abs(r - 452) < 7 or self.eh_solido(x, z):
                continue
            if any(abs(math.sin(th - ANG[k] * DEG)) * r < 6 and math.cos(th - ANG[k] * DEG) > 0 for k in range(N)):
                continue
            self.arvore(x, z, especies[int((th * 6) + rnd.random() * 2) % 7], rnd.uniform(0.9, 1.4))
            feitas += 1
        for cx, cz, r, q in ((0, 60, 26, 10), (-150, -90, 15, 9), (165, -60, 11, 6)):
            for k in range(q):
                a = 2 * pi * k / q + 0.4
                if not (cz == 60 and sin(a) > 0.9):
                    self.arvore(cx + r * cos(a), cz + r * sin(a), COQUEIRO, rnd.uniform(0.95, 1.2))

    # ------------------------------------------------------------ praças dos bairros
    def quadra(self, ri, k, i, j):
        """Centro, rumo e meias medidas (já dentro da calçada) da quadra (i, j) do bairro (ri, k)."""
        no, n, m = self.nos_bairro[(ri, k)]
        c = [self.W(polar(*no(i + a, j + b))) for a, b in ((0, 0), (0, 1), (1, 1), (1, 0))]
        cx, cz = sum(p[0] for p in c) / 4, sum(p[1] for p in c) / 4
        ux, uz = (c[1][0] - c[0][0] + c[2][0] - c[3][0]) / 2, (c[1][1] - c[0][1] + c[2][1] - c[3][1]) / 2
        vx, vz = (c[3][0] - c[0][0] + c[2][0] - c[1][0]) / 2, (c[3][1] - c[0][1] + c[2][1] - c[1][1]) / 2
        L, D = hypot(ux, uz), hypot(vx, vz)
        a = math.atan2(uz, ux)
        # retângulo inscrito: desconta o quanto os lados fogem do paralelo
        torto_v = max(abs((p[0] - q[0]) * -sin(a) + (p[1] - q[1]) * cos(a)) for p, q in ((c[0], c[1]), (c[3], c[2])))
        torto_u = max(abs((p[0] - q[0]) * cos(a) + (p[1] - q[1]) * sin(a)) for p, q in ((c[0], c[3]), (c[1], c[2])))
        return cx, cz, a, (L - torto_u) / 2 - 9.0, (D - torto_v) / 2 - 9.0

    def praca(self, ri, k, i, j, tipo, nome=None):
        cx, cz, a, hu, hv = self.quadra(ri, k, i, j)
        if hu < 20 or hv < 14:
            raise ValueError(f"quadra pequena para a praça {tipo} em {(ri, k, i, j)}: {hu:.0f} x {hv:.0f}")
        c, s = cos(a), sin(a)
        T = lambda u, v: (cx + c * u - s * v, cz + s * u + c * v)  # noqa: E731
        self.piso_rect(cx, cz, hu, hv, a)
        self.reservar(Forma(cx, cz, hu + 2.5, hv + 2.5, a=a))
        A = -a                                            # rumo do marco com a frente para +v
        if tipo == "matriz":
            x, z = T(hu - 17, 0)
            self.marco("igreja", x, z, A - pi / 2, w=17, d=30, h=12, reservar=(10, 17), solido=True, nome=nome or "Igreja Matriz")
            x, z = T(-hu * 0.35, 0)
            self.marco("chafariz", x, z, 0, r=6, estilo="classico", reservar=(7.5,), solido=True)
            self.anel_bancos_postes(x, z, 11, n_bancos=6, n_postes=4)
        elif tipo == "civica":
            x, z = T(0, -hv + 11)
            w = min(62, hu * 1.6)
            self.marco("prefeitura", x, z, A, w=w, d=19, h=13, reservar=(w / 2 + 1, 11), solido=True, nome=nome or "Prefeitura de Monte Aurora")
            x, z = T(0, hv - 9)
            self.marco("chafariz", x, z, A, r=7, w=24, d=9, estilo="espelho", reservar=(14, 6), solido=True)
            for q in (-1, 1):
                x, z = T(q * (hu - 9), hv - 9)
                self.marco("monumento", x, z, A, estilo="estatua" if q < 0 else "obelisco", reservar=(4.5,), solido=True)
        elif tipo == "relogio":
            self.marco("relogio", cx, cz, A, h=27, reservar=(4,), solido=True)
            for q in (-1, 1):
                x, z = T(q * hu * 0.58, 0)
                self.marco("jardim", x, z, A, r=6, estilo="mandala", reservar=(7,), solido=True)
            self.anel_bancos_postes(cx, cz, 10, n_bancos=6, n_postes=4)
        elif tipo == "flores":
            r = min(13, hv - 3)
            self.marco("relogio_flores", cx, cz, A, r=r, reservar=(r + 2,), solido=True)
            for q in (-1, 1):
                x, z = T(q * (hu - 8), 0)
                self.marco("chafariz", x, z, 0, r=3.6, estilo="classico", reservar=(4.6,), solido=True)
        elif tipo == "feira":
            w = min(56, hu * 2 - 16)
            self.marco("feira", cx, cz, A, w=w, d=min(34, hv * 2 - 8), reservar=(w / 2 + 2, min(17, hv - 3)), solido=True)
        elif tipo == "capela":
            x, z = T(hu - 13, 0)
            self.marco("capela", x, z, A - pi / 2, w=13, d=18, h=8, cor="#fbf4e6", reservar=(8, 11), solido=True, nome=nome or "Capela de São Miguel")
            x, z = T(-hu * 0.3, 0)
            self.marco("coreto", x, z, 0, r=5.2, reservar=(7,), solido=True)
        elif tipo == "infantil":
            for q in (-1, 1):
                x, z = T(q * hu * 0.5, 0)
                self.marco("playground", x, z, A, reservar=(11, 8), solido=True)
            self.marco("chafariz", cx, cz, 0, r=4, estilo="jatos", n=9)
        elif tipo == "monumental":
            self.marco("chafariz", cx, cz, 0, r=min(12, hv - 6), estilo="monumental", reservar=(min(12, hv - 6) + 2,), solido=True)
            self.anel_bancos_postes(cx, cz, min(12, hv - 6) + 5, n_bancos=8, n_postes=4)
        # árvores e postes na borda
        nu = max(3, int(hu * 2 / 14))
        for q in range(nu + 1):
            for sv in (-1, 1):
                x, z = T(-hu + 2.5 + (hu * 2 - 5) * q / nu, sv * (hv - 2.2))
                if self.eh_solido(x, z):
                    continue
                if q % 3 == 1:
                    self.mob(POSTE, x, z, a)
                else:
                    self.arvore(x, z, [IPE_AMARELO, SIBIPIRUNA, IPE_ROXO, PALMEIRA, IPE_ROSA][(q + ri + k) % 5], 1.15)

    # ------------------------------------------------------------ terrenos dos serviços
    def indice(self):
        self.CEL = 40.0
        self.segs, self.hseg = [], {}
        for vi, (c, _n, P) in enumerate(self.vias):
            for (x0, z0), (x1, z1) in zip(P, P[1:]):
                q = len(self.segs)
                self.segs.append((x0, z0, x1, z1, c, vi))
                m = 14
                for i in range(int((min(x0, x1) - m) // self.CEL), int((max(x0, x1) + m) // self.CEL) + 1):
                    for j in range(int((min(z0, z1) - m) // self.CEL), int((max(z0, z1) + m) // self.CEL) + 1):
                        self.hseg.setdefault((i, j), []).append(q)

    def rua_perto(self, x, z):
        """(distância à borda da calçada, via) da rua mais perto (até ~14 m do eixo)."""
        best = (99.0, -1)
        for q in self.hseg.get((int(x // self.CEL), int(z // self.CEL)), ()):
            x0, z0, x1, z1, c, vi = self.segs[q]
            dx, dz = x1 - x0, z1 - z0
            L2 = dx * dx + dz * dz or 1e-9
            t = max(0, min(1, ((x - x0) * dx + (z - z0) * dz) / L2))
            d = hypot(x - x0 - t * dx, z - z0 - t * dz) - U.LARGURAS[c] - U.CALCADAS[c]
            if d < best[0]:
                best = (d, vi)
        return best

    def terreno(self, id, alvo, u0, u1, fundo, classes=(1, 2, 3), folga=0.05, raio=420, longe=260, usar_longe=True):
        """
        Acha a frente de rua mais perto de `alvo` (x, z) onde cabe um terreno de u0 a u1 (ao longo da rua) por `fundo` m,
        sem encostar em outra rua, praça, água ou terreno já dado. Devolve {x, z, a, rua, calcada, classe}: a origem fica
        no fim da calçada (+ folga); u = (cos a, sin a); v = (-sin a, cos a) entra no terreno.
        """
        cand = []
        for vi, (c, ni, P) in enumerate(self.vias):
            if c not in classes:
                continue
            mx, mz = P[len(P) // 2]
            if math.dist((mx, mz), alvo) > raio + 150:
                continue
            for (x0, z0), (x1, z1) in zip(P, P[1:]):
                L = math.dist((x0, z0), (x1, z1))
                for f in (0.25, 0.75):
                    x, z = x0 + (x1 - x0) * f, z0 + (z1 - z0) * f
                    d = math.dist((x, z), alvo)
                    if d < raio:
                        for lado in (1, -1):
                            cand.append((d, vi, c, ni, x, z, (x1 - x0) / L * lado, (z1 - z0) / L * lado))
        cand.sort()
        for d, vi, c, ni, x, z, dx, dz in cand:
            off = U.LARGURAS[c] + U.CALCADAS[c] + folga
            ox, oz = x - dz * off, z + dx * off
            if usar_longe and any(math.dist((ox, oz), q) < longe for q in self.ocupados):
                continue
            T = lambda u, v: (ox + dx * u - dz * v, oz + dz * u + dx * v)  # noqa: E731,B023
            ok = True
            # a frente acompanha a calçada (rua reta ali) e é a própria rua da frente
            for q in range(9):
                u = u0 + (u1 - u0) * q / 8
                dist, v2 = self.rua_perto(*T(u, 0))
                if v2 < 0 or self.vias[v2][1] != ni or not (-0.12 <= dist - folga <= 0.75):
                    ok = False
                    break
            if not ok:
                continue
            nu, nv = max(4, int((u1 - u0) / 4)), max(4, int(fundo / 4))
            for a in range(nu + 1):
                for b in range(nv + 1):
                    u, v = u0 - 0.6 + (u1 - u0 + 1.2) * a / nu, 0.6 + (fundo + 0.4) * b / nv
                    p = T(u, v)
                    if self.rua_perto(*p)[0] < 0.35 or not self.livre(*p):
                        ok = False
                        break
                if not ok:
                    break
            if not ok:
                continue
            a = math.atan2(dz, dx)
            cxz = T((u0 + u1) / 2, fundo / 2)
            f = Forma(cxz[0], cxz[1], (u1 - u0) / 2 + 0.8, fundo / 2 + 0.8, a=a)
            self.reservar(f, solido=True)
            self.ocupados.append((ox, oz))
            print(f"  {id:22s} {self.nomes[ni]} (classe {c}), a {d:.0f} m do lugar pedido; raio {hypot(ox, oz):.0f} m")
            return {"x": round(ox, 3), "z": round(oz, 3), "a": round(a, 5), "street": self.nomes[ni], "sidewalk": U.CALCADAS[c]}
        raise ValueError(f"sem terreno para {id} perto de {alvo}")

    def servicos(self):
        """Cada serviço num canto da cidade (ângulo em graus a partir do leste, sentido horário no mapa; raio em m)."""
        self.ocupados = []
        S = self.sites
        em = lambda g, r: self.W(polar(r, g))  # noqa: E731

        def lote(id, g, r, u0, u1, fundo, classes, folga):
            """Terreno no referencial da oficina e da boate: v para a rua, u ao contrário (ver citySites.js)."""
            t = self.terreno(id, em(g, r), -u1, -u0, fundo, classes, folga)
            a = t.pop("a")
            return {**t, "rotation": round(math.atan2(sin(a), -cos(a)), 5)}

        S["parking"] = self.terreno("edifício-garagem", em(205, 1250), -39, 72, 54, (1, 2, 3), 0.05, raio=700)
        p = S["parking"]                                  # referencial do prédio: a frente do pátio é v = -31
        a = p.pop("a")
        p["x"], p["z"] = round(p["x"] - sin(a) * 31, 3), round(p["z"] + cos(a) * 31, 3)
        p["rotation"] = round(-a, 5)
        S["freight"] = {"carga": self.terreno("centro de carga", em(142, 1950), -28, 28, 37, (0, 1, 2, 3), 0.0, raio=600),
                        "descarga": self.terreno("centro de descarga", em(348, 1900), -28, 28, 37, (0, 1, 2, 3), 0.0, raio=600)}
        S["club"] = lote("boate", 262, 950, -18.8, 18.8, 41, (1, 2, 3), 0.55)
        S["dealer"] = lote("concessionária", 22, 1080, -17.6, 17.6, 33, (1,), 0.05)
        S["workshop"] = lote("oficina", 118, 1080, -13.6, 13.6, 32, (1, 2), 0.45)
        S["residence"] = lote("residência", 305, 1580, -5.9, 5.9, 26, (3,), 0.0)
        S["garages"] = []
        for i, (g, r) in enumerate(((75, 690), (180, 1580), (283, 2300))):
            S["garages"].append({"id": f"aurora-{i + 1}", "number": i + 1, **lote(f"garagem {i + 1}", g, r, -8.6, 8.6, 21, (1, 2, 3), 0.05)})
        S["restaurants"] = {}
        for id, g, r, w, d in (("mirante-do-lago", 270, 590, 34, 24), ("cantina-aurora", 200, 660, 30, 22), ("box-52", 58, 1700, 36, 24),
                               ("sushi-kaze", 330, 1000, 32, 22), ("fornalha", 130, 760, 32, 22), ("el-camino", 160, 1420, 30, 22),
                               ("drive-aurora", 100, 1780, 38, 22), ("padoca-do-bairro", 240, 1820, 30, 21), ("fogo-de-serra", 15, 1700, 32, 26),
                               ("burger-norte", 292, 1900, 32, 22)):
            t = self.terreno("restaurante " + id, em(g, r), -w / 2, w / 2, d, (1, 2, 3), 0.05, raio=480, longe=230)
            S["restaurants"][id] = {"x": t["x"], "z": t["z"], "a": t["a"], "w": w, "d": d, "walk": t["sidewalk"], "street": t["street"]}
        for id, g, r in (("aurora-lago", 40, 820), ("aurora-oeste", 186, 2100), ("aurora-norte", 268, 1760), ("aurora-leste", 356, 1400),
                         ("aurora-sul", 95, 1400), ("aurora-industrial", 158, 2140), ("aurora-universidade", 226, 1080),
                         ("aurora-nacoes", 318, 2140), ("aurora-autodromo", 62, 1400)):
            t = self.terreno("posto " + id, em(g, r), -15, 15, 24, (1, 2), 0.15, raio=520, longe=230)
            self.postos.append({"id": id, "rua": t["street"], "x": round(t["x"], 2), "z": round(t["z"], 2), "a": round(t["a"], 4)})


def aurora():
    T = Aurora()
    T.malha()
    T.campo()
    T.autodromo()
    T.parque()
    for ri, k, i, j, tipo, nome in PRACAS:
        T.praca(ri, k, i, j, tipo, nome)
    T.indice()
    T.servicos()
    # largada: na Avenida do Lago, ao lado do parque, a oeste (quem escolhe a cidade começa de frente para o lago)
    T.inicio_em(T.trechos_arco[(0, 8)][0], 0.5)
    T.paleta = {
        "casa": ["#f3efe6", "#e8d9c0", "#f0c9a4", "#d9e4dd", "#f6e7b4", "#e7c5b5", "#cfdbe6", "#fafafa", "#d8c3a5", "#c9d6c0"],
        "loja": ["#e76f51", "#264653", "#2a9d8f", "#f4a261", "#e63946", "#1d3557", "#ffb703", "#6a4c93"],
        "predio": ["#ece7dd", "#d6dde2", "#c4cdd4", "#f1ece2", "#dfd3c3", "#b9c6cf"],
        "telha": ["#a1472f", "#8e3b26", "#b5543a", "#6d4c41", "#7a7f85"],
    }

    def zona(x, z, c):
        r = hypot(x, z)
        k = T.setor(x, z)
        if k == 6 and r > 1400:
            return "industrial"
        return "centro" if r < 1000 else "avenida" if c <= 1 else "bairro" if r < 1900 else "periferia"
    T.zona_fn = zona
    # terrenos mais folgados que os de Salto (a cidade é bem maior: assim ela não fica com o dobro de construções para montar)
    U.DIM = {t: ((w[0] * 1.3, w[1] * 1.35), d, r, h) if t not in (U.MERCADO, U.TORRE) else (w, d, r, h) for t, (w, d, r, h) in U.DIM.items()}
    U.ZONAS["industrial"] = {U.GALPAO: 52, U.MERCADO: 6, U.ESTACIONAMENTO: 8, U.VAGO: 10, U.COMERCIAL: 8, U.COMERCIO: 10, U.PREDIO: 3}
    return T


# praças: (anel, setor, faixa, coluna, tipo, nome)
PRACAS = [
    (1, 12, 1, 1, "matriz", "Catedral de Nossa Senhora da Aurora"),
    (0, 7, 1, 1, "civica", None),
    (1, 1, 1, 1, "relogio", None),
    (2, 10, 1, 2, "flores", None),
    (2, 5, 1, 2, "feira", None),
    (3, 14, 2, 2, "capela", None),
    (3, 0, 2, 3, "infantil", None),
    (1, 4, 1, 1, "monumental", None),
    (4, 9, 2, 3, "infantil", None),
    (4, 13, 2, 3, "monumental", None),
    (3, 8, 2, 2, "matriz", "Igreja de São Miguel"),
    (5, 5, 2, 4, "capela", "Capela de Santa Clara"),
]

if __name__ == "__main__":
    T = aurora()
    comp = {}
    for c, _n, P in T.vias:
        comp[c] = comp.get(c, 0) + sum(math.dist(a, b) for a, b in zip(P, P[1:]))
    print(f"  {len(T.vias)} trechos, {sum(comp.values()) / 1000:.0f} km de ruas:", {k: round(v / 1000, 1) for k, v in sorted(comp.items())})
    if "--so-malha" in sys.argv:
        T.desenho({"lotes": []}, str(Path(__file__).resolve().parent / "_mapa_aurora.png"))
        sys.exit()
    saida = T.gerar()
    T.salvar(saida)
    T.desenho(saida, str(Path(__file__).resolve().parent / "_mapa_aurora.png"))
    f = RAIZ / "src" / "environment" / "maps" / "aurora.sites.json"
    f.write_text(json.dumps(T.sites, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("terrenos:", f.relative_to(RAIZ).as_posix())
