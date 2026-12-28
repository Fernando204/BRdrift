"""Malha viária orgânica: avenidas desenhadas à mão + ruas locais que acompanham o terreno e as avenidas.

Usado por tools/gerar_itavera.py. As avenidas são curvas suaves por pontos de controle; onde se cruzam nasce um nó (menos
nos viadutos). As ruas de bairro são linhas de corrente de um campo de direções: junto das avenidas o campo segue a
avenida; longe delas, a direção pedida pelo bairro (grade ondulada, radial, curvas de nível...). Assim nenhuma quadra
sai quadrada nem repetida e toda rua encosta em outra num ângulo bom.

Tudo em metros; x para leste, z para sul. Resultado: `arestas()` -> [(classe, nome, [(x, z), ...])], já partidas nos
cruzamentos (pontas coincidentes), como tools/urbanismo.py espera.
"""
import math
import random

import numpy as np

CEL = 48.0


def catmull(ctrl, passo=9.0, fechado=False):
    """Curva suave (Catmull-Rom centrípeta) pelos pontos de controle, reamostrada em passo ~igual, passando exatamente por eles."""
    P = [np.array(p, float) for p in ctrl]
    n = len(P)
    if n == 2 and not fechado:
        k = max(1, int(round(math.dist(*ctrl) / passo)))
        return [tuple(P[0] + (P[1] - P[0]) * i / k) for i in range(k + 1)]
    out = []
    for i in range(n if fechado else n - 1):
        p1, p2 = P[i], P[(i + 1) % n]
        p0 = P[i - 1] if (i > 0 or fechado) else p1 * 2 - p2
        p3 = P[(i + 2) % n] if (i + 2 < n or fechado) else p2 * 2 - p1
        t0 = 0.0
        t1 = t0 + math.sqrt(np.linalg.norm(p1 - p0))
        t2 = t1 + math.sqrt(np.linalg.norm(p2 - p1))
        t3 = t2 + math.sqrt(np.linalg.norm(p3 - p2))
        k = max(1, int(round(np.linalg.norm(p2 - p1) / passo)))
        for j in range(k):
            t = t1 + (t2 - t1) * j / k
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append(tuple((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2))
    out.append(tuple(P[0] if fechado else P[-1]))
    return out


def comprimentos(P):
    s = [0.0]
    for a, b in zip(P, P[1:]):
        s.append(s[-1] + math.dist(a, b))
    return s


def ponto_em(P, S, s):
    s = min(max(s, 0.0), S[-1])
    k = min(int(np.searchsorted(S, s, side="right")) - 1, len(P) - 2)
    t = (s - S[k]) / ((S[k + 1] - S[k]) or 1e-9)
    return (P[k][0] + (P[k + 1][0] - P[k][0]) * t, P[k][1] + (P[k + 1][1] - P[k][1]) * t)


def recorte(P, S, s0, s1):
    """Pedaço da polilinha entre os comprimentos s0 e s1."""
    out = [ponto_em(P, S, s0)]
    out += [p for p, s in zip(P, S) if s0 + 1.5 < s < s1 - 1.5]
    out.append(ponto_em(P, S, s1))
    return out


def cruza(a, b, c, d):
    """Interseção dos segmentos ab e cd: (t em ab, u em cd) ou None."""
    rx, rz, sx, sz = b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]
    den = rx * sz - rz * sx
    if abs(den) < 1e-9:
        return None
    qx, qz = c[0] - a[0], c[1] - a[1]
    t, u = (qx * sz - qz * sx) / den, (qx * rz - qz * rx) / den
    return (t, u) if -1e-6 <= t <= 1 + 1e-6 and -1e-6 <= u <= 1 + 1e-6 else None


def dif_ang(a, b, mod=math.pi):
    d = (a - b) % mod
    return min(d, mod - d)


class Linha:
    __slots__ = ("c", "nome", "P", "S", "cortes", "local", "viaduto", "id")

    def __init__(self, c, nome, P, local=False, viaduto=None):
        self.c, self.nome, self.P, self.local, self.viaduto = c, nome, [tuple(p) for p in P], local, viaduto
        self.S = comprimentos(self.P)
        self.cortes = []                       # [(s, nó)]
        self.id = -1


class Malha:
    # distância mínima entre dois cruzamentos na mesma via, por classe
    ESPACO = {0: 95, 10: 95, 1: 66, 2: 52, 3: 40, 4: 34, 5: 34, 6: 40, 7: 40, 9: 1e9}

    def __init__(self, seed=1):
        self.rnd = random.Random(seed)
        self.nos = []
        self.linhas = []
        self.hash = {}
        self.proibido = []                     # funções (x, z) -> bool: ruas locais não entram

    # ------------------------------------------------------------ linhas e nós
    def no(self, x, z):
        self.nos.append((round(x, 1), round(z, 1)))
        return len(self.nos) - 1

    def incluir(self, l):
        l.id = len(self.linhas)
        self.linhas.append(l)
        for k, (a, b) in enumerate(zip(l.P, l.P[1:])):
            for i in range(int(min(a[0], b[0]) // CEL), int(max(a[0], b[0]) // CEL) + 1):
                for j in range(int(min(a[1], b[1]) // CEL), int(max(a[1], b[1]) // CEL) + 1):
                    self.hash.setdefault((i, j), []).append((l.id, k))
        return l

    def refazer_hash(self):
        ls, self.linhas, self.hash = self.linhas, [], {}
        for l in ls:
            if l is not None:
                self.incluir(l)

    def segs_perto(self, x, z, r):
        vistos = set()
        for i in range(int((x - r) // CEL), int((x + r) // CEL) + 1):
            for j in range(int((z - r) // CEL), int((z + r) // CEL) + 1):
                for q in self.hash.get((i, j), ()):
                    if q not in vistos:
                        vistos.add(q)
                        yield q

    def mais_perto(self, x, z, r, menos=None):
        """(distância, linha, segmento, t) da via mais perto até r m."""
        best = (r, None, 0, 0)
        for li, k in self.segs_perto(x, z, r):
            l = self.linhas[li]
            if menos and menos(l):
                continue
            (x0, z0), (x1, z1) = l.P[k], l.P[k + 1]
            dx, dz = x1 - x0, z1 - z0
            t = max(0, min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz or 1e-9)))
            d = math.hypot(x - x0 - t * dx, z - z0 - t * dz)
            if d < best[0]:
                best = (d, l, k, t)
        return best

    # ------------------------------------------------------------ avenidas
    def avenida(self, c, nome, ctrl, viadutos=(), passo=9.0, fechado=False):
        """
        Avenida por pontos de controle. viadutos: [(x, z, antes, depois, classe...)]: em volta do ponto da curva mais perto
        de (x, z), o trecho de `antes` m antes a `depois` m depois fica elevado (classe 9, sem nó com o que passa embaixo).
        """
        l = Linha(c, nome, catmull(ctrl, passo, fechado))
        l.viaduto = []
        for v in viadutos:
            k = min(range(len(l.P)), key=lambda q: math.dist(l.P[q], v[:2]))
            l.viaduto.append((l.S[k] - v[2], l.S[k] + v[3], v[4] if len(v) > 4 else ""))
        return self.incluir(l)

    def cruzar_avenidas(self, tol=45.0):
        """Nós onde as avenidas se cruzam ou uma encosta na outra; parte as linhas nos viadutos."""
        n = len(self.linhas)
        for a in range(n):
            A = self.linhas[a]
            for ponta in (0, -1):              # ponta encostada em outra avenida: encaixa nela
                p = A.P[ponta]
                d, B, k, t = self.mais_perto(*p, tol, menos=lambda l, A=A: l is A)
                if B is None:
                    continue
                s = B.S[k] + t * math.dist(B.P[k], B.P[k + 1])
                q = ponto_em(B.P, B.S, s)
                for sc, nn in B.cortes:
                    if abs(sc - s) < 12:
                        no = nn
                        break
                else:
                    no = self.no(*q)
                    B.cortes.append((s, no))
                A.P[ponta] = self.nos[no]
                A.S = comprimentos(A.P)
                A.cortes.append((0.0 if ponta == 0 else A.S[-1], no))
            if math.dist(A.P[0], A.P[-1]) < 1 and not A.cortes:
                no = self.no(*A.P[0])
                A.cortes += [(0.0, no), (A.S[-1], no)]
        for a in range(n):
            for b in range(a + 1, n):
                A, B = self.linhas[a], self.linhas[b]
                for i in range(len(A.P) - 1):
                    for li, k in self.segs_perto(*A.P[i], 14):
                        if li != b:
                            continue
                        r = cruza(A.P[i], A.P[i + 1], B.P[k], B.P[k + 1])
                        if not r:
                            continue
                        sa = A.S[i] + r[0] * math.dist(A.P[i], A.P[i + 1])
                        sb = B.S[k] + r[1] * math.dist(B.P[k], B.P[k + 1])
                        if any(v[0] < sa < v[1] for v in A.viaduto or ()) or any(v[0] < sb < v[1] for v in B.viaduto or ()):
                            continue
                        if any(abs(s - sa) < 30 for s, _ in A.cortes) and any(abs(s - sb) < 30 for s, _ in B.cortes):
                            continue
                        no = self.no(*ponto_em(A.P, A.S, sa))
                        A.cortes.append((sa, no)), B.cortes.append((sb, no))
        # viadutos: viram linhas próprias (classe 9) entre dois nós novos
        novas = []
        for l in self.linhas:
            for s0, s1, nome in l.viaduto or ():
                na, nb = self.no(*ponto_em(l.P, l.S, s0)), self.no(*ponto_em(l.P, l.S, s1))
                l.cortes += [(s0, na), (s1, nb)]
            pts = sorted(l.cortes)
            if not pts or pts[0][0] > 1:
                pts.insert(0, (0.0, self.no(*l.P[0])))
            if pts[-1][0] < l.S[-1] - 1:
                pts.append((l.S[-1], self.no(*l.P[-1])))
            for (s0, a), (s1, b) in zip(pts, pts[1:]):
                if s1 - s0 < 2:
                    continue
                P = recorte(l.P, l.S, s0, s1)
                P[0], P[-1] = self.nos[a], self.nos[b]
                v = next((v for v in l.viaduto or () if v[0] - .1 <= s0 and s1 <= v[1] + .1), None)
                m = Linha(9 if v else l.c, l.nome, P, viaduto=(l.c, v[2]) if v else None)
                m.cortes = [(0.0, a), (m.S[-1], b)]
                novas.append(m)
        self.linhas = novas
        self.refazer_hash()

    def bracos(self, no):
        """[(linha, sentido, ângulo de saída)] das vias que tocam o nó."""
        out = []
        x, z = self.nos[no]
        vistos = set()
        for li, _k in self.segs_perto(x, z, 3):
            if li in vistos:
                continue
            vistos.add(li)
            l = self.linhas[li]
            for s, n in l.cortes:
                if n != no:
                    continue
                for sent in (1, -1):
                    q = s + sent * 12
                    if -6 <= q <= l.S[-1] + 6:
                        p = ponto_em(l.P, l.S, q)
                        if math.dist(p, (x, z)) > 4:
                            out.append((l, sent, math.atan2(p[1] - z, p[0] - x)))
        return out

    def rotatoria(self, x, z, R, c=2, nome="Rotatória"):
        """Troca o nó das avenidas mais perto de (x, z) por um anel de raio R (nós onde cada braço entra). Devolve o centro."""
        no = min((n for l in self.linhas for _s, n in l.cortes), key=lambda n: math.dist(self.nos[n], (x, z)))
        cx, cz = self.nos[no]
        entradas = []
        for l in self.linhas:
            for ponta in (0, -1):
                if l.cortes and l.cortes[ponta][1] == no and (ponta == 0 or l.cortes[ponta][0] > l.S[-1] - .1):
                    P = l.P if ponta == 0 else l.P[::-1]
                    k = next((q for q, p in enumerate(P) if math.dist(p, (cx, cz)) > R), None)
                    if k is None:
                        raise ValueError(f"rotatória maior que a via {l.nome} em {(x, z)}")
                    a, b = P[k - 1], P[k]
                    lo, hi = 0.0, 1.0
                    for _ in range(30):
                        m = (lo + hi) / 2
                        q = (a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m)
                        lo, hi = (m, hi) if math.dist(q, (cx, cz)) < R else (lo, m)
                    e = self.no(*q)
                    resto = P[k:]
                    if math.dist(resto[0], self.nos[e]) < 3 and len(resto) > 1:
                        resto = resto[1:]
                    P = [self.nos[e]] + resto
                    l.P = P if ponta == 0 else P[::-1]
                    entradas.append((math.atan2(self.nos[e][1] - cz, self.nos[e][0] - cx), e))
                    l.cortes[ponta] = (l.cortes[ponta][0], e)
                    l.S = comprimentos(l.P)
                    l.cortes = [(0.0, l.cortes[0][1]), (l.S[-1], l.cortes[-1][1])]
        entradas.sort()
        for (a0, n0), (a1, n1) in zip(entradas, entradas[1:] + [(entradas[0][0] + 2 * math.pi, entradas[0][1])]):
            # mão única, no sentido de quem dirige pela direita (anti-horário visto de cima: ângulo decrescente em x, z)
            k = max(2, int(round((a1 - a0) * R / 5.5)))
            P = [(cx + R * math.cos(a1 + (a0 - a1) * q / k), cz + R * math.sin(a1 + (a0 - a1) * q / k)) for q in range(k + 1)]
            P[0], P[-1] = self.nos[n1], self.nos[n0]
            l = Linha(c, nome, P)
            l.cortes = [(0.0, n1), (l.S[-1], n0)]
            l.viaduto = "anel"
            self.linhas.append(l)
        self.refazer_hash()
        self.proibido.append(lambda px, pz, cx=cx, cz=cz, r=R + 26: math.hypot(px - cx, pz - cz) < r)
        return cx, cz

    # ------------------------------------------------------------ campo de direções
    def campo(self, meia, passo, dica, peso_dica=0.02, voltas=900):
        """
        Campo de cruz (4 direções) numa grade: fixo junto das avenidas (segue a tangente), puxado de leve para a direção
        do bairro `dica(x, z)` -> ângulo, e suave no resto.
        """
        n = int(2 * meia / passo) + 1
        self.cm, self.cp, self.cn = meia, passo, n
        c = np.linspace(-meia, meia, n)
        D = np.array([[dica(x, z) for x in c] for z in c])
        hu, hv = np.cos(4 * D), np.sin(4 * D)
        fu, fv, w = np.zeros((n, n)), np.zeros((n, n)), np.zeros((n, n))
        for l in self.linhas:
            for a, b in zip(l.P, l.P[1:]):
                th = math.atan2(b[1] - a[1], b[0] - a[0])
                i, j = int(round(((a[1] + b[1]) / 2 + meia) / passo)), int(round(((a[0] + b[0]) / 2 + meia) / passo))
                if 0 <= i < n and 0 <= j < n:
                    fu[i, j] += math.cos(4 * th)
                    fv[i, j] += math.sin(4 * th)
                    w[i, j] += 1
        fixo = w > 0
        U = np.where(fixo, fu / np.maximum(w, 1), hu)
        V = np.where(fixo, fv / np.maximum(w, 1), hv)
        FU, FV = U.copy(), V.copy()
        for _ in range(voltas):
            for A, F, H in ((U, FU, hu), (V, FV, hv)):
                p = np.pad(A, 1, mode="edge")
                m = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4
                A[:] = np.where(fixo, F, m * (1 - peso_dica) + H * peso_dica)
        self.U, self.V = U, V

    def direcao(self, x, z, rumo):
        """Das 4 direções do campo em (x, z), a mais perto de `rumo`."""
        fx, fz = (x + self.cm) / self.cp, (z + self.cm) / self.cp
        j, i = min(max(int(fx), 0), self.cn - 2), min(max(int(fz), 0), self.cn - 2)
        tx, tz = fx - j, fz - i
        w = ((1 - tx) * (1 - tz), tx * (1 - tz), (1 - tx) * tz, tx * tz)
        u = w[0] * self.U[i, j] + w[1] * self.U[i, j + 1] + w[2] * self.U[i + 1, j] + w[3] * self.U[i + 1, j + 1]
        v = w[0] * self.V[i, j] + w[1] * self.V[i, j + 1] + w[2] * self.V[i + 1, j] + w[3] * self.V[i + 1, j + 1]
        th = math.atan2(v, u) / 4
        q = round((rumo - th) / (math.pi / 2))
        return th + q * math.pi / 2

    # ------------------------------------------------------------ ruas locais
    def pode(self, x, z):
        return self.urbano(x, z) and not any(f(x, z) for f in self.proibido)

    def paralela(self, x, z, th, d, menos=None):
        """Há via quase paralela a menos de d m?"""
        for li, k in self.segs_perto(x, z, d):
            l = self.linhas[li]
            if l is menos:
                continue
            (x0, z0), (x1, z1) = l.P[k], l.P[k + 1]
            dx, dz = x1 - x0, z1 - z0
            if dif_ang(math.atan2(dz, dx), th) > 0.7:
                continue
            t = max(0, min(1, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz or 1e-9)))
            if math.hypot(x - x0 - t * dx, z - z0 - t * dz) < d:
                return True
        return False

    def _anda(self, p, th, sep, passo=9.0, maximo=1500, propria=None):
        """Segue o campo a partir de p no rumo th. Devolve (pontos, [(índice, linha, s, nó ou None)])."""
        P, hits = [p], []
        ang = th
        for q in range(int(maximo / passo)):
            x, z = P[-1]
            a1 = self.direcao(x + math.cos(ang) * passo / 2, z + math.sin(ang) * passo / 2, ang)
            if dif_ang(a1, ang, 2 * math.pi) > 0.5:
                break
            ang += math.atan2(math.sin(a1 - ang), math.cos(a1 - ang)) * 0.6
            n = (x + math.cos(ang) * passo, z + math.sin(ang) * passo)
            # cruza alguma via?
            melhor = None
            for li, k in self.segs_perto(*n, passo + 2):
                l = self.linhas[li]
                r = cruza(P[-1], n, l.P[k], l.P[k + 1])
                if r and (melhor is None or r[0] < melhor[0]) and (q > 0 or r[0] > 0.05):
                    melhor = (r[0], l, l.S[k] + r[1] * math.dist(l.P[k], l.P[k + 1]), k)
            if melhor:
                _t, l, s, k = melhor
                a, b = l.P[k], l.P[k + 1]
                tang = math.atan2(b[1] - a[1], b[0] - a[0])
                esp = self.ESPACO[l.c]
                if l.c == 9 or l.viaduto == "anel":
                    break
                perto = min(l.cortes, key=lambda c: abs(c[0] - s), default=None)
                if perto and abs(perto[0] - s) < esp:
                    # encaixa no cruzamento que já existe, se couber mais um braço ali
                    no = perto[1]
                    qx, qz = self.nos[no]
                    while len(P) > 1 and math.dist(P[-1], (qx, qz)) < 26:
                        P.pop()
                    if hits and hits[-1][0] >= len(P):
                        break
                    v = math.atan2(P[-1][1] - qz, P[-1][0] - qx)
                    br = self.bracos(no)
                    if abs(perto[0] - s) < 46 and len(br) <= 3 and all(dif_ang(v, e[2], 2 * math.pi) > 0.96 for e in br) \
                            and dif_ang(v + math.pi, ang, 2 * math.pi) < 0.8 and math.dist(P[-1], (qx, qz)) > 14:
                        P.append((qx, qz))
                        hits.append((len(P) - 1, l, perto[0], no))
                    break
                if dif_ang(tang, ang) < 0.95:
                    break
                c = ponto_em(l.P, l.S, s)
                if math.dist(P[-1], c) < 4 and len(P) > 1:
                    P.pop()
                P.append((round(c[0], 1), round(c[1], 1)))
                hits.append((len(P) - 1, l, s, None))
                if l.c in (0, 10) or (l.c == 1 and self.rnd.random() < 0.6) or (l.local and self.rnd.random() < 0.12):
                    break                      # T: não atravessa
                # do outro lado precisa caber
                adiante = (c[0] + math.cos(ang) * 14, c[1] + math.sin(ang) * 14)
                if not self.pode(*adiante) or self.paralela(*adiante, ang, sep * 0.62):
                    break
                P.append(adiante)
                continue
            if not self.pode(*n) or self.paralela(*n, ang, sep * 0.62):
                break
            # não se enrola sobre si mesma
            if len(P) > 24 and any(math.dist(n, w) < sep * 0.62 for w in P[:-20:2]):
                break
            if propria and any(math.dist(n, w) < sep * 0.62 for w in propria[20::2]):
                break
            P.append(n)
        # sem ponta solta: volta até o último cruzamento
        fim = hits[-1][0] if hits else 0
        return P[:fim + 1], hits

    def rua(self, semente, th, sep, classe, nome):
        a, ha = self._anda(semente, th, sep)
        b, hb = self._anda(semente, th + math.pi, sep, propria=a)
        if not ha or not hb:
            # um lado só: precisa de dois cruzamentos nesse lado
            lado, hh = (a, ha) if ha else (b, hb)
            if len(hh) < 2:
                return None
            i0 = hh[0][0]
            P, hits = lado[i0:], [(i - i0, l, s, n) for i, l, s, n in hh]
        else:
            P = b[::-1] + a[1:]
            m = len(b) - 1
            hits = [(m - i, l, s, n) for i, l, s, n in hb[::-1]] + [(m + i, l, s, n) for i, l, s, n in ha]
        if len(hits) < 2 or len(P) < 3 or hits[0][3] is not None and hits[0][3] == hits[-1][3]:
            return None
        if sum(math.dist(u, v) for u, v in zip(P, P[1:])) < 58:
            return None
        l = Linha(classe, nome, P, local=True)
        for i, o, s, n in hits:
            if n is None:
                # outro cruzamento desta mesma rua pode ter nascido ali perto
                perto = min(o.cortes, key=lambda c: abs(c[0] - s), default=None)
                if perto and abs(perto[0] - s) < 24:
                    return None
                n = self.no(*P[i])
                o.cortes.append((s, n))
            l.cortes.append((l.S[i], n))
        return self.incluir(l)

    def bairros(self, urbano, dica, sep, classe, nomes, passadas=3):
        """
        Preenche a área urbana. dica(x, z): direção das ruas compridas (rad); sep(x, z): (distância entre as compridas,
        entre as travessas); classe(x, z, familia) -> classe; nomes(x, z, familia) -> nome.
        """
        self.urbano = urbano
        rnd = self.rnd
        for passada in range(passadas):
            for fam in (0, 1):
                fila = []

                def semear(l, fam=fam, fila=fila):
                    for s in np.arange(20, l.S[-1] - 10, 38 if passada else 55):
                        x, z = ponto_em(l.P, l.S, float(s))
                        x1, z1 = ponto_em(l.P, l.S, float(s) + 4)
                        t = math.atan2(z1 - z, x1 - x)
                        d = sep(x, z)[fam]
                        for lado in (1, -1):
                            fila.append((x - math.sin(t) * lado * d, z + math.cos(t) * lado * d))
                for l in list(self.linhas):
                    semear(l)
                if passada:
                    rnd.shuffle(fila)
                k = 0
                while k < len(fila):
                    x, z = fila[k]
                    k += 1
                    if not self.pode(x, z):
                        continue
                    d = sep(x, z)[fam]
                    base = self.direcao(x, z, dica(x, z))
                    if dif_ang(base, dica(x, z)) > math.pi / 4:
                        base += math.pi / 2
                    th = base + (math.pi / 2 if fam else 0)
                    if self.paralela(x, z, th, d * (0.9 if not passada else 0.78)):
                        continue
                    if self.mais_perto(x, z, 20)[1] is not None:
                        continue
                    l = self.rua((x, z), th, d, classe(x, z, fam), None)
                    if l:
                        l.nome = nomes(x, z, fam)      # só gasta nome quem virou rua
                        semear(l)

    # ------------------------------------------------------------ resultado
    def arestas(self):
        """[(classe, nome, pontos, extra)]: extra = None, "anel" ou (classe da avenida, nome) nos viadutos."""
        out = []
        for l in self.linhas:
            C = sorted(l.cortes)
            for (s0, a), (s1, b) in zip(C, C[1:]):
                if s1 - s0 < 3 or a == b and s1 - s0 < 60:
                    continue
                P = recorte(l.P, l.S, s0, s1)
                P[0], P[-1] = self.nos[a], self.nos[b]
                out.append((l.c, l.nome, [(round(x, 1), round(z, 1)) for x, z in P], l.viaduto or None))
        return out

    def largar_trechos(self, arestas, chance, r):
        """Junta quadras: tira trechos de travessas entre dois cruzamentos de 4 braços (nunca cria rua sem saída)."""
        grau = {}
        for c, _n, P, _e in arestas:
            for p in (P[0], P[-1]):
                grau[p] = grau.get(p, 0) + 1
        ordem = list(range(len(arestas)))
        r.shuffle(ordem)
        fora = set()
        for q in ordem:
            c, _n, P, e = arestas[q]
            if e or c not in (3, 4, 5) or r.random() > chance:
                continue
            if grau[P[0]] >= 4 and grau[P[-1]] >= 4:
                fora.add(q)
                grau[P[0]] -= 1
                grau[P[-1]] -= 1
        return [a for q, a in enumerate(arestas) if q not in fora]


def conferir(arestas, log=print):
    """Pontas soltas, componentes e cruzamentos sem nó (fora dos viadutos)."""
    grau, pai = {}, {}

    def raiz(a):
        while pai[a] != a:
            pai[a] = pai[pai[a]]
            a = pai[a]
        return a
    for c, _n, P, _e in arestas:
        for p in (P[0], P[-1]):
            grau[p] = grau.get(p, 0) + 1
            pai.setdefault(p, p)
        pai[raiz(P[0])] = raiz(P[-1])
    soltas = [p for p, g in grau.items() if g == 1]
    comp = {}
    for p in pai:
        comp.setdefault(raiz(p), []).append(p)
    hash_, ruins = {}, []
    for q, (c, _n, P, _e) in enumerate(arestas):
        for k, (a, b) in enumerate(zip(P, P[1:])):
            for i in range(int(min(a[0], b[0]) // 30), int(max(a[0], b[0]) // 30) + 1):
                for j in range(int(min(a[1], b[1]) // 30), int(max(a[1], b[1]) // 30) + 1):
                    for q2, a2, b2 in hash_.get((i, j), ()):
                        if q2 == q or 9 in (c, arestas[q2][0]):
                            continue
                        r = cruza(a, b, a2, b2)
                        if r:
                            pt = (a[0] + (b[0] - a[0]) * r[0], a[1] + (b[1] - a[1]) * r[0])
                            pontas = [P[0], P[-1], arestas[q2][2][0], arestas[q2][2][-1]]
                            if min(math.dist(pt, e) for e in pontas) > 1.0:
                                ruins.append((round(pt[0]), round(pt[1])))
                    hash_.setdefault((i, j), []).append((q, a, b))
    log(f"  malha: {len(arestas)} trechos, {len(grau)} nós (grau: " + ", ".join(
        f"{g}: {sum(1 for v in grau.values() if v == g)}" for g in sorted(set(grau.values()))) + f"), {len(comp)} componente(s), "
        f"{len(soltas)} pontas, {len(ruins)} cruzamentos sem nó")
    return soltas, comp, ruins
