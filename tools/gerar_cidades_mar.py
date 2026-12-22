"""Gera as quatro cidades da Rodovia do Mar: Jua, Tupi, Maracá e Pitanga (assets/maps/<id>/<id>.json).

Cada uma sai da rodovia por uma saída própria (ver HighwayMap.js), tem um túnel de volta, um posto de
combustível, praças com chafariz e marcos feitos à mão (city/Town.js lê a lista "marcos" do JSON).

  jua      cidade histórica de ruas tortas: Largo da Matriz com igreja, coreto, chafariz e pedra portuguesa
  tupi     cidade moderna em volta de um lago: parque com passarela, ilha com coreto, praça cívica e anfiteatro
  maracá   vila de pescadores num porto: cais com barcos, molhe com farol, mercado de peixe e monumento
  pitanga  cidade das flores: rotatória com chafariz monumental, jardins, feira, moinho e relógio de flores

Uso:  python tools/gerar_cidades_mar.py [jua tupi maraca pitanga]   (depois: python tools/embed_assets.py)
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cidades_mar import (  # noqa: E402
    Cidade, Forma, smooth, PORTAL_R, RAIZ, REDONDA, IPE_AMARELO, IPE_ROSA, PALMEIRA, PINHEIRO, ARBUSTO, COQUEIRO,
    SIBIPIRUNA, IPE_ROXO, POSTE, BANCO, LIXEIRA, BANCA,
)

sin, cos, pi, hypot = math.sin, math.cos, math.pi, math.hypot
DEG = pi / 180


def polar(r, graus, c=(0.0, 0.0)):
    return (c[0] + r * cos(graus * DEG), c[1] + r * sin(graus * DEG))


def rumo(dx, dz):
    return math.atan2(dx, dz)


def arvores_em_anel(T, cx, cz, r, n, esp, esc=1.0, fase=0.0, canteiro=False, evitar=None):
    for k in range(n):
        a = fase + 2 * pi * k / n
        x, z = cx + r * cos(a), cz + r * sin(a)
        if evitar and evitar(x, z):
            continue
        e = esp[k % len(esp)] if isinstance(esp, (list, tuple)) else esp
        T.arvore(x, z, e, esc * T.rnd.uniform(0.9, 1.15), canteiro)


def postes_retangulo(T, cx, cz, hw, hd, a, passo, evitar=None):
    """Postes ao longo do contorno interno de um retângulo girado."""
    c, s = cos(a), sin(a)
    for (u0, v0, u1, v1) in ((-hw, -hd, hw, -hd), (hw, -hd, hw, hd), (hw, hd, -hw, hd), (-hw, hd, -hw, -hd)):
        L = hypot(u1 - u0, v1 - v0)
        n = max(1, int(L / passo))
        for k in range(n):
            t = (k + 0.5) / n
            u, v = u0 + (u1 - u0) * t, v0 + (v1 - v0) * t
            x, z = cx + c * u - s * v, cz + s * u + c * v
            if evitar and evitar(x, z):
                continue
            T.mob(POSTE, x, z, a)


def bancos_borda(T, cx, cz, hw, hd, a, passo, evitar=None):
    """Bancos de frente para o centro, junto ao contorno de um retângulo girado."""
    c, s = cos(a), sin(a)
    for (u0, v0, u1, v1) in ((-hw, -hd, hw, -hd), (hw, -hd, hw, hd), (hw, hd, -hw, hd), (-hw, hd, -hw, -hd)):
        L = hypot(u1 - u0, v1 - v0)
        n = max(1, int(L / passo))
        for k in range(n):
            t = (k + 0.5) / n
            u, v = u0 + (u1 - u0) * t, v0 + (v1 - v0) * t
            x, z = cx + c * u - s * v, cz + s * u + c * v
            if evitar and evitar(x, z):
                continue
            T.banco_para(x, z, cx, cz)


# ====================================================================== JUA
def jua():
    def warp(x, z):
        w = smooth((hypot(x, z) - 110) / 230)
        return (x + w * (26 * sin(z / 150 + 0.7) + 9 * sin(z / 55 + 2)), z + w * (22 * sin(x / 170 + 1.9) + 8 * sin(x / 60)))

    T = Cidade("jua", "Jua", 4101, warp)
    xs = [-540, -420, -300, -190, -100, 100, 190, 300, 420, 540]
    zs = [-440, -330, -215, -85, 85, 215, 330, 440]
    nomes_h = ["Rua do Calvário", "Rua das Mangueiras", "Rua do Comércio", "Rua Direita", "Rua do Rosário", "Rua das Palmeiras",
               "Rua do Carmo", "Rua do Mirante"]
    nomes_v = ["Rua da Cadeia", "Rua do Ouro", "Rua da Quitanda", "Rua das Pedras", "Rua da Matriz", "Rua do Chafariz",
               "Rua das Flores", "Rua da Capela", "Rua do Cruzeiro", "Rua do Poente"]
    cod_h = [4, 3, 3, 1, 1, 3, 3, 4]
    cod_v = [4, 3, 3, 3, 2, 2, 3, 3, 3, 4]
    idx = {}
    for j, z in enumerate(zs):
        for i in range(len(xs) - 1):
            a, b = (xs[i], z), (xs[i + 1], z)
            if hypot(*T.W(((a[0] + b[0]) / 2, z))) > 640:
                continue
            idx[("h", i, j)] = T.via(cod_h[j], nomes_h[j], a, b, curva=3 * sin(i * 1.7 + j), passo=14)
    for i, x in enumerate(xs):
        for j in range(len(zs) - 1):
            a, b = (x, zs[j]), (x, zs[j + 1])
            if hypot(*T.W((x, (a[1] + b[1]) / 2))) > 640:
                continue
            idx[("v", i, j)] = T.via(cod_v[i], nomes_v[i], a, b, curva=3 * sin(j * 1.3 + i), passo=14)

    # Estrada do Mar: sai do canto leste, sobe até a boca do túnel (leste)
    E = T.W((540, 85))
    px, pz = PORTAL_R - 1, 20
    T.curva(2, "Estrada do Mar", [E, (E[0] + 70, E[1] - 28), (px - 60, pz + 14), (px - 10, pz), (px + 85, pz)], abstrato=False)
    T.portal("Estrada do Mar", px, pz, pi / 2)
    T.inicio_em(idx[("h", 3, 4)], 0.5)
    T.posto("jua", "Rua das Palmeiras", idx[("h", 6, 5)], 0.5, +1)

    # ---------------------------------------------------------------- Largo da Matriz
    hw, hd = 91, 74.6
    T.piso_rect(0, 0, hw, hd)
    T.reservar(Forma(0, 0, hw, hd))
    T.marco("igreja", 0, -49, 0, w=32, d=44, h=12, torres=2, cor="#f3ecdc", nome="Matriz de N. Sra. do Rosário",
            reservar=(18, 23), solido=True)
    T.marco("medalhao", 0, 20, 0, r=26, cores=["#2a2a2e", "#efe6d2"])
    T.marco("chafariz", 0, 20, 0, r=9.5, estilo="classico", reservar=(11.5,), solido=True)
    T.marco("coreto", -62, 34, 0, r=6.4, reservar=(8,), solido=True)
    T.marco("monumento", 62, 34, 0, estilo="obelisco", reservar=(4.5,), solido=True)
    for sx in (-1, 1):
        T.marco("jardim", sx * 60, -6, 0, w=30, d=12, estilo="canteiro", reservar=(15, 6))
        T.marco("jardim", sx * 36, 58, 0, w=26, d=9, estilo="rosas", reservar=(13, 4.5))
        T.marco("jardim", sx * 38, -28, 0, w=10, d=10, estilo="canteiro", reservar=(5, 5))
    ev = lambda x, z: T.eh_solido(x, z) or hypot(x, z - 20) < 12.5
    T.anel_bancos_postes(0, 20, 14.5, n_bancos=8, n_postes=6, fase=0.2)
    postes_retangulo(T, 0, 0, hw - 3, hd - 3, 0.0, 17, ev)
    bancos_borda(T, 0, 0, hw - 7, hd - 7, 0.0, 26, ev)
    for sx in (-1, 1):
        T.arvore(sx * 15, -20, PALMEIRA, 1.25)
        T.arvore(sx * 72, -48, IPE_AMARELO, 1.2)
        T.arvore(sx * 82, 0, IPE_ROSA, 1.15)
        T.arvore(sx * 79, 52, IPE_AMARELO, 1.2)
        T.arvore(sx * 28, 70, SIBIPIRUNA, 1.1)
        T.arvore(sx * 72, 20, SIBIPIRUNA, 1.1)
        T.arvore(sx * 48, -62, PALMEIRA, 1.2)
    for k in range(7):
        T.arvore(-60 + k * 20, 70, PALMEIRA, 1.15)

    # ---------------------------------------------------------------- Praça das Mangueiras
    cx, cz, a = T.ponto((245, -151))
    T.piso_rect(cx, cz, 42, 50, a)
    T.reservar(Forma(cx, cz, 42, 50, a=a))
    T.marco("chafariz", cx, cz, 0, r=4.2, estilo="classico", reservar=(5.5,), solido=True)
    T.marco("pergolado", cx, cz - 38, a, w=26, d=4.5, reservar=(14, 3), solido=True)
    T.marco("jardim", cx - 20, cz + 18, a, w=16, d=12, estilo="canteiro", reservar=(8, 6))
    T.marco("jardim", cx + 20, cz + 18, a, w=16, d=12, estilo="canteiro", reservar=(8, 6))
    arvores_em_anel(T, cx, cz, 26, 10, REDONDA, 1.7, 0.2)
    T.anel_bancos_postes(cx, cz, 8.5, n_bancos=6, n_postes=4)
    postes_retangulo(T, cx, cz, 38, 46, a, 22)

    T.paleta = {
        "casa": ["#f4e3c1", "#e9c46a", "#f2cc8f", "#e8b4a0", "#b8d4c8", "#f6f1e7", "#d9e4ee", "#f0d9da", "#e07a5f", "#f4d58d"],
        "loja": ["#d1495b", "#edae49", "#00798c", "#30638e", "#66a182", "#e8d5b7", "#f4a259", "#8f2d56", "#5b8e7d"],
        "predio": ["#efe4cf", "#e6d5b8", "#d9c7a5", "#e8dcc8", "#cdbfa5"],
        "telha": ["#b5523a", "#a8452f", "#c0603f", "#9a3f2c", "#b9573a"],
        "muro": ["#f6efe0", "#efe6d2", "#fbf6ea"],
        "toldo": ["#a4262c", "#1b5e8a", "#2a7a4b", "#d98324"],
    }
    T.zona_fn = lambda x, z, c: "centro" if hypot(x, z) < 270 else "avenida" if c <= 1 else "bairro" if hypot(x, z) < 560 else "periferia"
    return T


# ====================================================================== TUPI
def tupi():
    T = Cidade("tupi", "Tupi", 5202)

    def rl(th):                       # raio do lago em função do ângulo
        return 132 + 16 * sin(2 * th + 1) + 9 * sin(3 * th + 0.4)

    N = 12
    ang = [15 + 30 * k for k in range(N)]
    nomes_r = ["Avenida do Lago", "Avenida Tupi", "Rua dos Ipês", "Rua do Bosque"]
    raios = [235, 380, 520, 600]
    cods = [1, 2, 3, 4]
    nomes_spoke = ["Avenida da Prefeitura", "Rua das Garças", "Rua dos Jacarandás", "Rua das Paineiras", "Rua dos Sabiás", "Rua das Aroeiras",
                   "Estrada do Mar", "Rua das Seriemas", "Rua dos Cedros", "Rua das Embaúbas", "Rua dos Manacás", "Avenida da Concha"]
    idx = {}
    for ri, r in enumerate(raios):
        for k in range(N):
            idx[("anel", ri, k)] = T.arco(cods[ri], nomes_r[ri], (0, 0), r, ang[k], ang[k] + 30)
    rs = [235, 380, 520, 600]
    for k in range(N):
        spoke_cod = 1 if ang[k] in (75, 105) else 2 if ang[k] == 195 else 3
        nome = {75: "Avenida da Prefeitura", 105: "Avenida da Prefeitura", 255: "Avenida da Concha", 285: "Avenida da Concha", 195: "Estrada do Mar"}.get(ang[k], nomes_spoke[(k * 5) % len(nomes_spoke)])
        for q in range(3):
            idx[("raio", q, k)] = T.via(spoke_cod if q < 2 else min(4, spoke_cod + 1), nome, polar(rs[q], ang[k]), polar(rs[q + 1], ang[k]), passo=14)
    # estrada do túnel: continua além do anel externo, para oeste-sudoeste
    d = (cos(195 * DEG), sin(195 * DEG))
    P0 = polar(600, 195)
    portal = (PORTAL_R * d[0], PORTAL_R * d[1])
    T.curva(2, "Estrada do Mar", [P0, polar(650, 195), (portal[0] + 12 * d[0] * -1, portal[1] - 12 * d[1]), portal, (portal[0] + 85 * d[0], portal[1] + 85 * d[1])], abstrato=False)
    T.portal("Estrada do Mar", portal[0], portal[1], rumo(d[0], d[1]))
    T.inicio_em(idx[("anel", 0, 3)], 0.5)
    T.posto("tupi", "Rua das Paineiras", idx[("raio", 1, 4)], 0.5, +1)

    # ---------------------------------------------------------------- lago e parque
    lago = [(rl(t * 2 * pi / 72) * cos(t * 2 * pi / 72), rl(t * 2 * pi / 72) * sin(t * 2 * pi / 72)) for t in range(72)]
    T.agua(lago, tipo="lago", borda="pedra", deck=4.2)
    T.reservar(Forma(0, 0, 224))
    T.marco("ilha", 0, 0, 0, r=22)
    T.marco("coreto", 0, 0, 0, r=5.6, y=0.5)
    T.marco("ponte", 0, 22, 0, x0=0, z0=21, x1=0, z1=rl(pi / 2) + 3.5, larg=3.6)
    T.marco("chafariz", -58, -48, 0, r=5, estilo="jatos", n=9)
    T.marco("chafariz", 58, -48, 0, r=5, estilo="jatos", n=9)
    T.marco("chafariz", 0, -72, 0, r=7, estilo="jatos", n=13)
    rnd = T.rnd
    for k in range(N):                                   # passeios do parque (da avenida à passarela do lago)
        th = ang[k] * DEG
        r0, r1 = rl(th) + 5.5, 226
        cx, cz = cos(th) * (r0 + r1) / 2, sin(th) * (r0 + r1) / 2
        T.piso_rect(cx, cz, (r1 - r0) / 2 + 1.2, 2.6, th)
    for k in range(48):                                  # bancos e postes na passarela
        th = 2 * pi * k / 48
        r = rl(th) + 7.6
        if k % 3 == 0:
            T.banco_para(r * cos(th), r * sin(th), (r - 5) * cos(th), (r - 5) * sin(th))
        if k % 2 == 1:
            T.mob(POSTE, (r + 1.4) * cos(th), (r + 1.4) * sin(th), th)
    for k in range(64):                                  # árvores do parque: ipês roxos, sibipirunas, palmeiras
        th = 2 * pi * (k + rnd.random() * 0.6) / 64
        r = rl(th) + rnd.uniform(14, 205 - rl(th) if 205 - rl(th) > 16 else 16)
        r = min(r, 216)
        T.arvore(r * cos(th), r * sin(th), [IPE_ROXO, SIBIPIRUNA, PALMEIRA, IPE_AMARELO, REDONDA][k % 5], rnd.uniform(0.95, 1.3))
    arvores_em_anel(T, 0, 0, 15, 6, COQUEIRO, 1.0, 0.3)
    # ---------------------------------------------------------------- Praça Cívica (sul)
    cx, cz = 0, 308
    T.piso_rect(cx, cz, 54, 58)
    T.reservar(Forma(cx, cz, 54, 58))
    T.marco("prefeitura", 0, 349, pi, w=64, d=22, h=13, reservar=(33, 12), solido=True, nome="Prefeitura de Tupi")
    T.marco("relogio", -36, 296, 0, h=27, reservar=(4,), solido=True)
    T.marco("monumento", 36, 296, 0, estilo="estatua", reservar=(4.5,), solido=True)
    T.marco("chafariz", 0, 288, 0, r=9, w=26, d=13, estilo="espelho", reservar=(15, 8), solido=True)
    T.marco("bandeiras", 0, 328, pi, n=3)
    ev = lambda x, z: T.eh_solido(x, z)
    postes_retangulo(T, cx, cz, 50, 54, 0.0, 17, ev)
    bancos_borda(T, cx, cz, 44, 46, 0.0, 18, lambda x, z: ev(x, z) or z > 322)
    for sx in (-1, 1):
        T.arvore(sx * 46, 270, IPE_ROSA, 1.2)
        T.arvore(sx * 48, 305, IPE_ROXO, 1.2)
        T.arvore(sx * 20, 268, PALMEIRA, 1.2)
        T.arvore(sx * 49, 330, IPE_ROSA, 1.1)
    # ---------------------------------------------------------------- Concha Acústica (norte)
    cx, cz = 0, -308
    T.piso_rect(cx, cz, 54, 58)
    T.reservar(Forma(cx, cz, 54, 58))
    T.marco("anfiteatro", 0, -342, 0, r=34, reservar=(37, 20), solido=True)
    T.gramado_rect(0, -300, 34, 24)
    postes_retangulo(T, cx, cz, 50, 54, 0.0, 19, lambda x, z: T.eh_solido(x, z))
    for sx in (-1, 1):
        T.arvore(sx * 46, -268, IPE_AMARELO, 1.2)
        T.arvore(sx * 49, -300, SIBIPIRUNA, 1.2)
        T.arvore(sx * 22, -270, PALMEIRA, 1.2)
    for k in range(5):
        T.banco_para(-28 + k * 14, -274, -28 + k * 14, -300)
    # ---------------------------------------------------------------- Praça dos Ipês (sudeste)
    th = 60 * DEG
    cx, cz = 450 * cos(th), 450 * sin(th)
    T.piso_rect(cx, cz, 56, 50, th + pi / 2)
    T.reservar(Forma(cx, cz, 56, 50, a=th + pi / 2))
    T.marco("chafariz", cx, cz, 0, r=6, estilo="classico", reservar=(7.5,), solido=True)
    T.marco("playground", cx + 30 * cos(th + pi / 2), cz + 30 * sin(th + pi / 2), th, reservar=(12, 10), solido=True)
    arvores_em_anel(T, cx, cz, 38, 12, [IPE_AMARELO, IPE_ROSA, IPE_ROXO], 1.25, 0.1)
    T.anel_bancos_postes(cx, cz, 11, n_bancos=6, n_postes=4)

    T.paleta = {
        "casa": ["#f5f5f2", "#e9eef2", "#d8e2ea", "#f1e9dc", "#cfd8dc", "#fafafa", "#e0e6d8", "#eadcc8"],
        "loja": ["#1d6fa5", "#e63946", "#f4a261", "#2a9d8f", "#264653", "#f1faee", "#a8dadc", "#e9c46a"],
        "predio": ["#e8eef2", "#cfdbe3", "#b5c7d3", "#f2f5f7", "#d9e2e8", "#a9bcc9"],
        "telha": ["#7a7f85", "#6b7076", "#8b8f94", "#5c6166"],
        "vidro": ["#4f7fa6", "#3f6f95", "#5f9ab8", "#35607f"],
    }
    T.zona_fn = lambda x, z, c: "centro" if hypot(x, z) < 330 else "avenida" if c <= 1 else "bairro" if hypot(x, z) < 560 else "periferia"
    return T


# ====================================================================== MARACÁ
def maraca():
    def warp(x, z):
        return x + 14 * sin(z / 140), z + 10 * sin(x / 170 + 0.5)

    T = Cidade("maraca", "Maracá", 6303, warp)

    def costa(x):                      # linha d'água (z cresce para o mar)
        return 342 - 30 * math.exp(-(x / 230) ** 2) + 12 * sin(x / 90)

    def av(x):                         # Avenida do Porto
        return costa(x) - 74

    xs_av = [-470, -380, -260, -140, -20, 100, 220, 340, 450]
    idx = {}
    for i in range(len(xs_av) - 1):
        a, b = xs_av[i], xs_av[i + 1]
        idx[("av", i)] = T.via(1, "Avenida do Porto", (a, av(a)), (b, av(b)), curva=0, passo=14)
    xs = [-420, -300, -180, -60, 60, 180, 300, 420]
    zs = [-390, -280, -170, -60, 50, 150]
    nomes_h = ["Rua da Rede", "Rua do Anzol", "Rua da Jangada", "Rua do Pescador", "Rua do Farol", "Rua da Maré"]
    nomes_v = ["Rua do Arpão", "Rua das Âncoras", "Rua das Velas", "Rua do Mastro", "Rua da Proa", "Rua do Leme", "Rua da Popa", "Rua das Boias"]
    cod_h = [4, 3, 3, 2, 2, 3]
    cod_v = [4, 3, 3, 2, 2, 3, 3, 4]
    for j, z in enumerate(zs):
        for i in range(len(xs) - 1):
            a, b = (xs[i], z), (xs[i + 1], z)
            if hypot(*T.W(((a[0] + b[0]) / 2, z))) > 640:
                continue
            idx[("h", i, j)] = T.via(cod_h[j], nomes_h[j], a, b, curva=2 * sin(i + j), passo=14)
    for i, x in enumerate(xs):
        for j in range(len(zs) - 1):
            a, b = (x, zs[j]), (x, zs[j + 1])
            if hypot(*T.W((x, (a[1] + b[1]) / 2))) > 640:
                continue
            idx[("v", i, j)] = T.via(cod_v[i], nomes_v[i], a, b, curva=2 * sin(j * 1.3 + i), passo=14)
        # desce até a avenida do porto (a última rua de cada coluna)
        a, b = (x, zs[-1]), (x, av(x))
        if abs(x) < 460:
            idx[("v", i, 9)] = T.via(cod_v[i], nomes_v[i], a, b, curva=0, passo=14)
    # liga as pontas da avenida às ruas laterais
    ex = xs_av[0], xs_av[-1]
    # Estrada do Mar: oeste
    E = T.W((xs[0], -60))
    px, pz = -(PORTAL_R - 1), -60
    T.curva(2, "Estrada do Mar", [E, (E[0] - 80, E[1] - 20), (px + 60, pz + 14), (px + 10, pz), (px - 85, pz)], abstrato=False)
    T.portal("Estrada do Mar", px, pz, -pi / 2)
    T.inicio_em(idx[("av", 4)], 0.5)
    T.posto("maraca", "Rua do Leme", idx[("v", 5, 3)], 0.5, -1)

    # ---------------------------------------------------------------- a baía
    shore = [(x, costa(x)) for x in range(-560, 561, 40)]
    baia = shore + [(700, 650), (560, 880), (0, 960), (-560, 880), (-700, 650)]
    T.agua(baia, tipo="baia", borda="cais", trecho=len(shore))
    # calçadão do porto: faixa entre a avenida e o cais
    top = [(x, av(x) + 15) for x in range(-440, 441, 40)]
    bot = [(x, costa(x)) for x in range(-440, 441, 40)]
    for i in range(len(top) - 1):
        T.pisos.append([bot[i], bot[i + 1], top[i + 1], top[i]])
    T.reservar(Forma(0, 285, 460, 40))
    # praça do porto
    T.marco("mercado", -150, 272, 0, w=44, d=18, reservar=(24, 11), solido=True)
    T.marco("monumento", 12, 276, 0, estilo="pescador", reservar=(5.5,), solido=True)
    T.marco("medalhao", 12, 276, 0, r=22, cores=["#12466b", "#e8dfc9"])
    T.marco("chafariz", 130, 280, 0, r=5, estilo="classico", reservar=(6.5,), solido=True)
    for x in (-250, 20, 240):
        T.marco("pier", x, costa(x), 0, comp=72, larg=5, barcos=6)
    T.marco("molhe", 0, 0, 0, pts=[[330, costa(330)], [370, costa(370) + 40], [405, costa(405) + 95], [420, costa(420) + 150]], larg=9)
    T.marco("farol", 420, costa(420) + 154, 0, h=26)
    for x in range(-420, 421, 36):
        if abs(x - 12) < 18:
            continue
        T.mob(POSTE, x, costa(x) - 3.0, pi / 2)
        if x % 72 == 0:
            T.banco_para(x + 8, costa(x) - 9, x + 8, costa(x) + 5)
    for x in (-340, -80, 90, 330, 400):
        T.arvore(x, costa(x) - 14, COQUEIRO, 1.2)
    for x in range(-420, 421, 60):
        T.arvore(x + 15, av(x + 15) + 10, COQUEIRO if x % 120 == 0 else PALMEIRA, 1.15)
    # ---------------------------------------------------------------- Largo da Capela
    cx, cz, a = T.ponto((-360, -215))
    T.piso_rect(cx, cz, 40, 40, a)
    T.reservar(Forma(cx, cz, 40, 40, a=a))
    T.marco("capela", cx, cz - 20, a, w=14, d=20, h=8, cor="#f7f4ee", reservar=(8, 11), solido=True, nome="Capela de São Pedro")
    T.marco("chafariz", cx, cz + 14, 0, r=3.6, estilo="classico", reservar=(4.6,), solido=True)
    T.anel_bancos_postes(cx, cz + 14, 8.5, n_bancos=6, n_postes=4)
    arvores_em_anel(T, cx, cz + 4, 32, 8, [IPE_AMARELO, REDONDA], 1.3, 0.4)
    postes_retangulo(T, cx, cz, 36, 36, a, 24, lambda x, z: T.eh_solido(x, z))
    # ---------------------------------------------------------------- Praça da Rede (jardim de coqueiros)
    cx, cz, a = T.ponto((180, -225))
    for lado in (-1, 1):                               # a Rua do Leme (e as calçadas dela) passa no meio: um piso de cada lado
        T.piso_rect(cx + lado * 24.7, cz, 17.3, 36, a)
    T.reservar(Forma(cx, cz, 42, 36, a=a))
    T.marco("pergolado", cx + 24.7, cz - 24, a, w=24, d=4.5, reservar=(13, 3), solido=True)   # do lado leste da rua
    T.marco("jardim", cx - 18, cz + 6, a, w=18, d=12, estilo="canteiro", reservar=(9, 6))
    T.marco("jardim", cx + 18, cz + 6, a, w=18, d=12, estilo="canteiro", reservar=(9, 6))
    arvores_em_anel(T, cx, cz, 30, 8, [COQUEIRO, PALMEIRA], 1.2, 0.3)
    T.anel_bancos_postes(cx, cz, 9, n_bancos=6, n_postes=4)

    T.paleta = {
        "casa": ["#9bd1e5", "#f2d492", "#f4a6a0", "#b6e3c4", "#f6f1e7", "#ffd6a5", "#a0c4ff", "#ffadad", "#e9edc9", "#fdffb6"],
        "loja": ["#00798c", "#d1495b", "#edae49", "#30638e", "#f4a259", "#5b8e7d", "#bc4b51", "#2d6a8f"],
        "predio": ["#f2efe9", "#dbe7ee", "#e8dcc8", "#c9dbe3"],
        "telha": ["#c75b3a", "#b24c2d", "#a53f26", "#d26a45", "#7a8a8f"],
        "toldo": ["#c62828", "#1565c0", "#00838f", "#ef6c00", "#2e7d32"],
    }
    T.zona_fn = lambda x, z, c: "centro" if hypot(x, z - 150) < 300 else "avenida" if c <= 1 else "bairro" if hypot(x, z) < 560 else "periferia"
    return T


# ====================================================================== PITANGA
def pitanga():
    T = Cidade("pitanga", "Pitanga", 7404)
    N = 8
    ang = [45 * k for k in range(N)]
    raios = [52, 170, 290, 420, 540, 620]
    nomes_r = ["Rotatória das Flores", "Rua das Hortênsias", "Rua das Orquídeas", "Rua dos Girassóis", "Rua das Margaridas"]
    cod_r = [1, 2, 2, 3, 3]
    nomes_s = ["Avenida das Flores", "Rua dos Lírios", "Avenida do Jardim", "Rua das Violetas", "Estrada do Mar", "Rua das Camélias",
               "Avenida da Feira", "Rua das Azaleias"]
    idx = {}
    for q in range(5):
        for k in range(N):
            idx[("anel", q, k)] = T.arco(cod_r[q], nomes_r[q], (0, 0), raios[q], ang[k], ang[k] + 45)
    for k in range(N):
        pri = k % 2 == 0
        for q in range(5):
            cod = (1 if pri else 3) if q < 3 else (2 if pri else 4)
            if ang[k] == 180:
                cod = 2
            idx[("raio", q, k)] = T.via(cod, nomes_s[k], polar(raios[q], ang[k]), polar(raios[q + 1], ang[k]), passo=14)
    d = (-1.0, 0.0)
    portal = (-PORTAL_R, 0.0)
    T.curva(2, "Estrada do Mar", [polar(620, 180), (-665, 6), (-PORTAL_R + 8, 0), portal, (portal[0] - 85, 0)], abstrato=False)
    T.portal("Estrada do Mar", portal[0], portal[1], -pi / 2)
    T.inicio_em(idx[("anel", 1, 1)], 0.5)
    T.posto("pitanga", "Rua dos Lírios", idx[("raio", 3, 1)], 0.5, -1)

    def cunha(centro_ang, r, folga_a=0):
        th = centro_ang * DEG
        return r * cos(th), r * sin(th), th

    # ---------------------------------------------------------------- rotatória: o chafariz monumental
    T.reservar(Forma(0, 0, 43))
    T.gramado_circ(0, 0, 41)
    T.marco("chafariz", 0, 0, 0, r=17, estilo="monumental", reservar=(19,), solido=True)
    T.marco("jardim", 0, 0, 0, r=40, estilo="aneis")
    arvores_em_anel(T, 0, 0, 36, 12, [IPE_AMARELO, IPE_ROSA], 1.05, 0.1)
    for k in range(8):
        a = k * pi / 4 + pi / 8
        T.mob(POSTE, 33 * cos(a), 33 * sin(a), a)
    # ---------------------------------------------------------------- Jardim das Flores (0°–45°)
    cx, cz, th = cunha(22.5, 232)
    T.piso_rect(cx, cz, 50, 44, th + pi / 2)
    T.reservar(Forma(cx, cz, 50, 44, a=th + pi / 2))
    T.marco("jardim", cx, cz, th, r=30, estilo="mandala", reservar=(31,))
    T.marco("estufa", cx + cos(th) * 36, cz + sin(th) * 36, th + pi, w=26, d=12, reservar=(14, 7), solido=True)
    T.marco("pergolado", cx - cos(th) * 36, cz - sin(th) * 36, th + pi / 2 * 0 + pi, w=24, d=4.5, reservar=(13, 3), solido=True)
    arvores_em_anel(T, cx, cz, 44, 8, [IPE_ROSA, IPE_AMARELO, IPE_ROXO], 1.1, 0.2)
    T.anel_bancos_postes(cx, cz, 32, n_bancos=6, n_postes=6, fase=0.5)
    # ---------------------------------------------------------------- Feira (90°–135°)
    cx, cz, th = cunha(112.5, 232)
    T.piso_rect(cx, cz, 52, 44, th + pi / 2)
    T.reservar(Forma(cx, cz, 52, 44, a=th + pi / 2))
    T.marco("feira", cx, cz, th + pi / 2 * 0, w=70, d=46, reservar=(36, 24), solido=True)
    T.marco("coreto", cx, cz, 0, r=5.6)
    arvores_em_anel(T, cx, cz, 47, 10, [SIBIPIRUNA, REDONDA], 1.3, 0.15)
    for k in range(6):
        a = k * pi / 3
        T.mob(POSTE, cx + 12 * cos(a), cz + 12 * sin(a), a)
    # ---------------------------------------------------------------- Praça das Orquídeas (225°–270°): relógio de flores
    cx, cz, th = cunha(247.5, 232)
    T.piso_rect(cx, cz, 50, 44, th + pi / 2)
    T.reservar(Forma(cx, cz, 50, 44, a=th + pi / 2))
    T.marco("relogio_flores", cx, cz, th, r=17, reservar=(19,), solido=True)
    T.marco("chafariz", cx + cos(th) * 30, cz + sin(th) * 30, 0, r=3.6, estilo="classico", reservar=(4.6,), solido=True)
    T.marco("chafariz", cx - cos(th) * 30, cz - sin(th) * 30, 0, r=3.6, estilo="classico", reservar=(4.6,), solido=True)
    arvores_em_anel(T, cx, cz, 42, 8, [PALMEIRA, IPE_ROXO], 1.2, 0.3)
    T.anel_bancos_postes(cx, cz, 22.5, n_bancos=8, n_postes=6)
    # ---------------------------------------------------------------- Campo do Moinho (270°–315°, anel 290–420)
    cx, cz, th = cunha(292.5, 355)
    T.piso_rect(cx, cz, 62, 52, th + pi / 2)
    T.reservar(Forma(cx, cz, 62, 52, a=th + pi / 2))
    T.marco("moinho", cx, cz - 6, th + pi, reservar=(11,), solido=True)
    T.marco("jardim", cx + sin(th) * 0 - 30 * sin(th), cz + 30 * cos(th), th, w=40, d=14, estilo="tulipas", reservar=(21, 8))
    T.marco("jardim", cx + 30 * sin(th), cz - 30 * cos(th), th, w=40, d=14, estilo="tulipas", reservar=(21, 8))
    arvores_em_anel(T, cx, cz, 54, 10, [PINHEIRO, REDONDA], 1.2, 0.1)
    T.anel_bancos_postes(cx, cz, 18, n_bancos=4, n_postes=4)
    # ---------------------------------------------------------------- Largo da Capela (315°–360°)
    cx, cz, th = cunha(337.5, 232)
    T.piso_rect(cx, cz, 50, 44, th + pi / 2)
    T.reservar(Forma(cx, cz, 50, 44, a=th + pi / 2))
    T.marco("capela", cx + cos(th) * 20, cz + sin(th) * 20, th - pi / 2 + 0.0 + pi / 2 * 0 + 0, w=14, d=20, h=8, cor="#fbf1f1", reservar=(8, 11), solido=True, nome="Capela de Santa Rita")
    T.marco("chafariz", cx - cos(th) * 14, cz - sin(th) * 14, 0, r=3.8, estilo="classico", reservar=(4.8,), solido=True)
    arvores_em_anel(T, cx, cz, 42, 8, [IPE_AMARELO, IPE_ROSA], 1.2, 0.5)
    T.anel_bancos_postes(cx, cz, 9, n_bancos=6, n_postes=4)

    T.paleta = {
        "casa": ["#ffd6e0", "#ffe5b4", "#d4f0c0", "#cdeaf7", "#fff1a8", "#f6d6ff", "#ffdab9", "#e2f0cb", "#f7c6c7", "#c7e9f1"],
        "loja": ["#e63946", "#f4a261", "#ffb703", "#8338ec", "#06d6a0", "#ef476f", "#118ab2", "#ff9f1c"],
        "predio": ["#fbe9e7", "#e8f5e9", "#fff8e1", "#e3f2fd", "#f3e5f5"],
        "telha": ["#a1472f", "#8e3b26", "#b5543a", "#6d4c41"],
        "toldo": ["#e91e63", "#ff9800", "#9c27b0", "#00bcd4", "#4caf50"],
    }
    T.zona_fn = lambda x, z, c: "centro" if hypot(x, z) < 300 else "avenida" if c <= 1 else "bairro" if hypot(x, z) < 560 else "periferia"
    return T


CIDADES = {"jua": jua, "tupi": tupi, "maraca": maraca, "pitanga": pitanga}

if __name__ == "__main__":
    alvo = sys.argv[1:] or list(CIDADES)
    for nome in alvo:
        print(f"== {nome}")
        T = CIDADES[nome]()
        saida = T.gerar()
        T.salvar(saida)
        T.desenho(saida, str(Path(__file__).resolve().parent / f"_mapa_{nome}.png"))
