# As seis peças do body-kit "Drift" (executado por kit_drift.py, que traz as ferramentas). Metros; frente em -Y, esquerda em +X.

# ================================================================================================ para-choque dianteiro
vF = Volta(-1, 2.088, .052, .015, -1.50, .17, -1.56)
sF = lambda y: vF.s_do_y(y)
LF = float(vF.s_do_x(.64))                                       # onde a frente começa a virar para a lateral
fundoF = lambda s: .176 - .022 * suave(.33, .41, s) + .012 * suave(sF(-1.86), sF(-1.74), s)

def dF(s, z):
    fora = suave(.34, .42, s); canto = suave(LF, LF + .20, s)
    aba = .032 + .040 * fora - .044 * canto                            # quanto o lábio avança: mais nas pontas da frente, pouco na lateral
    d = -.013 * (1 - suave(.402, .411, z))                                # vinco sob a faixa de cima
    d = d + aba * (1 - suave(.196, .268, z)) + .006 * (1 - suave(.26, .36, z))
    d = d + .010 * suave(.375, .395, s) * (1 - suave(.425, .445, s)) * suave(.22, .26, z) * (1 - suave(.385, .40, z))   # nervura ao lado da entrada de ar
    return d
fF = sobre(vF, dF)
zt, z = .504, np.linspace(.504, .172, 16)
arcoF = np.c_[sF(boca('d', -1, .010, z)), z]
topo = np.c_[np.linspace(0, arcoF[0, 0], 42)[:-1], np.full(41, zt)]
baixo = np.linspace(arcoF[-1, 0] - .004, 0, 110); baixo = np.c_[baixo, fundoF(baixo)]
contF = simetrica(np.vstack([topo, arcoF, baixo]))
entrada = rala(polilinha([(-.345, .372, .020), (.345, .372, .020), (.318, .292, .05), (.262, .243, .03), (-.262, .243, .03), (-.318, .292, .05)], True, 9), .03, True)
milha = rala(polilinha([(.470, .358, .012), (.606, .358, .012), (.606, .296, .012), (.482, .296, .012)], True, 9), .03, True)
exF = np.vstack([linhas((.400, .404, .409, .414, .492, .480, .262, .254, .245, .236, .227, .218, .210, .202, .195, .185), -1.4, 1.4, .032),
                 np.stack(np.meshgrid([s * k for k in (.332, .345, .36, .372, .378, .385, .392, .40, .41, .42, .428, .435, .442, .45) for s in (-1, 1)], np.arange(.185, .40, .022)), -1).reshape(-1, 2)])
guarda('Para_Choque_Dianteiro', casca(fF, contF, PINT, (entrada, milha, espelha2(milha)), exF, quina=.006, fundo=lambda q: .055 if q[1] > .5 else (.10 if q[1] < .19 else (.060 if .23 < q[1] < .38 and abs(q[0]) < .62 else .030)),
                                        matborda=lambda q: FOS if q[1] < .19 or (.23 < q[1] < .38 and abs(q[0]) < .62) else PINT))
# assoalho do lábio: fecha por baixo até atrás da entrada de ar
s = np.linspace(-sF(-1.80), sF(-1.80), 61); b = fundoF(np.abs(s)); P, _, D = fF(np.c_[s, b])
guarda('Para_Choque_Dianteiro', perfilado(np.stack([P + D * .085 + (0, 0, .001), P + D * .19 + (0, 0, .012)]), FOS, A([0, 0, -1.])))
# entrada central: fundo, colmeia e réguas
guarda('Para_Choque_Dianteiro', casca(recuada(fF, .058), entrada, FOS, borda=False, grade=(.08, .06)))
for zz, m in ((.268, .27), (.300, .315), (.332, .335)): guarda('Para_Choque_Dianteiro', barra(fF, -m, m, zz, .018, .034, .0030, PLA, 21, .10))
for x in np.linspace(-.27, .27, 9):
    P, _, D = fF(np.c_[[x, x], [.244, .371]]); L = A([.0022, 0, 0]); R = np.stack([P + D * .055 - L, P + D * .026 - L, P + D * .026 + L, P + D * .055 + L]); guarda('Para_Choque_Dianteiro', perfilado(R, FOS, A([0, -1., 0])))
# faróis de milha: fundo, moldura e lente
for e in (lambda c: c, espelha2):
    c = e(milha); m = c.mean(0)
    guarda('Para_Choque_Dianteiro', casca(recuada(fF, .058), c, FOS, borda=False), casca(recuada(fF, .030), m + (c - m) * (.90, .84), PLA, (m + (c - m) * (.78, .66),), quina=.002, fundo=lambda q: .022),
           casca(recuada(fF, .046), m + (c - m) * (.80, .68), REF, borda=False), casca(recuada(fF, .034), m + (c - m) * (.78, .66), LEN, borda=False))

# ================================================================================================ para-choque traseiro
vT = Volta(1, 2.046, .044, .016, 1.05, .13, 1.18)
sT = lambda y: vT.s_do_y(y)
CT = float(vT.s_do_x(.66))
def vincoT(s): t = np.clip((s - sT(1.80)) / (sT(1.34) - sT(1.80)), -.12, 1); return .218 + .130 * (t + np.sqrt(t * t + .004)) / 2                    # a dobra da saia sobe em ponta até a roda
def dT(s, z):
    lado = suave(CT, CT + .16, s); zc = vincoT(s)
    d = -.012 * (1 - suave(.438, .447, z))
    d = d + (.010 + .024 * lado) * (1 - suave(zc - .052, zc + .004, z))
    return d - .018 * (1 - lado) * (1 - suave(.25, .44, z))                              # atrás, a face recolhe para baixo
fT = sobre(vT, dT)
z = np.linspace(.566, .160, 20); arcoT = np.c_[sT(boca('t', 1, .010, z) - .30 * np.maximum(.27 - z, 0)), z]     # em baixo a ponta avança para a roda
topo = np.c_[np.linspace(0, arcoT[0, 0], 44)[:-1], np.full(43, .566)]
s1 = arcoT[-1, 0]; baixo = np.c_[np.linspace(s1 - .006, .60, 26), np.full(26, .152)]
baixo = np.vstack([baixo, rala(polilinha([(.585, .152), (.560, .165, .02), (.505, .325, .03), (.44, .338, .03), (0, .338)], False), .035)])
contT = simetrica(np.vstack([topo, arcoT, baixo]))
sz = np.linspace(.50, vT.fim, 62)
exT = np.vstack([linhas((.436, .440, .4445, .449, .454, .540, .553), -1.4, 1.4, .034)] +
                [np.c_[k * sz, vincoT(sz) + e] for k in (-1, 1) for e in (.010, .006, .002, -.003, -.009, -.017, -.026, -.035, -.044, -.054)])
guarda('Para_Choque_Traseiro', casca(fT, contT, PINT, (), exT, quina=.006, fundo=lambda q: .085 if q[1] > .56 else (.05 if q[1] < .40 and abs(q[0]) < CT else .030)))
# difusor: painel que sobe para trás, aletas e ponteira do escapamento
xD = np.linspace(-.555, .555, 25); yD = lambda x: 2.030 - .044 * (x / .75)**2
perfil = [(-.40, .176), (-.36, .172), (-.18, .196), (-.075, .240), (-.045, .262), (-.040, .345)]
guarda('Para_Choque_Traseiro', perfilado(np.stack([np.c_[xD, yD(xD) + a, np.full(25, b)] for a, b in perfil]), FOS, A([0, .5, -1.]), vinco=30))
guarda('Para_Choque_Traseiro', perfilado(np.stack([np.c_[xD * .945, yD(xD) + a, np.full(25, b)] for a, b in [(-.055, .262), (-.012, .268), (-.004, .274), (-.012, .280), (-.045, .283)]]), PLA, A([0, 1., 0]), tampas=True))
for x in (-.53, -.318, -.106, .106, .318, .53):
    y = float(yD(x)); p = polilinha([(y - .34, .176), (y - .33, .158, .01), (y + .010, .160, .035), (y + .034, .205, .03), (y + .008, .325, .015), (y - .05, .338), (y - .05, .25), (y - .18, .20)], True, 6)
    guarda('Para_Choque_Traseiro', solido(p, x - .006, x + .006, PLA))
t = np.linspace(0, 2 * math.pi, 25)[:-1]; anel = np.c_[np.cos(t), np.sin(t)]; xe, ze = -.420, .279
guarda('Para_Choque_Traseiro', perfilado(np.stack([np.c_[xe + anel[:, 0] * r, np.full(24, y), ze + anel[:, 1] * r] for r, y in ((.031, 1.90), (.033, 2.052), (.035, 2.060), (.0335, 2.066), (.0305, 2.062), (.0295, 2.052), (.0290, 1.93))]),
                                         [CRO] * 5 + [ACO], np.c_[anel[:, 0], 0 * t, anel[:, 1]], fechada=True, vinco=70))
guarda('Para_Choque_Traseiro', Malha().junta(np.c_[xe + anel[:, 0] * .030, np.full(24, 1.95), ze + anel[:, 1] * .030], [tuple(range(24))[::-1]], FOS, np.tile(A([0, 1., 0]), (24, 1))))

# ================================================================================================ saias laterais
y0z = lambda z: S.RODA['d'][0] + S.RODA['d'][1] + .010 + .00 * z                      # a ponta da frente acompanha a caixa de roda dianteira
def perfil_fixo(v, m=5):
    """Linha aberta (a, b, raio) com os cantos arredondados e sempre o mesmo número de pontos, para varrer com a forma mudando."""
    q = [A(p[:2], float) for p in v]; out = [q[0][None]]
    for i in range(1, len(v) - 1):
        a, b = q[i - 1] - q[i], q[i + 1] - q[i]; la, lb = np.linalg.norm(a), np.linalg.norm(b); r = v[i][2]; t = np.linspace(0, 1, m)[:, None]
        out.append((1 - t)**2 * (q[i] + a / la * min(r, .45 * la)) + 2 * t * (1 - t) * q[i] + t * t * (q[i] + b / lb * min(r, .45 * lb)))
    return np.vstack(out + [q[-1][None]])

def saia():
    n = 45; v = np.linspace(0, 1, n); linhas_ = []
    yb = -1.030 + v * (.659 + 1.030)
    sobe = .085 * (1 - suave(-1.03, -.885, yb)) * .6 + .098 * suave(.335, .56, yb)          # sobe só fora do vão da porta (-0,85 a 0,26)
    topo_ = .256 + sobe
    aba = .838 + .004 * np.sin(np.pi * v) - .012 * (1 - suave(-1.03, -.80, yb))
    for c in range(n):
        y, zt, xa = yb[c], topo_[c], aba[c]
        xs = lambda z: float(S.raio(A([[1.0, y, z]]), (-1, 0, 0), .6, True)[0, 0]) if z > .222 else float(S.lateral(np.r_[y], np.r_[z])[0])
        xt = xs(zt); zl = .206 + .25 * (zt - .256)
        p = perfil_fixo([(xt - .012, zt - .004), (xt + .004, zt, .003), (xt + .016, zt - .010, .008), (xt + .022, zl + .022, .030), (xa - .012, zl, .010), (xa, zl - .008, .005), (xa + .001, .166, .008), (xa - .016, .152, .007), (.700, .152)])
        linhas_.append(p)
    R = np.stack(linhas_, 1); P = np.empty((*R.shape[:2], 3)); P[..., 0], P[..., 2] = R[..., 0], R[..., 1]
    for r in range(len(R)):                                                          # pontas cortadas no desenho das caixas de roda
        z = R[r, :, 1]; ya = boca('d', 1, .010, z[0]) + .10 * max(z[0] - .152, 0) * 0; yt = boca('t', -1, .010, z[-1]) - .55 * max(.215 - z[-1], 0)
        P[r, :, 1] = ya + v * (yt - ya)
    M = perfilado(P, [PINT] * (len(P) - 2) + [FOS], A([1., 0, .2]), vinco=48)
    for c, k in ((0, -1.), (n - 1, 1.)):                                              # tampas das pontas
        q = P[:, c]; T = _tri(q[:, [0, 2]]); nn = A([0, k, 0]); f = []
        for t in T: f.append(tuple(t) if np.cross(q[t[1]] - q[t[0]], q[t[2]] - q[t[0]]) @ nn > 0 else tuple(t[::-1]))
        M.junta(q, f, PINT, np.tile(nn, (len(q), 1)))
    # filete preto de apoio e parafusos na aba
    return M
m = saia(); guarda('Saia_Lateral_Esquerda', m); guarda('Saia_Lateral_Direita', m.espelho())

# ================================================================================================ aerofólio
tampa = lambda x, y: S.raio(np.c_[x, y, np.full(len(x), 1.5)], (0, 0, -1), 1.0, True)[:, 2]
yR = lambda x: S.traseira(x, .80) - .010                                                 # borda de trás da tampa
# base (rabo de pato): acompanha a tampa de ponta a ponta e levanta na borda
xs = np.linspace(-.640, .640, 41); yr = yR(np.abs(xs)); lin = []
for a, h in ((-.175, .0015), (-.150, .008), (-.110, .013), (-.070, .024), (-.036, .042), (-.012, .061), (-.003, .066), (.004, .062)):
    lin.append(np.c_[xs, yr + a, tampa(xs, yr + a if a < -.03 else yr - .03) + h])
z0 = lin[-1][:, 2]
for a, b in ((.002, -.012), (-.010, -.045), (-.022, -.0715)): lin.append(np.c_[xs, yr + a, z0 + b])
guarda('Aerofolio', perfilado(np.stack(lin), PINT, A([0, .3, 1.]), tampas=True, vinco=50))
# lâmina: perfil de asa com o bordo de fuga virado para cima
xa = np.linspace(-.652, .652, 45); BA, BF = A([1.800, 1.066]), A([2.026, 1.128]); corda = np.linalg.norm(BF - BA); eixo = (BF - BA) / corda; perp = A([-eixo[1], eixo[0]])
u = (1 - np.cos(np.linspace(0, math.pi, 13))) / 2; esp = .5 * .13 / .2 * (.2969 * np.sqrt(u) - .126 * u - .3516 * u**2 + .2843 * u**3 - .0980 * u**4) * corda; cam = -.030 * np.sin(math.pi * u)
cima = [BA + eixo * corda * q + perp * (e + c) for q, e, c in zip(u, esp, cam)]; baixo_ = [BA + eixo * corda * q + perp * (-e + c) for q, e, c in zip(u, esp, cam)]
aba = [BF + (.004, .004), BF + (.013, .027), BF + (.017, .028), BF + (.018, .024), BF + (.010, -.004)]
sec = A(cima[:-1] + aba + baixo_[::-1][1:])
def curva(x): return -.030 * (x / .65)**2                                                   # planta levemente arqueada, como a borda da tampa
guarda('Aerofolio', perfilado(np.stack([np.c_[xa, p[0] + curva(xa), np.full(45, p[1]) - .006 * (xa / .65)**2] for p in sec]), PLA, np.tile(A([0, 0, 1.]), (45, 1)), vinco=45))
# suportes: pés largos sobre a tampa que sobem e recuam até virar a placa lateral da lâmina
def suporte():
    y = np.linspace(1.46, 1.86, 15); reta = np.polyfit(y, tampa(np.full(15, .60), y), 2); n = 17; t = np.linspace(0, 1, n); k = 32; R = np.empty((n, k, 3)); fora = np.empty((k, 3))
    for i, q in enumerate(t):
        e = q * q * (3 - 2 * q); r = 1 - (1 - q)**1.35
        yf = 1.462 + (1.772 - 1.462) * q; yt = 1.880 + (2.030 - 1.880) * q
        x1 = .668 + .018 * q; x0 = .560 + (.660 - .560) * r                               # fora quase reto; por dentro afina em curva
        # retângulo de cantos arredondados (5 mm): faces planas de verdade, com os cantos bem marcados
        L, esp = yt - yf, x1 - x0; ry = .005 / L; anel = []
        for (cx, cy), g0 in (((1, 0), -90), ((1, 1), 0), ((0, 1), 90), ((0, 0), 180)):
            rx = min(.005 / (esp * (1 - .55 * (1 - cy)**2)), .45)
            for g in np.radians(g0 + np.linspace(0, 90, 5)): anel.append((cx + (1 if cx == 0 else -1) * rx + rx * math.cos(g), cy + (1 if cy == 0 else -1) * ry + ry * math.sin(g), math.cos(g), math.sin(g)))
            if (cx, cy) in ((1, 0), (0, 1)):                                                   # pontos intermediários nas duas faces compridas
                for f in (np.linspace(0, 1, 8)[1:-1] if cy == 0 else np.linspace(1, 0, 8)[1:-1]): anel.append((float(cx), f, 1. if cx else -1., 0.))
        px, py, nx, ny = A(anel).T; fora[:] = np.c_[nx, ny, 0 * nx]
        fr = (1 - py)                                                                       # afina para a ponta da frente
        X = x1 - (1 - px) * (x1 - x0) * (1 - .55 * fr**2); Y = yf + py * (yt - yf) - .030 * 0
        base = np.polyval(reta, Y) - .036                                                       # raiz enterrada na tampa: o pé encosta mesmo na borda arredondada
        ztopo = 1.082 + .275 * (1.772 + py * (2.030 - 1.772) - 1.800) + .018                                              # topo paralelo à lâmina
        R[i] = np.c_[X, Y, base + (ztopo - base) * q]
    M = perfilado(R, PINT, fora, fechada=True, vinco=60)
    q = R[-1]; T = _tri(q[:, :2]); M.junta(q, [tuple(x) for x in T], PINT, np.tile(unit(A([0, -.27, 1.])), (k, 1)))
    return M
m = suporte(); guarda('Aerofolio', m, m.espelho())

# ================================================================================================ persiana do vidro traseiro
vidro = lambda x, z: S.vidro_tras(x, np.asarray(z, float))
larg = lambda z: .632 - (np.asarray(z, float) - .966) * .436                                   # meia largura da borracha do vidro
zs = np.linspace(.972, 1.246, 24); T = A([0, -1.24, 1.0]); T /= np.linalg.norm(T); Nv = A([0, T[2], -T[1]])
def trilho(xc, l, base, alt, mat=PLA):
    """Régua que sobe pelo vidro, a `base` metros dele."""
    x = xc(zs); c = np.stack([x, vidro(np.abs(x), zs), zs], 1); L = A([1., 0, 0])
    R = np.stack([c - L * l + Nv * base, c - L * l + Nv * (base + alt * .7), c - L * l * .7 + Nv * (base + alt), c + L * l * .7 + Nv * (base + alt), c + L * l + Nv * (base + alt * .7), c + L * l + Nv * base, c - L * l + Nv * base])
    return perfilado(R, mat, Nv, tampas=True, vinco=30)
for k in (-1, 1):
    guarda('Persiana_Traseira', trilho(lambda z: k * larg(z), .012, .004, .020), trilho(lambda z: k * .215 * (larg(z) / .60), .006, .010, .012))
N = 6
for i in range(N):
    z = .990 + i * (1.240 - .990) / (N - 1); w = float(larg(z)) + .004; x = np.linspace(-w, w, 29); y = vidro(np.abs(x), z)
    prof = .118 * (1 - .50 * (np.abs(x) / w)**5) * (1 - .10 * i / (N - 1)); cai = -.028
    sec = [(.012, 0), (.45, .0016), (.90, .0008), (1.0, -.0016), (1.0, -.0056), (.985, -.0072), (.90, -.0050), (.45, -.0046), (.012, -.0060)]     # fração da profundidade, altura
    R = np.stack([np.c_[x, y + .014 + prof * a, np.full(29, z + cai * a + h)] for a, h in sec]); guarda('Persiana_Traseira', perfilado(np.concatenate([R, R[:1]]), PLA, A([0, .4, 1.]), tampas=True, vinco=40))
# travessa de baixo e de cima, que prendem as réguas na borracha
for z in (.972, 1.250):
    w = float(larg(z)); x = np.linspace(-w, w, 29); c = np.c_[x, vidro(np.abs(x), z), np.full(29, z)]
    guarda('Persiana_Traseira', perfilado(np.stack([c + T * a + Nv * b for a, b in ((-.011, .004), (-.011, .018), (-.007, .022), (.007, .022), (.011, .018), (.011, .004))]), PLA, Nv, tampas=True, vinco=40))
