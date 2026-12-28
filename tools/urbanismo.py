"""Planejamento urbano das cidades do jogo (usado por tools/gerar_cidade.py e tools/gerar_praia.py).

A partir das vias (eixos com tipo e meia largura) este módulo calcula, numa grade de 0,5 m:

  1. o asfalto: união das faixas de cada via, com os cantos dos cruzamentos arredondados (fechamento
     morfológico com raio de meio-fio, só perto dos nós, para não fechar canteiros centrais);
  2. os meios-fios: o contorno do asfalto onde ele encosta numa calçada (vias urbanas), como polilinhas
     orientadas (asfalto à esquerda), com largura de calçada e altura do meio-fio por vértice;
  3. os cruzamentos: faixas de pedestres, rampas de acessibilidade, linhas de retenção, PARE e semáforos;
  4. as quadras e os lotes: terrenos ao longo de cada meio-fio, com zoneamento (centro, avenidas, bairros,
     periferia) e o programa de cada lote (casa, sobrado, comércio, prédio, galpão, praça, estacionamento...);
  5. a vegetação e o mobiliário urbano: árvores de calçada e de praça, postes com fiação, placas, pontos de
     ônibus, bancos, lixeiras, caixas de energia.

Tudo é determinístico (sementes fixas). O jogo (CityMap) só instancia o que vem pronto daqui.
"""
import math
import random

import numpy as np
from scipy import ndimage

RES = 0.5                      # m por pixel da grade
R_CANTO = 4.5                  # raio do meio-fio nas esquinas (m)
RAMPA = 1.2                    # comprimento da rampa de acessibilidade, a partir do meio-fio (m)

# por tipo de via: meia largura do asfalto, largura da calçada, altura do meio-fio (m)
# (8: pista do autódromo de Monte Aurora: sem calçada, sem lotes e sem trânsito)
LARGURAS = {0: 7.0, 1: 6.0, 2: 5.0, 3: 4.2, 4: 3.4, 5: 2.9, 6: 4.2, 7: 2.4, 8: 7.0}
CALCADAS = {0: 3.4, 1: 3.2, 2: 3.0, 3: 2.6, 4: 2.4, 5: 1.8, 6: 2.4, 7: 0.0, 8: 0.0}
MEIO_FIO = {0: 0.18, 1: 0.17, 2: 0.16, 3: 0.15, 4: 0.13, 5: 0.12, 6: 0.16, 7: 0.0, 8: 0.0}

# Itaverá (tools/gerar_itavera.py) acrescenta: 9 = viaduto (fora da grade: só o encontro com a rua), 10 = avenida com
# canteiro central e 11 = o meio-fio do canteiro. As outras cidades não usam nada disto (os conjuntos ficam vazios).
NAO_URBANAS = {7, 8, 9}
NIVEL = {10: 1, 9: 1}          # classe equivalente nas regras de cruzamento, mobiliário e pavimento
CANTEIRO_CENTRAL = {}          # classe da via -> meia largura do canteiro (m)
ANEIS = set()                  # índices das vias que são anel de rotatória (preferência; sem semáforo)
ENCONTRO = 14.0                # m de viaduto que entram na grade em cada ponta (para o asfalto não terminar em meio-fio)


def nivel(c):
    return NIVEL.get(c, c)


# pavimento das vias
PAV_NOVO, PAV_GASTO, PAV_PARALELEPIPEDO, PAV_TERRA, PAV_CONCRETO = 0, 1, 2, 3, 4
# piso das calçadas
PISO_CONCRETO, PISO_BLOQUETE, PISO_PORTUGUES = 0, 1, 2


# ====================================================================== rede viária
class Rede:
    """Vias, segmentos e nós (pontas das vias: as vias já vêm partidas nos cruzamentos)."""

    def __init__(self, ruas, urbano):
        self.ruas = ruas                    # [(código, nome, [(x, z), ...])]
        segs = []
        for ri, (c, _n, P) in enumerate(ruas):
            if c == 9:                      # viaduto: só os encontros
                L, acc = sum(math.dist(a, b) for a, b in zip(P, P[1:])), 0.0
                for (x0, z0), (x1, z1) in zip(P, P[1:]):
                    d = math.dist((x0, z0), (x1, z1))
                    if acc < ENCONTRO or L - acc - d < ENCONTRO:
                        segs.append((x0, z0, x1, z1, LARGURAS[c], c, ri))
                    acc += d
                continue
            for (x0, z0), (x1, z1) in zip(P, P[1:]):
                segs.append((x0, z0, x1, z1, LARGURAS[c], c, ri))
        self.S = np.array(segs, dtype=np.float64)
        self.seg_rua = self.S[:, 6].astype(np.int32)
        self.seg_cls = self.S[:, 5].astype(np.int32)
        # via urbana: maioria dos pontos (amostrados a cada ~20 m) em área urbana
        self.urbana = np.zeros(len(ruas), dtype=bool)
        for ri, (c, _n, P) in enumerate(ruas):
            if c in NAO_URBANAS:
                continue
            amostras = []
            for (x0, z0), (x1, z1) in zip(P, P[1:]):
                L = math.hypot(x1 - x0, z1 - z0)
                k = max(1, int(L / 20))
                amostras += [(x0 + (x1 - x0) * (i + 0.5) / k, z0 + (z1 - z0) * (i + 0.5) / k) for i in range(k)]
            self.urbana[ri] = sum(urbano(x, z) for x, z in amostras) * 2 >= len(amostras)
        # nós
        self.nos = {}                       # chave -> {x, z, bracos: [(rua, ponta 0|1)]}
        for ri, (c, _n, P) in enumerate(ruas):
            for ponta, (x, z) in ((0, P[0]), (1, P[-1])):
                k = (round(x * 10), round(z * 10))
                no = self.nos.setdefault(k, {"x": x, "z": z, "bracos": []})
                no["bracos"].append((ri, ponta))

    def braco(self, ri, ponta):
        """Direção (unitária) saindo do nó ao longo da via e comprimento total da via."""
        P = self.ruas[ri][2]
        pts = P if ponta == 0 else P[::-1]
        L = sum(math.dist(a, b) for a, b in zip(P, P[1:]))
        # direção média dos primeiros ~8 m (curvas logo na saída do cruzamento)
        x0, z0 = pts[0]
        acc, k = 0.0, 1
        while k < len(pts) - 1 and acc + math.dist(pts[k - 1], pts[k]) < 8:
            acc += math.dist(pts[k - 1], pts[k])
            k += 1
        dx, dz = pts[k][0] - x0, pts[k][1] - z0
        d = math.hypot(dx, dz) or 1.0
        return dx / d, dz / d, L

    def ponto_ao_longo(self, ri, ponta, s):
        """Ponto e direção a s metros da ponta, seguindo a polilinha."""
        P = self.ruas[ri][2]
        pts = P if ponta == 0 else P[::-1]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            L = math.hypot(x1 - x0, z1 - z0)
            if L < 1e-9:
                continue
            if s <= L:
                t = s / L
                return x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, (x1 - x0) / L, (z1 - z0) / L
            s -= L
        (x0, z0), (x1, z1) = pts[-2], pts[-1]
        L = math.hypot(x1 - x0, z1 - z0) or 1.0
        return x1, z1, (x1 - x0) / L, (z1 - z0) / L


# ====================================================================== grade
class Grade:
    def __init__(self, x0, z0, x1, z1):
        self.x0, self.z0 = x0, z0
        self.W = int(math.ceil((x1 - x0) / RES))
        self.H = int(math.ceil((z1 - z0) / RES))

    def ij(self, x, z):
        return int((z - self.z0) / RES), int((x - self.x0) / RES)

    def janela(self, xa, za, xb, zb):
        """Fatias (linhas, colunas) dos pixels cujo centro está no retângulo, recortadas na grade."""
        j0 = max(0, int(math.floor((xa - self.x0) / RES)))
        j1 = min(self.W, int(math.ceil((xb - self.x0) / RES)) + 1)
        i0 = max(0, int(math.floor((za - self.z0) / RES)))
        i1 = min(self.H, int(math.ceil((zb - self.z0) / RES)) + 1)
        return i0, i1, j0, j1

    def xs(self, j0, j1):
        return self.x0 + (np.arange(j0, j1) + 0.5) * RES

    def zs(self, i0, i1):
        return self.z0 + (np.arange(i0, i1) + 0.5) * RES


def amostra(campo, g, x, z):
    """Interpolação bilinear de um campo da grade em (x, z) (arrays numpy)."""
    fx = (np.asarray(x) - g.x0) / RES - 0.5
    fz = (np.asarray(z) - g.z0) / RES - 0.5
    j = np.clip(np.floor(fx).astype(np.int64), 0, g.W - 2)
    i = np.clip(np.floor(fz).astype(np.int64), 0, g.H - 2)
    tx = np.clip(fx - j, 0, 1)
    tz = np.clip(fz - i, 0, 1)
    a = campo[i, j] * (1 - tx) + campo[i, j + 1] * tx
    b = campo[i + 1, j] * (1 - tx) + campo[i + 1, j + 1] * tx
    return a * (1 - tz) + b * tz


def pixel(campo, g, x, z):
    i = np.clip(((np.asarray(z) - g.z0) / RES).astype(np.int64), 0, g.H - 1)
    j = np.clip(((np.asarray(x) - g.x0) / RES).astype(np.int64), 0, g.W - 1)
    return campo[i, j]


# ====================================================================== asfalto
def rasterizar(rede, g):
    """f = min(distância ao eixo - meia largura) (negativo no asfalto) e o segmento mais próximo."""
    f = np.full((g.H, g.W), 1e6, dtype=np.float32)
    seg = np.full((g.H, g.W), -1, dtype=np.int32)
    S = rede.S
    for k in range(len(S)):
        x0, z0, x1, z1, hw = S[k, :5]
        m = hw + 12.0
        i0, i1, j0, j1 = g.janela(min(x0, x1) - m, min(z0, z1) - m, max(x0, x1) + m, max(z0, z1) + m)
        if i0 >= i1 or j0 >= j1:
            continue
        X = g.xs(j0, j1)[None, :]
        Z = g.zs(i0, i1)[:, None]
        dx, dz = x1 - x0, z1 - z0
        L2 = dx * dx + dz * dz or 1e-9
        t = np.clip(((X - x0) * dx + (Z - z0) * dz) / L2, 0, 1)
        d = (np.hypot(X - x0 - t * dx, Z - z0 - t * dz) - hw).astype(np.float32)
        sub, ss = f[i0:i1, j0:j1], seg[i0:i1, j0:j1]
        msk = d < sub
        sub[msk] = d[msk]
        ss[msk] = k
    return f, seg


def fechar_cantos(rede, g, f):
    """Campo do asfalto (positivo dentro) com os cantos arredondados perto dos nós e nas curvas."""
    a = -f
    pontos = [(no["x"], no["z"]) for no in rede.nos.values() if len(no["bracos"]) >= 2]
    for c, _n, P in rede.ruas:          # curvas fechadas dentro de uma mesma via
        for k in range(1, len(P) - 1):
            ax, az = P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]
            bx, bz = P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]
            la, lb = math.hypot(ax, az), math.hypot(bx, bz)
            if la > 1e-6 and lb > 1e-6 and (ax * bx + az * bz) / (la * lb) < 0.94:
                pontos.append(P[k])
    raio = 7.0 + 2 * R_CANTO + 6.0
    miolo = raio - 2 * R_CANTO - 1.0
    for x, z in pontos:
        i0, i1, j0, j1 = g.janela(x - raio, z - raio, x + raio, z + raio)
        if i1 - i0 < 4 or j1 - j0 < 4:
            continue
        D = f[i0:i1, j0:j1] <= R_CANTO
        if D.all() or not D.any():
            continue
        dist = ndimage.distance_transform_edt(D, sampling=RES)
        gcl = (dist - R_CANTO).astype(np.float32)
        # só o miolo da janela é confiável (a borda não enxerga o que está fora)
        X = g.xs(j0, j1)[None, :]
        Z = g.zs(i0, i1)[:, None]
        dentro = np.hypot(X - x, Z - z) < miolo
        sub = a[i0:i1, j0:j1]
        np.maximum(sub, np.where(dentro, gcl, -1e6), out=sub)
    return a


def canteiros_centrais(rede, g, a, cortes):
    """Tira do asfalto a ilha do meio das avenidas de CANTEIRO_CENTRAL (longe dos cruzamentos). Devolve a máscara das ilhas."""
    ilha = np.zeros((g.H, g.W), dtype=bool)
    for ri, (c, _n, P) in enumerate(rede.ruas):
        meia = CANTEIRO_CENTRAL.get(c)
        if not meia:
            continue
        L = sum(math.dist(p, q) for p, q in zip(P, P[1:]))
        s0, s1 = cortes.get((ri, 0), 6.0) + 1.5 + meia, L - cortes.get((ri, 1), 6.0) - 1.5 - meia
        if s1 - s0 < 12:
            continue
        n = max(2, int((s1 - s0) / 4))
        pts = [rede.ponto_ao_longo(ri, 0, s0 + (s1 - s0) * k / n)[:2] for k in range(n + 1)]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            m = meia + 2
            i0, i1, j0, j1 = g.janela(min(x0, x1) - m, min(z0, z1) - m, max(x0, x1) + m, max(z0, z1) + m)
            X, Z = g.xs(j0, j1)[None, :], g.zs(i0, i1)[:, None]
            dx, dz = x1 - x0, z1 - z0
            t = np.clip(((X - x0) * dx + (Z - z0) * dz) / (dx * dx + dz * dz), 0, 1)
            d = (np.hypot(X - x0 - t * dx, Z - z0 - t * dz) - meia).astype(np.float32)
            sub = a[i0:i1, j0:j1]
            np.minimum(sub, d, out=sub)
            ilha[i0:i1, j0:j1] |= d < 0.6
    return ilha


def distancia_ao_asfalto(asf, g, margem=48):
    """Distância (m) de cada pixel fora do asfalto até o asfalto, em blocos (até ~20 m é exata)."""
    F = np.zeros((g.H, g.W), dtype=np.float32)
    T = 1024
    for i in range(0, g.H, T):
        for j in range(0, g.W, T):
            a0, a1 = max(0, i - margem), min(g.H, i + T + margem)
            b0, b1 = max(0, j - margem), min(g.W, j + T + margem)
            bloco = ~asf[a0:a1, b0:b1]
            if not bloco.any():
                continue
            if bloco.all():
                F[i:i + T, j:j + T] = 99.0
                continue
            d = ndimage.distance_transform_edt(bloco, sampling=RES).astype(np.float32)
            F[i:i + T, j:j + T] = d[i - a0:i - a0 + min(T, g.H - i), j - b0:j - b0 + min(T, g.W - j)]
    return F


# ====================================================================== contornos (marching squares)
def contornos(a, g):
    """Contornos de a = 0 como polilinhas [(x, z), ...] orientadas com a > 0 (asfalto) à esquerda."""
    W = g.W
    pares = []
    T = 1024
    for ti in range(0, g.H - 1, T):
        for tj in range(0, g.W - 1, T):
            i1, j1 = min(g.H - 1, ti + T), min(g.W - 1, tj + T)
            A = a[ti:i1 + 1, tj:j1 + 1]
            v0, v1, v2, v3 = A[:-1, :-1], A[:-1, 1:], A[1:, 1:], A[1:, :-1]
            caso = (v0 > 0) * 1 + (v1 > 0) * 2 + (v2 > 0) * 4 + (v3 > 0) * 8
            ii, jj = np.nonzero((caso > 0) & (caso < 15))
            if not len(ii):
                continue
            cs = caso[ii, jj]
            centro = (v0[ii, jj] + v1[ii, jj] + v2[ii, jj] + v3[ii, jj]) > 0
            I, J = ii + ti, jj + tj
            top = 2 * (I.astype(np.int64) * W + J)
            right = 2 * (I.astype(np.int64) * W + J + 1) + 1
            bottom = 2 * ((I.astype(np.int64) + 1) * W + J)
            left = 2 * (I.astype(np.int64) * W + J) + 1
            E = {"t": top, "r": right, "b": bottom, "l": left}
            tabela = {1: [("t", "l")], 2: [("t", "r")], 3: [("l", "r")], 4: [("r", "b")], 6: [("t", "b")],
                      7: [("l", "b")], 8: [("l", "b")], 9: [("t", "b")], 11: [("r", "b")], 12: [("l", "r")],
                      13: [("t", "r")], 14: [("t", "l")]}
            for c, lst in tabela.items():
                sel = cs == c
                for e1, e2 in lst:
                    pares.append(np.stack([E[e1][sel], E[e2][sel]], axis=1))
            for c, dentro, fora in ((5, [("t", "r"), ("b", "l")], [("t", "l"), ("r", "b")]),
                                    (10, [("t", "l"), ("r", "b")], [("t", "r"), ("l", "b")])):
                for cond, lst in ((True, dentro), (False, fora)):
                    sel = (cs == c) & (centro == cond)
                    for e1, e2 in lst:
                        pares.append(np.stack([E[e1][sel], E[e2][sel]], axis=1))
    if not pares:
        return []
    P = np.concatenate(pares)
    # coordenadas de cada aresta cruzada
    ids = np.unique(P)
    horiz = (ids % 2) == 0
    cel = ids // 2
    i, j = cel // W, cel % W
    i2 = np.where(horiz, i, i + 1)
    j2 = np.where(horiz, j + 1, j)
    va, vb = a[i, j].astype(np.float64), a[np.minimum(i2, g.H - 1), np.minimum(j2, g.W - 1)].astype(np.float64)
    t = np.clip(va / np.where(va - vb == 0, 1e-9, va - vb), 0, 1)
    px = g.x0 + (j + 0.5 + np.where(horiz, t, 0)) * RES
    pz = g.z0 + (i + 0.5 + np.where(horiz, 0, t)) * RES
    # adjacência (cada ponto tem no máximo 2 vizinhos)
    pos = np.searchsorted(ids, P)
    n = len(ids)
    viz = np.full((n, 2), -1, dtype=np.int64)
    cnt = np.zeros(n, dtype=np.int64)
    for a_, b_ in pos.tolist():
        if cnt[a_] < 2:
            viz[a_, cnt[a_]] = b_
            cnt[a_] += 1
        if cnt[b_] < 2:
            viz[b_, cnt[b_]] = a_
            cnt[b_] += 1
    visto = np.zeros(n, dtype=bool)
    vizl = viz.tolist()
    cntl = cnt.tolist()
    pxl, pzl = px.tolist(), pz.tolist()
    linhas = []

    def andar(ini, prox):
        cadeia = [ini]
        visto[ini] = True
        ant, cur = ini, prox
        while cur >= 0 and not visto[cur]:
            visto[cur] = True
            cadeia.append(cur)
            v = vizl[cur]
            nxt = v[0] if v[0] != ant else v[1]
            if cntl[cur] < 2:
                nxt = -1
            ant, cur = cur, nxt
        fechada = cur == ini
        return cadeia, fechada

    # primeiro as abertas (começam numa ponta), depois as fechadas
    for k in range(n):
        if not visto[k] and cntl[k] == 1:
            cad, _ = andar(k, vizl[k][0])
            linhas.append(([(pxl[q], pzl[q]) for q in cad], False))
    for k in range(n):
        if not visto[k]:
            cad, fech = andar(k, vizl[k][0])
            pts = [(pxl[q], pzl[q]) for q in cad]
            if fech:
                pts.append(pts[0])
            linhas.append((pts, fech))
    # orientação: asfalto à esquerda
    saida = []
    for pts, fech in linhas:
        if len(pts) < 3:
            continue
        acc = 0
        for k in range(0, len(pts) - 1, max(1, len(pts) // 8)):
            (x0, z0), (x1, z1) = pts[k], pts[k + 1]
            L = math.hypot(x1 - x0, z1 - z0) or 1e-9
            # esquerda de quem anda (x leste, z sul): (dz, -dx)
            nx, nz = (z1 - z0) / L, -(x1 - x0) / L
            mx, mz = (x0 + x1) / 2, (z0 + z1) / 2
            acc += float(amostra(a, g, mx + nx * 0.35, mz + nz * 0.35)) - float(amostra(a, g, mx - nx * 0.35, mz - nz * 0.35))
        if acc < 0:
            pts = pts[::-1]
        saida.append((pts, fech))
    return saida


def rdp(pts, tol):
    """Ramer-Douglas-Peucker iterativo; devolve os índices mantidos."""
    n = len(pts)
    if n < 3:
        return list(range(n))
    P = np.asarray(pts)
    keep = np.zeros(n, dtype=bool)
    keep[0] = keep[-1] = True
    pilha = [(0, n - 1)]
    while pilha:
        a, b = pilha.pop()
        if b - a < 2:
            continue
        ax, az = P[a]
        bx, bz = P[b]
        dx, dz = bx - ax, bz - az
        L = math.hypot(dx, dz)
        seg = P[a + 1:b]
        if L < 1e-9:
            d = np.hypot(seg[:, 0] - ax, seg[:, 1] - az)
        else:
            d = np.abs(dx * (az - seg[:, 1]) - (ax - seg[:, 0]) * dz) / L
        k = int(np.argmax(d))
        if d[k] > tol:
            m = a + 1 + k
            keep[m] = True
            pilha.append((a, m))
            pilha.append((m, b))
    return np.nonzero(keep)[0].tolist()


# ====================================================================== ruído (bairros)
def ruido(seed, escala):
    """Ruído de valor suave em [0, 1] com células de `escala` m (bairros, renda, cores)."""
    rnd = random.Random(seed)
    tab = [rnd.random() for _ in range(4096)]

    def h(i, j):
        return tab[(i * 73856093 ^ j * 19349663) & 4095]

    def f(x, z):
        fx, fz = x / escala, z / escala
        i, j = math.floor(fx), math.floor(fz)
        tx, tz = fx - i, fz - j
        tx, tz = tx * tx * (3 - 2 * tx), tz * tz * (3 - 2 * tz)
        a = h(i, j) + (h(i + 1, j) - h(i, j)) * tx
        b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * tx
        return a + (b - a) * tz
    return f


# ====================================================================== meios-fios
def meios_fios(contorno, rede, g, seg, centro, ilha=None):
    """
    Polilinhas de meio-fio (só onde a calçada é de via urbana), simplificadas, com chaves por vértice
    (tipo da via ao lado e piso da calçada). Devolve [{pts, fechada, chaves: [(i, tipo, piso)]}].
    """
    cx, cz = centro
    ruido_piso = ruido(91, 260.0)
    saida = []
    for pts, fech in contorno:
        P = np.asarray(pts)
        n = len(P)
        d = np.diff(P, axis=0)
        L = np.hypot(d[:, 0], d[:, 1]) + 1e-9
        # normal à direita (lado da calçada) em cada vértice
        tx = np.concatenate([d[:, 0] / L, d[-1:, 0] / L[-1:]])
        tz = np.concatenate([d[:, 1] / L, d[-1:, 1] / L[-1:]])
        sx, sz = P[:, 0] - tz * 0.9, P[:, 1] + tx * 0.9
        k = pixel(seg, g, sx, sz)
        ok = k >= 0
        ri = np.where(ok, rede.seg_rua[np.maximum(k, 0)], 0)
        cls = np.where(ok, rede.seg_cls[np.maximum(k, 0)], 7)
        urb = ok & rede.urbana[ri] & (cls != 7) & (cls != 9)
        if ilha is not None:
            cls = np.where(pixel(ilha, g, sx, sz), 11, cls)
        # piso: português no centro, bloquete nas avenidas e em alguns bairros, concreto no resto
        r = np.hypot(P[:, 0] - cx, P[:, 1] - cz)
        nz = np.array([ruido_piso(x, z) for x, z in P[::8]]).repeat(8)[:n]
        piso = np.where(r < 330, PISO_PORTUGUES, np.where((cls <= 1) | (cls == 10) | (nz > 0.72), PISO_BLOQUETE, PISO_CONCRETO))
        # trechos urbanos contínuos
        i = 0
        while i < n:
            if not urb[i]:
                i += 1
                continue
            j = i
            while j + 1 < n and urb[j + 1]:
                j += 1
            seg_pts = P[i:j + 1]
            comp = float(np.sum(L[i:j])) if j > i else 0.0
            fechado = fech and i == 0 and j == n - 1
            if comp >= 6.0:
                cl, pi = cls[i:j + 1], piso[i:j + 1]
                # suaviza trocas rápidas (ruído nos cantos): moda numa janela de ~5 vértices
                chaves = [(0, int(cl[0]), int(pi[0]))]
                for q in range(1, len(cl)):
                    if (cl[q], pi[q]) != (chaves[-1][1], chaves[-1][2]):
                        if q < len(cl) - 3 and all((cl[q + e], pi[q + e]) == (cl[q], pi[q]) for e in (1, 2, 3)):
                            chaves.append((q, int(cl[q]), int(pi[q])))
                keep = set(rdp(seg_pts.tolist(), 0.04)) | {c[0] for c in chaves}
                idx = sorted(keep)
                remap = {o: q for q, o in enumerate(idx)}
                saida.append({
                    "pts": seg_pts[idx],
                    "fechada": bool(fechado),
                    "chaves": [(remap[c[0]], c[1], c[2]) for c in chaves],
                })
            i = j + 1
    return saida


# ====================================================================== cruzamentos
def cruzamentos(rede, centro, seed=7):
    """
    Faixas de pedestres, rampas, linhas de retenção (com PARE pintado), placas e semáforos, e o recuo da
    sinalização horizontal em cada ponta de via (as faixas do eixo param antes do cruzamento).
    """
    rnd = random.Random(seed)
    cx, cz = centro
    faixas, rampas, retencao, mob = [], [], [], []
    cortes = {}                                     # (rua, ponta) -> metros sem pintura a partir do nó
    for chave in sorted(rede.nos):
        no = rede.nos[chave]
        bracos = []
        for ri, ponta in no["bracos"]:
            c = rede.ruas[ri][0]
            ux, uz, L = rede.braco(ri, ponta)
            bracos.append({"ri": ri, "p": ponta, "ux": ux, "uz": uz, "L": L, "c": nivel(c), "hw": LARGURAS[c],
                           "urb": bool(rede.urbana[ri]), "ang": math.atan2(uz, ux)})
        if len(bracos) < 3:
            continue
        bracos.sort(key=lambda b: b["ang"])
        n = len(bracos)
        # distância (ao longo de cada braço) em que a curva do meio-fio termina
        for i, b in enumerate(bracos):
            s = b["hw"] * 0.5
            for j in ((i - 1) % n, (i + 1) % n):
                o = bracos[j]
                cosa = max(-1.0, min(1.0, b["ux"] * o["ux"] + b["uz"] * o["uz"]))
                alfa = math.acos(cosa)
                if alfa > math.radians(150) or alfa < math.radians(12):
                    continue
                c = (o["hw"] + b["hw"] * math.cos(alfa)) / math.sin(alfa)
                s = max(s, c + R_CANTO / math.tan(alfa / 2))
            b["s"] = min(s, 40.0)
        x, z = no["x"], no["z"]
        r = math.hypot(x - cx, z - cz)
        urb = [b for b in bracos if b["urb"] and b["c"] <= 4]
        if not urb:
            for b in bracos:
                cortes[(b["ri"], b["p"])] = b["s"]
            continue
        cmin = min(b["c"] for b in bracos)
        principais = [b for b in bracos if b["c"] <= 2]
        semaforo = len(principais) >= 2 and len(urb) >= 3 and sum(b["c"] <= 1 for b in bracos) >= 1 and r < 2600
        anel = {i for i, b in enumerate(bracos) if b["ri"] in ANEIS}
        semaforo = semaforo and not anel
        com_faixa = r < 650 or cmin <= 1 or semaforo or rnd.random() < 0.22
        # braço "preferencial" entre vias do mesmo tipo: o par mais alinhado segue sem parar
        alinhado = set()
        if not semaforo:
            melhor, par = 2.0, None
            for i in range(n):
                for j in range(i + 1, n):
                    d = bracos[i]["ux"] * bracos[j]["ux"] + bracos[i]["uz"] * bracos[j]["uz"]
                    if d < melhor and bracos[i]["c"] == cmin and bracos[j]["c"] == cmin:
                        melhor, par = d, (i, j)
            if par and melhor < -0.8:
                alinhado = {par[0], par[1]}
        if anel:                                        # rotatória: quem está no anel tem a preferência
            alinhado, com_faixa = anel, r < 1500
        for i, b in enumerate(bracos):
            hw = b["hw"]
            sc = b["s"] + 2.3                          # centro da faixa de pedestres
            corte = b["s"]
            pode = b["urb"] and b["c"] <= 4 and b["L"] > sc + 9
            if pode and com_faixa and i not in anel:
                px, pz, dx, dz = rede.ponto_ao_longo(b["ri"], b["p"], sc)
                faixas.append((px, pz, math.atan2(dz, dx), hw, 3.0))
                for lado in (-1, 1):
                    rampas.append((px - dz * lado * hw, pz + dx * lado * hw))
                corte = sc + 1.6
            parar = pode and not semaforo and (b["c"] > cmin or (i not in alinhado and len(alinhado) == 2)) and b["c"] >= 2
            if anel:
                parar, pode = pode and i not in anel, pode and i not in anel
            if (parar or semaforo) and pode:
                sl = (sc + 2.6) if com_faixa else (b["s"] + 1.2)
                px, pz, dx, dz = rede.ponto_ao_longo(b["ri"], b["p"], sl)
                # quem chega anda no sentido (-dx, -dz); a direita dele (x leste, z sul) é (dz, -dx)
                mx, mz = dz, -dx
                retencao.append((px + mx * hw / 2, pz + mz * hw / 2, math.atan2(dz, dx), hw / 2, 1 if parar else 0))
                corte = max(corte, sl + 0.5)
                # poste na esquina da direita, junto à linha de retenção
                qx, qz = px + mx * (hw + 0.55), pz + mz * (hw + 0.55)
                face = math.atan2(dx, dz)               # rumo para onde a placa olha (para quem chega)
                if semaforo:
                    grupo = 0 if abs(dx) >= abs(dz) else 1
                    mob.append((1, qx, qz, face, grupo))
                else:
                    mob.append((2, qx, qz, face, 0))
            cortes[(b["ri"], b["p"])] = corte
    return faixas, rampas, retencao, mob, cortes


def assentar_postes(mob, F, SW, g, raio=12.0):
    """
    Postes de placa e de semáforo dos cruzamentos sempre na calçada. A esquina é calculada pela via que
    chega (meia largura + 0,55 m), mas nas avenidas de pista dupla (duas vias paralelas encostadas) esse
    ponto cai em cima da outra pista. Cada poste fora da calçada vai para o ponto de calçada mais próximo
    (0,35 m para dentro do meio-fio e 0,25 m antes do fim da calçada); sem calçada num raio de 12 m, sai.
    """
    saida, movidos, n = [], 0, int(raio / RES)
    for t, x, z, a, var in mob:
        f, sw = float(pixel(F, g, x, z)), float(pixel(SW, g, x, z))
        if 0.35 <= f <= max(0.5, sw - 0.25):
            saida.append((t, x, z, a, var))
            continue
        i, j = int((z - g.z0) / RES), int((x - g.x0) / RES)
        i0, i1, j0, j1 = max(0, i - n), min(g.H, i + n + 1), max(0, j - n), min(g.W, j + n + 1)
        Fw, Sw = F[i0:i1, j0:j1], SW[i0:i1, j0:j1]
        ok = (Fw >= 0.35) & (Fw <= np.maximum(0.5, Sw - 0.25))
        if not ok.any():
            continue
        ii, jj = np.nonzero(ok)
        zz, xx = g.z0 + (ii + i0 + 0.5) * RES, g.x0 + (jj + j0 + 0.5) * RES
        k = int(np.argmin((xx - x) ** 2 + (zz - z) ** 2))
        saida.append((t, float(xx[k]), float(zz[k]), a, var))
        movidos += 1
    return saida, movidos


# ====================================================================== quadras
def quadras(F, SW, g, livre_px):
    """Rótulos das quadras: regiões além da calçada (F > largura da calçada)."""
    miolo = (F > SW + 0.05) & livre_px
    rot, n = ndimage.label(miolo)
    return rot, n


def contorno_mascara(m, g, i0, j0, tol=0.35):
    """Contorno externo de uma máscara (recorte da grade a partir de i0, j0) como polígono [(x, z)]."""
    sub = np.pad(m.astype(np.float32), 1) - 0.5
    gg = Grade.__new__(Grade)
    gg.x0, gg.z0 = g.x0 + (j0 - 1) * RES, g.z0 + (i0 - 1) * RES
    gg.H, gg.W = sub.shape
    linhas = contornos(sub, gg)
    if not linhas:
        return None
    pts, _ = max(linhas, key=lambda l: len(l[0]))
    idx = rdp(pts, tol)
    return [pts[k] for k in idx]


# ====================================================================== lotes e programa das construções
CASA, SOBRADO, CASA_SIMPLES, COMERCIO, MISTO, PREDIO, TORRE, COMERCIAL, GALPAO, MERCADO, VAGO, ESTACIONAMENTO = range(12)
# só em Itaverá: oficina, concessionária, centro logístico com docas, indústria, prédio em obras, pátio de contêineres
OFICINA, CONCESSIONARIA, LOGISTICO, INDUSTRIA, OBRA, PATIO = range(12, 18)
NOMES_TIPO = ["casa", "sobrado", "casa simples", "comércio", "misto", "prédio", "torre", "comercial",
              "galpão", "mercado", "terreno vago", "estacionamento",
              "oficina", "concessionária", "centro logístico", "indústria", "obra", "pátio"]

ZONAS = {
    "centro": {COMERCIO: 38, MISTO: 28, PREDIO: 10, COMERCIAL: 4, TORRE: 2.5, ESTACIONAMENTO: 4, SOBRADO: 7, CASA: 6},
    "avenida": {COMERCIO: 28, MISTO: 15, GALPAO: 9, MERCADO: 3, PREDIO: 8, COMERCIAL: 4, TORRE: 2, CASA: 14,
                SOBRADO: 8, VAGO: 5, ESTACIONAMENTO: 2},
    "bairro": {CASA: 43, SOBRADO: 22, CASA_SIMPLES: 8, PREDIO: 6, TORRE: 1, COMERCIO: 7, MISTO: 4, VAGO: 6, GALPAO: 2},
    "periferia": {CASA: 44, CASA_SIMPLES: 23, SOBRADO: 8, VAGO: 13, GALPAO: 4, COMERCIO: 5, PREDIO: 2, MISTO: 1},
}

# frente (m), profundidade desejada (m), recuo frontal (m), andares
DIM = {
    CASA: ((9, 12), (22, 30), (3, 5), (1, 1)),
    SOBRADO: ((8, 12), (22, 30), (3, 5), (2, 2)),
    CASA_SIMPLES: ((7, 10), (18, 25), (0, 3), (1, 2)),
    COMERCIO: ((8, 14), (14, 24), (0, 0), (1, 2)),
    MISTO: ((8, 13), (16, 24), (0, 0), (2, 3)),
    PREDIO: ((16, 24), (22, 32), (4, 6), (3, 5)),
    TORRE: ((22, 30), (26, 36), (6, 9), (6, 10)),
    COMERCIAL: ((16, 26), (18, 30), (0, 2), (3, 6)),
    GALPAO: ((14, 24), (24, 38), (0, 4), (1, 1)),
    MERCADO: ((30, 44), (34, 46), (13, 16), (1, 1)),
    VAGO: ((9, 12), (20, 28), (0, 0), (0, 0)),
    ESTACIONAMENTO: ((18, 30), (20, 30), (0, 0), (0, 0)),
    OFICINA: ((16, 24), (24, 34), (6, 9), (1, 1)),
    CONCESSIONARIA: ((30, 44), (32, 44), (10, 14), (1, 1)),
    LOGISTICO: ((46, 72), (52, 74), (20, 24), (1, 1)),
    INDUSTRIA: ((36, 58), (44, 66), (8, 12), (1, 1)),
    OBRA: ((18, 26), (24, 32), (4, 6), (4, 9)),
    PATIO: ((34, 52), (40, 60), (0, 0), (0, 0)),
}
COM_GARAGEM = {CASA: 0.7, SOBRADO: 0.8, CASA_SIMPLES: 0.3, PREDIO: 1.0, TORRE: 1.0, GALPAO: 1.0, MERCADO: 1.0,
               ESTACIONAMENTO: 1.0, COMERCIAL: 0.6, OFICINA: 1.0, CONCESSIONARIA: 1.0, LOGISTICO: 1.0, INDUSTRIA: 1.0, OBRA: 1.0, PATIO: 1.0}


def sortear(rnd, tabela):
    tot = sum(tabela.values())
    x = rnd.random() * tot
    for k, p in tabela.items():
        x -= p
        if x <= 0:
            return k
    return next(iter(tabela))


class Polilinha:
    """Acesso por comprimento de arco a uma polilinha de meio-fio (asfalto à esquerda)."""

    def __init__(self, pts, chaves):
        self.P = np.asarray(pts, dtype=np.float64)
        d = np.diff(self.P, axis=0)
        self.L = np.hypot(d[:, 0], d[:, 1])
        self.acc = np.concatenate([[0.0], np.cumsum(self.L)])
        self.total = float(self.acc[-1])
        n = len(self.P)
        self.cls = np.zeros(n, dtype=np.int32)
        self.piso = np.zeros(n, dtype=np.int32)
        for q, (i, c, p) in enumerate(chaves):
            fim = chaves[q + 1][0] if q + 1 < len(chaves) else n
            self.cls[i:fim] = c
            self.piso[i:fim] = p
        # curvatura: ângulo de giro em cada vértice
        tx, tz = d[:, 0] / (self.L + 1e-9), d[:, 1] / (self.L + 1e-9)
        giro = np.zeros(n)
        if n > 2:
            cr = tx[:-1] * tz[1:] - tz[:-1] * tx[1:]
            dt = tx[:-1] * tx[1:] + tz[:-1] * tz[1:]
            giro[1:-1] = np.abs(np.arctan2(cr, dt))
        self.giro = giro

    def ponto(self, s):
        s = min(max(s, 0.0), self.total)
        k = int(np.searchsorted(self.acc, s, side="right") - 1)
        k = min(max(k, 0), len(self.L) - 1)
        t = (s - self.acc[k]) / (self.L[k] or 1e-9)
        a, b = self.P[k], self.P[k + 1]
        dx, dz = (b - a) / (self.L[k] or 1e-9)
        return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, dx, dz, k

    def classe(self, s):
        return int(self.cls[self.ponto(s)[4]])

    def curva_perto(self, s, raio):
        """Soma dos giros (rad) dos vértices a menos de `raio` m de s (esquinas)."""
        a, b = np.searchsorted(self.acc, s - raio), np.searchsorted(self.acc, s + raio)
        return float(self.giro[a:b].sum())

    def reto(self, s0, s1, tol=0.45):
        """O trecho [s0, s1] é praticamente reto? (desvio máximo da corda)"""
        x0, z0, *_ = self.ponto(s0)
        x1, z1, *_ = self.ponto(s1)
        dx, dz = x1 - x0, z1 - z0
        L = math.hypot(dx, dz)
        if L < 0.6 * (s1 - s0):
            return False
        a, b = np.searchsorted(self.acc, s0), np.searchsorted(self.acc, s1)
        if b <= a:
            return True
        seg = self.P[a:b]
        dev = np.abs(dx * (z0 - seg[:, 1]) - (x0 - seg[:, 0]) * dz) / (L or 1e-9)
        return float(dev.max()) < tol


class Ocupacao:
    """Teste e marcação de retângulos girados na grade (lotes, praças)."""

    def __init__(self, g, F, SW, livre_px):
        self.g, self.F, self.SW, self.livre = g, F, SW, livre_px
        self.ocup = np.zeros((g.H, g.W), dtype=bool)

    def _mascara(self, cx, cz, a, w, d, enc=0.0):
        c, s = math.cos(a), math.sin(a)
        r = math.hypot(w, d) / 2 + RES
        i0, i1, j0, j1 = self.g.janela(cx - r, cz - r, cx + r, cz + r)
        if i0 >= i1 or j0 >= j1:
            return None
        X = self.g.xs(j0, j1)[None, :] - cx
        Z = self.g.zs(i0, i1)[:, None] - cz
        u = X * c + Z * s
        v = -X * s + Z * c
        m = (np.abs(u) <= w / 2 - enc) & (np.abs(v) <= d / 2 - enc)
        return (i0, i1, j0, j1), m

    def cabe(self, cx, cz, a, w, d, folga_calcada=0.05):
        r = self._mascara(cx, cz, a, w, d, enc=0.3)
        if r is None:
            return False
        (i0, i1, j0, j1), m = r
        if not m.any():
            return False
        if self.ocup[i0:i1, j0:j1][m].any():
            return False
        if not self.livre[i0:i1, j0:j1][m].all():
            return False
        Fm, Sm = self.F[i0:i1, j0:j1][m], self.SW[i0:i1, j0:j1][m]
        return bool((Fm > Sm + folga_calcada).all())

    def marcar(self, cx, cz, a, w, d):
        r = self._mascara(cx, cz, a, w, d)
        if r is not None:
            (i0, i1, j0, j1), m = r
            self.ocup[i0:i1, j0:j1] |= m


def lotear(curbs, ocupacao, centro, rnd, renda_fn, zona_fn=None, primeiro=None):
    """
    Lotes ao longo dos meios-fios (frente para a rua), com o programa de cada um. `primeiro(x, z, c)` (opcional): as frentes
    que escolhem lugar antes das outras (ex.: a orla da Enseada, onde as ruas laterais tomariam o fundo dos prédios).
    """
    cx, cz = centro
    lotes, rebaixos = [], []
    ordem = sorted(range(len(curbs)), key=lambda q: int(curbs[q].cls.min()) if len(curbs[q].cls) else 9)
    for q, vez in [(q, v) for v in ((True, False) if primeiro else (None,)) for q in ordem]:
        pl = curbs[q]
        if pl.total < 8 or pl.cls.min() == 11:
            continue
        s = rnd.uniform(0.5, 3.0)
        while s < pl.total - 6:
            x, z, dx, dz, _k = pl.ponto(s)
            c = pl.classe(s)
            if primeiro and bool(primeiro(x, z, c)) != vez:
                s += 1.0
                continue
            sw = CALCADAS[c]
            r = math.hypot(x - cx, z - cz)
            renda = renda_fn(x, z)
            esquina = pl.curva_perto(s, 16) > 0.7 or pl.curva_perto(s + 10, 14) > 0.7
            zona = zona_fn(x, z, c) if zona_fn else (
                "centro" if r < 380 else "avenida" if c <= 1 else "bairro" if r < 1150 else "periferia")
            tab = dict(ZONAS[zona])
            if esquina and zona in ("bairro", "periferia"):
                tab[COMERCIO] = tab.get(COMERCIO, 0) + 30
                tab[MISTO] = tab.get(MISTO, 0) + 8
            if renda > 0.62:
                tab[SOBRADO] = tab.get(SOBRADO, 0) * 1.6
                tab[PREDIO] = tab.get(PREDIO, 0) * 1.5
                tab[TORRE] = tab.get(TORRE, 0) * 1.6
                tab[CASA_SIMPLES] = tab.get(CASA_SIMPLES, 0) * 0.3
                tab[VAGO] = tab.get(VAGO, 0) * 0.5
            elif renda < 0.35:
                tab[CASA_SIMPLES] = tab.get(CASA_SIMPLES, 0) * 1.7 + 4
                tab[VAGO] = tab.get(VAGO, 0) * 1.4
                tab[TORRE] = 0
                tab[SOBRADO] = tab.get(SOBRADO, 0) * 0.6
            tipo = sortear(rnd, tab)
            (w0, w1), (d0, d1), (r0, r1), (a0, a1) = DIM[tipo]
            w = rnd.uniform(w0, w1)
            if s + w > pl.total - 0.5 or not pl.reto(s, s + w):
                s += 1.5
                continue
            xa, za, *_ = pl.ponto(s)
            xb, zb, *_ = pl.ponto(s + w)
            ux, uz = (xb - xa) / (math.dist((xa, za), (xb, zb)) or 1), (zb - za) / (math.dist((xa, za), (xb, zb)) or 1)
            vx, vz = -uz, ux                              # direita de quem anda no meio-fio: para dentro da quadra
            frente = sw + 0.12
            mx, mz = (xa + xb) / 2 + vx * frente, (za + zb) / 2 + vz * frente
            ang = math.atan2(uz, ux)
            colocado = False
            dalvo = rnd.uniform(d0, d1)
            for d in (dalvo, dalvo * 0.8, dalvo * 0.62, max(d0 * 0.55, 9.0)):
                if tipo in (TORRE, MERCADO, PREDIO, COMERCIAL, OFICINA, CONCESSIONARIA, LOGISTICO, INDUSTRIA, OBRA, PATIO) and d < d0 * 0.75:
                    break
                ccx, ccz = mx + vx * d / 2, mz + vz * d / 2
                if ocupacao.cabe(ccx, ccz, ang, w, d):
                    ocupacao.marcar(ccx, ccz, ang, w, d)
                    recuo = rnd.uniform(r0, r1) if r1 > 0 else 0.0
                    if tipo == MERCADO or tipo in (CONCESSIONARIA, LOGISTICO):
                        recuo = min(recuo, d * 0.4)
                    andares = rnd.randint(a0, a1) if a1 else 0
                    if tipo == TORRE and r < 600:
                        andares = rnd.randint(8, 12)
                    if tipo in (CASA, SOBRADO, PREDIO) and d < 15:
                        recuo = min(recuo, 2.0)
                    gu = 0
                    if rnd.random() < COM_GARAGEM.get(tipo, 0):
                        if tipo in (CASA, SOBRADO, CASA_SIMPLES):
                            gu = (w / 2 - 1.9) * (1 if rnd.random() < 0.5 else -1)
                        elif tipo in (MERCADO, ESTACIONAMENTO, CONCESSIONARIA, OFICINA, LOGISTICO, PATIO):
                            gu = 0.01
                        else:
                            gu = (w / 2 - 2.4) * (1 if rnd.random() < 0.5 else -1)
                        meia = 1.6 if tipo in (CASA, SOBRADO, CASA_SIMPLES) else 7.0 if tipo in (LOGISTICO, PATIO) else 2.6 if tipo not in (MERCADO, ESTACIONAMENTO, CONCESSIONARIA, OFICINA) else 3.6
                        gx, gz = (xa + xb) / 2 + ux * gu, (za + zb) / 2 + uz * gu
                        rebaixos.append((gx, gz, meia, 0.3, 0.9))
                    lotes.append({
                        "x": ccx, "z": ccz, "a": ang, "w": w, "d": d, "tipo": tipo, "andares": andares,
                        "recuo": recuo, "seed": rnd.randrange(65536), "renda": renda, "gu": gu, "zona": zona,
                        "esquina": esquina, "s": s, "curb": q,
                    })
                    colocado = True
                    break
            s += w if colocado else 2.0
    return lotes, rebaixos


# ====================================================================== praças e canteiros
def pracas_e_canteiros(rot, n, g, ocupacao, centro, rnd, max_raio=2300, espaco=430, ilha=None):
    cx, cz = centro
    areas, caminhos, rodas = [], [], []
    if n == 0:
        return areas, caminhos, rodas, []
    objs = ndimage.find_objects(rot)
    tam = np.bincount(rot.ravel(), minlength=n + 1) * RES * RES
    escolhidas = []
    candidatas = []
    for lab in range(1, n + 1):
        sl = objs[lab - 1]
        if sl is None:
            continue
        area = tam[lab]
        i0, i1, j0, j1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
        if i0 == 0 or j0 == 0 or i1 >= g.H or j1 >= g.W:
            continue                           # encosta na borda da grade: zona rural
        if area < 25:
            continue
        m = rot[i0:i1, j0:j1] == lab
        ii, jj = np.nonzero(m)
        mx = g.x0 + (jj.mean() + j0 + 0.5) * RES
        mz = g.z0 + (ii.mean() + i0 + 0.5) * RES
        r = math.hypot(mx - cx, mz - cz)
        if area < 700 or (ilha is not None and ilha[i0:i1, j0:j1][m].all()):
            candidatas.append(("canteiro", lab, area, mx, mz, (i0, i1, j0, j1), m))
        elif 1200 <= area <= 12000 and r < max_raio:
            candidatas.append(("praca", lab, area, mx, mz, (i0, i1, j0, j1), m))
    # praças: as mais centrais primeiro, espaçadas
    pr = sorted([c for c in candidatas if c[0] == "praca"], key=lambda c: math.hypot(c[3] - cx, c[4] - cz) + rnd.random() * 250)
    for c in pr:
        if all(math.hypot(c[3] - e[3], c[4] - e[4]) > espaco for e in escolhidas):
            escolhidas.append(c)
    saida_pracas = []
    for tipo, lab, area, mx, mz, (i0, i1, j0, j1), m in [c for c in candidatas if c[0] == "canteiro"] + escolhidas:
        poli = contorno_mascara(m, g, i0, j0, 0.3 if tipo == "praca" else 0.2)
        if not poli or len(poli) < 4:
            continue
        ocupacao.ocup[i0:i1, j0:j1] |= m
        areas.append((0 if tipo == "praca" else 1, poli))
        if tipo != "praca":
            continue
        # eixos principais da praça (PCA dos pixels): dois caminhos cruzados e o centro
        ii, jj = np.nonzero(m)
        X = g.x0 + (jj + j0 + 0.5) * RES - mx
        Z = g.z0 + (ii + i0 + 0.5) * RES - mz
        cov = np.cov(np.stack([X, Z]))
        w_, v_ = np.linalg.eigh(cov)
        for e in range(2):
            ax, az = v_[0, e], v_[1, e]
            proj = X * ax + Z * az
            lo, hi = float(proj.min()), float(proj.max())
            meio = (lo + hi) / 2
            caminhos.append((mx + ax * meio, mz + az * meio, math.atan2(az, ax), (hi - lo) / 2 + 0.3, 1.4))
        raio = 5.5 if area > 2500 else 3.5
        rodas.append((mx, mz, raio, 1 if area > 3800 and rnd.random() < 0.7 else 0))
        saida_pracas.append({"x": mx, "z": mz, "m": m, "box": (i0, i1, j0, j1), "area": area, "raio": raio})
    return areas, caminhos, rodas, saida_pracas


# ====================================================================== vegetação e mobiliário
ARV_REDONDA, ARV_IPE_AMARELO, ARV_IPE_ROSA, ARV_PALMEIRA, ARV_PINHEIRO, ARV_ARBUSTO, ARV_COQUEIRO, ARV_SIBIPIRUNA, ARV_IPE_ROXO = range(9)
CANTEIRO = 16                                   # bit: árvore de calçada (com canteiro quadrado)

POSTE, SEMAFORO, PARE, PLACA, PONTO_ONIBUS, BANCO, LIXEIRA, ARMARIO, HIDRANTE, ORELHAO, BANCA, CORETO, CHAFARIZ = range(13)
PLACA_40, PLACA_60, PLACA_PROIBIDO, PLACA_PEDESTRE, PLACA_ONIBUS, PLACA_PREFERENCIA = range(6)


def especie_rua(rnd, zona, c, litoral=False):
    if litoral and rnd.random() < 0.45:
        return ARV_COQUEIRO
    if c <= 1 and rnd.random() < 0.25:
        return ARV_PALMEIRA
    x = rnd.random()
    if x < 0.5:
        return ARV_REDONDA
    if x < 0.62:
        return ARV_IPE_AMARELO
    if x < 0.7:
        return ARV_IPE_ROSA
    if x < 0.75:
        return ARV_IPE_ROXO
    return ARV_SIBIPIRUNA


def mobiliar(curbs, lotes, rebaixos_rampa, rede, g, seg, pracas, caminhos, rodas, centro, rnd, litoral=False):
    cx, cz = centro
    arv, mob = [], []
    # pontos a evitar ao longo das calçadas: rampas, portões de garagem
    evitar = list(rebaixos_rampa)
    from scipy.spatial import cKDTree
    garagens = []
    for L in lotes:
        if L["gu"]:
            c, s = math.cos(L["a"]), math.sin(L["a"])
            fx = L["x"] - (-s) * L["d"] / 2 + c * L["gu"]
            fz = L["z"] - c * L["d"] / 2 + s * L["gu"]
            garagens.append((fx, fz))
    arvore_evitar = cKDTree(np.array(evitar + garagens)) if (evitar or garagens) else None
    cadeia = 0
    celula_onibus, celula_placa = set(), set()
    for q, pl in enumerate(curbs):
        if pl.total < 6 or pl.cls.min() == 11:
            continue
        # lado dos postes: nas vias locais só de um lado (pela orientação do meio-fio em relação à via)
        x, z, dx, dz, _ = pl.ponto(min(3.0, pl.total / 2))
        k = int(pixel(seg, g, x - dz * 1.0, z + dx * 1.0))
        mesmo = True
        if k >= 0:
            S = rede.S[k]
            mesmo = (S[2] - S[0]) * dx + (S[3] - S[1]) * dz >= 0
        postes = []
        c0 = min(nivel(int(q)) for q in set(pl.cls.tolist()))
        lado_postes = c0 <= 2 or mesmo
        passo = 31.0 if c0 <= 2 else 36.0
        s = rnd.uniform(4, passo)
        ultimo = -1e9
        while s < pl.total - 2 and lado_postes:
            x, z, dx, dz, _ = pl.ponto(s)
            if arvore_evitar is not None and arvore_evitar.query([x, z])[0] < 3.0:
                s += 2.5
                continue
            c = pl.classe(s)
            off = 0.42
            px, pz = x - dz * off, z + dx * off
            if s - ultimo > 48:
                cadeia += 1
            ultimo = s
            postes.append((px, pz))
            mob.append((POSTE, px, pz, math.atan2(dz, -dx), cadeia * 2 + 1))
            s += passo * rnd.uniform(0.9, 1.1)
        # árvores de calçada
        s = rnd.uniform(2, 8)
        while s < pl.total - 2:
            x, z, dx, dz, _ = pl.ponto(s)
            c = pl.classe(s)
            sw = CALCADAS[c]
            c = nivel(c)
            r = math.hypot(x - cx, z - cz)
            zona = "centro" if r < 380 else "avenida" if c <= 1 else "bairro" if r < 1150 else "periferia"
            passo = {"centro": 10.0, "avenida": 12.0, "bairro": 11.0, "periferia": 16.0}[zona]
            prob = {"centro": 0.55, "avenida": 0.7, "bairro": 0.55, "periferia": 0.35}[zona]
            if sw >= 2.4 and rnd.random() < prob and pl.curva_perto(s, 7) < 0.4:
                px, pz = x - dz * 0.85, z + dx * 0.85
                perto = arvore_evitar is not None and arvore_evitar.query([px, pz])[0] < 3.2
                if not perto and all(math.hypot(px - a, pz - b) > 3.0 for a, b in postes[-6:]):
                    arv.append((px, pz, rnd.uniform(0.75, 1.15), especie_rua(rnd, zona, c, litoral) | CANTEIRO))
            s += passo * rnd.uniform(0.85, 1.2)
        # ponto de ônibus, placas, hidrantes, lixeiras e orelhões
        s = rnd.uniform(10, 40)
        while s < pl.total - 10:
            x, z, dx, dz, _ = pl.ponto(s)
            c = pl.classe(s)
            sw = CALCADAS[c]
            c = nivel(c)
            r = math.hypot(x - cx, z - cz)
            livre = arvore_evitar is None or arvore_evitar.query([x, z])[0] > 4.0
            if livre and c <= 2 and sw >= 3.0 and pl.curva_perto(s, 22) < 0.25 and pl.reto(s - 5, s + 5):
                cel = (int(x // 340), int(z // 340))
                if cel not in celula_onibus:
                    celula_onibus.add(cel)
                    mob.append((PONTO_ONIBUS, x - dz * (sw - 1.05), z + dx * (sw - 1.05), math.atan2(dz, -dx), 0))
                    xx, zz, *_ = pl.ponto(s + 3.2)
                    mob.append((PLACA, xx - dz * 0.4, zz + dx * 0.4, math.atan2(dz, -dx), PLACA_ONIBUS))
                    s += 30
                    continue
            if livre and c <= 1 and pl.curva_perto(s, 15) < 0.3:
                cel = (int(x // 420), int(z // 420), q)
                if cel not in celula_placa:
                    celula_placa.add(cel)
                    var = PLACA_60 if c == 0 and r > 900 else PLACA_40 if rnd.random() < 0.7 else PLACA_PROIBIDO
                    mob.append((PLACA, x - dz * 0.4, z + dx * 0.4, math.atan2(-dx, -dz), var))
            if livre and rnd.random() < 0.08:
                mob.append((HIDRANTE, x - dz * 0.35, z + dx * 0.35, math.atan2(dz, -dx), 0))
            elif livre and rnd.random() < 0.06 and sw >= 2.4:
                mob.append((ARMARIO, x - dz * (sw - 0.45), z + dx * (sw - 0.45), math.atan2(dz, -dx), 0))
            elif livre and r < 700 and rnd.random() < 0.18:
                mob.append((LIXEIRA, x - dz * 0.55, z + dx * 0.55, math.atan2(dz, -dx), 0))
            elif livre and r < 520 and rnd.random() < 0.05 and sw >= 2.8:
                mob.append((ORELHAO, x - dz * (sw * 0.6), z + dx * (sw * 0.6), math.atan2(dz, -dx), 0))
            s += rnd.uniform(14, 28)
    # praças: árvores fora dos caminhos e do centro, bancos e postes ao longo dos caminhos
    for P in pracas:
        i0, i1, j0, j1 = P["box"]
        m = P["m"]
        meus = [c for c in caminhos if math.hypot(c[0] - P["x"], c[1] - P["z"]) < 120]

        def no_caminho(x, z, folga):
            for (px, pz, a, hl, hw) in meus:
                u = (x - px) * math.cos(a) + (z - pz) * math.sin(a)
                v = -(x - px) * math.sin(a) + (z - pz) * math.cos(a)
                if abs(u) < hl + folga and abs(v) < hw + folga:
                    return True
            return math.hypot(x - P["x"], z - P["z"]) < P["raio"] + folga
        passo = 6.5
        for zz in np.arange(g.z0 + i0 * RES, g.z0 + i1 * RES, passo):
            for xx in np.arange(g.x0 + j0 * RES, g.x0 + j1 * RES, passo):
                x, z = xx + rnd.uniform(-2, 2), zz + rnd.uniform(-2, 2)
                ii, jj = int((z - g.z0) / RES) - i0, int((x - g.x0) / RES) - j0
                if not (0 <= ii < m.shape[0] and 0 <= jj < m.shape[1]) or not m[ii, jj]:
                    continue
                if no_caminho(x, z, 2.2) or rnd.random() < 0.25:
                    continue
                # longe da borda (calçada da praça)
                bi0, bi1 = max(0, ii - 3), min(m.shape[0], ii + 4)
                bj0, bj1 = max(0, jj - 3), min(m.shape[1], jj + 4)
                if not m[bi0:bi1, bj0:bj1].all():
                    continue
                x_ = rnd.random()
                esp = (ARV_IPE_AMARELO if x_ < 0.2 else ARV_IPE_ROSA if x_ < 0.3 else ARV_PALMEIRA if x_ < 0.42
                       else ARV_SIBIPIRUNA if x_ < 0.55 else ARV_ARBUSTO if x_ < 0.68 else ARV_REDONDA)
                if litoral and rnd.random() < 0.4:
                    esp = ARV_COQUEIRO
                arv.append((x, z, rnd.uniform(0.8, 1.3), esp))
        for (px, pz, a, hl, hw) in meus:
            ca, sa = math.cos(a), math.sin(a)
            t = -hl + 5
            while t < hl - 4:
                for lado in (-1, 1):
                    if abs(t) < P["raio"] + 2:
                        continue
                    bx, bz = px + ca * t - sa * lado * (hw + 0.7), pz + sa * t + ca * lado * (hw + 0.7)
                    ii, jj = int((bz - g.z0) / RES) - i0, int((bx - g.x0) / RES) - j0
                    if 0 <= ii < m.shape[0] and 0 <= jj < m.shape[1] and m[ii, jj]:
                        mob.append((BANCO, bx, bz, math.atan2(sa * lado, -ca * lado), 0))   # rumo: de frente para o caminho
                lx, lz = px + ca * (t + 4), pz + sa * (t + 4)
                ii, jj = int((lz - g.z0) / RES) - i0, int((lx - g.x0) / RES) - j0
                if 0 <= ii < m.shape[0] and 0 <= jj < m.shape[1] and m[ii, jj] and abs(t + 4) > P["raio"] + 1:
                    mob.append((POSTE, lx + -sa * (hw + 0.4), lz + ca * (hw + 0.4), math.atan2(sa, -ca), 0))
                    mob.append((LIXEIRA, lx + sa * (hw + 0.5), lz - ca * (hw + 0.5), math.atan2(-sa, ca), 0))
                t += 9.5
    for (x, z, raio, tipo) in rodas:
        mob.append((CORETO if tipo else CHAFARIZ, x, z, 0.0, 0))
        r = math.hypot(x - cx, z - cz)
        if r < 900 and rnd.random() < 0.6:
            mob.append((BANCA, x + raio + 4.0, z, 0.0, 0))
    return arv, mob


# ====================================================================== tudo junto
def pavimento(rnd, c, r, urbana, ruido_pav, x, z):
    c = nivel(c)
    if c == 7:
        return PAV_TERRA
    if c == 4:
        return PAV_PARALELEPIPEDO
    if c == 5:
        return PAV_CONCRETO if rnd.random() < 0.5 else PAV_GASTO
    if c <= 2 or c == 6:
        return PAV_NOVO if rnd.random() < 0.75 else PAV_GASTO
    if urbana and r < 1400 and ruido_pav(x, z) > 0.64:
        return PAV_PARALELEPIPEDO
    return PAV_GASTO if rnd.random() < 0.78 else PAV_NOVO


def dm(v):
    return int(round(v * 10))


def ang10(a):
    return int(round(math.degrees(a) * 10))


def gerar(ruas, urbano, centro, livre=None, seed=2026, litoral=False, log=print, zona_fn=None, primeiro=None):
    """
    Planejamento completo. `ruas`: [(código, índice do nome, [(x, z), ...])]; `urbano(x, z)`: área urbana?;
    `livre(x, z)`: onde pode haver lote/praça (opcional; ex.: fora da praia). Devolve os campos do JSON.
    """
    import time
    t0 = time.time()
    rnd = random.Random(seed)
    rede = Rede(ruas, urbano)
    urb = rede.S[rede.urbana[rede.seg_rua]]
    if not len(urb):
        raise ValueError("nenhuma via urbana")
    x0, x1 = urb[:, [0, 2]].min() - 90, urb[:, [0, 2]].max() + 90
    z0, z1 = urb[:, [1, 3]].min() - 90, urb[:, [1, 3]].max() + 90
    g = Grade(x0, z0, x1, z1)
    f, seg = rasterizar(rede, g)
    a = fechar_cantos(rede, g, f)
    ilha = canteiros_centrais(rede, g, a, cruzamentos(rede, centro, seed + 1)[4]) if CANTEIRO_CENTRAL else None
    asf = a > 0
    log(f"  grade {g.W}x{g.H} ({time.time() - t0:.0f} s)")
    contorno = contornos(a, g)
    curbs_raw = meios_fios(contorno, rede, g, seg, centro, ilha)
    log(f"  meios-fios: {len(curbs_raw)} trechos, {sum(len(c['pts']) for c in curbs_raw)} vértices ({time.time() - t0:.0f} s)")
    F = distancia_ao_asfalto(asf, g)
    clsmap = np.where(seg >= 0, rede.seg_cls[np.maximum(seg, 0)], 7)
    urbmap = np.where(seg >= 0, rede.urbana[rede.seg_rua[np.maximum(seg, 0)]], False)
    if ilha is not None:
        clsmap = np.where(ilha, 11, clsmap)
    SWtab = np.array([CALCADAS.get(c, 0.0) for c in range(max(CALCADAS) + 1)], dtype=np.float32)
    SW = np.where(urbmap, SWtab[clsmap], 1.5).astype(np.float32)
    del clsmap
    if livre is not None:
        livre_px = np.ones((g.H, g.W), dtype=bool)
        passo = 8
        for i in range(0, g.H, passo):
            zz = g.z0 + (i + 0.5) * RES
            for j in range(0, g.W, passo):
                if not livre(g.x0 + (j + 0.5) * RES, zz):
                    livre_px[i:i + passo, j:j + passo] = False
    else:
        livre_px = np.ones((g.H, g.W), dtype=bool)
    # lotes não encostam em vias rurais (a zona rural fica com o gramado e as árvores)
    ocup = Ocupacao(g, F, SW, (livre_px & urbmap) | ((F > 12) & livre_px))
    faixas, rampas, retencao, mob_cruz, cortes = cruzamentos(rede, centro, seed + 1)
    n_cruz = len(mob_cruz)
    mob_cruz, movidos = assentar_postes(mob_cruz, F, SW, g)
    log(f"  cruzamentos: {len(faixas)} faixas, {len(retencao)} retenções, {len(mob_cruz)} placas/semáforos"
        f" ({movidos} levados para a calçada, {n_cruz - len(mob_cruz)} sem calçada por perto)")
    rot, n = quadras(F, SW, g, livre_px)
    areas, caminhos, rodas, pracas = pracas_e_canteiros(rot, n, g, ocup, centro, rnd, ilha=ilha)
    del rot
    log(f"  quadras: {n}, praças {sum(1 for a_ in areas if a_[0] == 0)}, canteiros {sum(1 for a_ in areas if a_[0] == 1)}")
    curbs = [Polilinha(c["pts"], c["chaves"]) for c in curbs_raw]
    renda = ruido(seed + 5, 520.0)
    lotes, rebaixos = lotear(curbs, ocup, centro, rnd, renda, zona_fn, primeiro)
    from collections import Counter
    cont = Counter(L["tipo"] for L in lotes)
    log(f"  lotes: {len(lotes)} (" + ", ".join(f"{NOMES_TIPO[k]} {v}" for k, v in sorted(cont.items())) + f") ({time.time() - t0:.0f} s)")
    arv, mob = mobiliar(curbs, lotes, rampas, rede, g, seg, pracas, caminhos, rodas, centro, rnd, litoral)
    mob = mob_cruz + mob
    log(f"  árvores urbanas: {len(arv)}, mobiliário: {len(mob)} ({time.time() - t0:.0f} s)")

    # ------------------------------------------------------------ saída compacta
    ruido_pav = ruido(seed + 9, 300.0)
    vias = []
    for ri, (c, _n, P) in enumerate(ruas):
        mx, mz = P[len(P) // 2]
        vias += [pavimento(rnd, c, math.hypot(mx - centro[0], mz - centro[1]), bool(rede.urbana[ri]), ruido_pav, mx, mz),
                 1 if rede.urbana[ri] else 0]
    cortes_out = []
    for ri in range(len(ruas)):
        cortes_out += [dm(cortes.get((ri, 0), 0.0)), dm(cortes.get((ri, 1), 0.0))]
    meiosfios = []
    for c in curbs_raw:
        P = c["pts"]
        rec = [1 if c["fechada"] else 0, len(c["chaves"])]
        for i, cl, pi in c["chaves"]:
            rec += [int(i), int(cl), int(pi)]
        cm = np.round(P * 100).astype(np.int64)
        rec += [int(cm[0, 0]), int(cm[0, 1])]
        rec += np.diff(cm, axis=0).ravel().tolist()
        meiosfios.append(rec)
    lotes_out = []
    for L in lotes:
        lotes_out += [dm(L["x"]), dm(L["z"]), ang10(L["a"]), dm(L["w"]), dm(L["d"]), L["tipo"], L["andares"],
                      dm(L["recuo"]), L["seed"], int(L["renda"] * 100), (dm(L["gu"]) + 1000) if L["gu"] else 0]
    areas_out = []
    for tipo, poli in areas:
        P = np.round(np.asarray(poli) * 10).astype(np.int64)
        areas_out.append([tipo, int(P[0, 0]), int(P[0, 1])] + np.diff(P, axis=0).ravel().tolist())
    reb = [(x, z, 1.15, 0.0, RAMPA) for x, z in rampas] + rebaixos
    return {
        "larguras": {str(k): v for k, v in LARGURAS.items()},
        "calcadas": {str(k): v for k, v in CALCADAS.items()},
        "meiofio": {str(k): v for k, v in MEIO_FIO.items()},
        "vias": vias,
        "cortes": cortes_out,
        "meiosfios": meiosfios,
        "rebaixos": [v for x, z, hw, k, rl in reb for v in (dm(x), dm(z), dm(hw), int(k * 100), dm(rl))],
        "faixas": [v for x, z, a_, hw, w in faixas for v in (dm(x), dm(z), ang10(a_), dm(hw), dm(w))],
        "retencao": [v for x, z, a_, hl, p in retencao for v in (dm(x), dm(z), ang10(a_), dm(hl), p)],
        "lotes": lotes_out,
        "areas": areas_out,
        "caminhos": [v for x, z, a_, hl, hw in caminhos for v in (dm(x), dm(z), ang10(a_), dm(hl), dm(hw))],
        "arvores_urbanas": [v for x, z, s, e in arv for v in (dm(x), dm(z), int(s * 100), e)],
        "mobiliario": [v for t, x, z, a_, var in mob for v in (t, dm(x), dm(z), ang10(a_), int(var))],
        "_grade": (g, F, ocup.ocup, asf),
    }
