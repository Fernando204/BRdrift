# As peças dos body-kits do Mustang (executado por mustang_kits.py, com as ferramentas e medidas de lá).

# ================================================================================================ PARA-CHOQUES DIANTEIROS
FIM_F = TF.fim
EMENDA = .0062       # a chapa nova entra por baixo da original: o canto arredondado dela fica escondido e a emenda não aparece
meia_f = lambda z0: [(0, ZF + EMENDA, 0), (FIM_F, ZF + EMENDA, 0), (FIM_F, z0, 0), (0, z0, 0)]
PISCA = polilinha(sx(TF, [(.572, .3885, .004), (.604, .433, .010), (.655, .4405, 0), (.752, .4445, .014), (.785, .436, .012), (.806, .396, .004)]), arco=5)
BOCA = [(0, .727), (.18, .7235), (.35, .717), (.44, .706), (.475, .688), (.547, .583), (.537, .546), (.512, .533), (.40, .527), (0, .5255)]


def grade_cima(estilo):
    """Recheio da boca de cima: moldura preta e grade no estilo de cada preparadora."""
    gx = spline([(0, -2.288), (.2, -2.280), (.3, -2.267), (.4, -2.241), (.5, -2.205), (.58, -2.160)])
    def f(q, av=0.0):
        q = np.asarray(q, float); x = np.abs(q[:, 0]); y = gx(x); dy = (gx(x + .004) - gx(np.maximum(x - .004, 0))) / (.008 - np.maximum(.004 - x, 0))
        
        n = unit(np.c_[dy * np.sign(q[:, 0]), -np.ones(len(q)), 0 * x]); D = np.tile(A([0, 1., 0]), (len(q), 1)); return np.c_[q[:, 0], y - av, q[:, 1]], n, D
    boca = simetrica(BOCA); fora = denso(borracha(boca, .008)); dentro_ = denso(borracha(boca, -.017), .04)
    guarda(estilo[0], casca(lambda q: f(q, .024), fora, BRI, furos=[dentro_], grade=(.06, .05), quina=.004, fundo=lambda q: .05))
    guarda(estilo[0], casca(f, denso(borracha(boca, -.004), .06), GRADE if estilo[1] != 'barras' else FOS, grade=(.07, .06), borda=False))
    if estilo[1] != 'barras': guarda(estilo[0], casca(lambda q: f(q, -.016), denso(borracha(boca, -.004), .06), FOS, grade=(.07, .06), borda=False))
    def regua(z, esp, larg, mat, x1, av=.020):
        x = np.linspace(-x1, x1, 21); P = f(np.c_[x, np.full(21, z)], av)[0]; Y, Z = A([0, 1., 0]), A([0, 0, 1.])
        return perfilado(np.stack([P + Y * larg - Z * esp, P - Z * esp, P - Y * esp * .7, P + Z * esp, P + Y * larg + Z * esp]), mat, -Y, tampas=False)
    larg = lambda z: float(np.interp(z, [.53, .583, .70], [.50, .528, .455]))
    if estilo[1] == 'barras':      # Roush: réguas horizontais
        for z in (.560, .592, .624, .656, .688): guarda(estilo[0], regua(z, .0052, .030, BRI, larg(z)))
    if estilo[1] == 'regua': guarda(estilo[0], regua(.626, .009, .030, BRI, larg(.626), .026))       # Saleen: tela com uma régua larga
    if estilo[1] == 'tela':        # GT350: tela inteira com uma travessa embaixo
        guarda(estilo[0], regua(.556, .006, .024, BRI, larg(.556), .018))


def frente_nova(nome, desloca, bocas, mats, grade_estilo, vaos=(), z0=PF + .001, linhas_s=(), prof=.055, passo=(.045, .026)):
    f = fachada(TF, BF, ZF, PF, INC_F, desloca, nt=NOR_F); g = recuada(f, prof)
    furos = [denso(b, .035) for b in bocas] + [denso(b, .03) for b in vaos] + lado2(PISCA)
    ex = np.vstack([linhas((zz,), -FIM_F + .02, FIM_F - .02, .035) for zz in linhas_s]) if len(linhas_s) else None
    guarda(nome, recorta('Para_Choque_Dianteiro', ZF))
    guarda(nome, casca(f, simetrica(denso_meia(meia_f(z0))), PINT, furos=furos, extras=ex, grade=passo, quina=.005, fundo=lambda q: .052 if q[1] < ZF - .01 and abs(q[0]) < FIM_F - .01 else .012,
                       matborda=lambda q: BRI if z0 + .01 < q[1] < ZF - .01 and abs(q[0]) < FIM_F - .01 else PINT))
    for b, m in zip(bocas, mats):
        guarda(nome, casca(g, denso(borracha(b, .006), .05), m, grade=(.06, .05), borda=False))
        if m == GRADE: guarda(nome, casca(recuada(f, prof + .014), denso(borracha(b, .010), .05), FOS, grade=(.08, .06), borda=False))       # a tela é vazada
    for b in lado2(PISCA): guarda(nome, casca(recuada(f, .052), borracha(b, .003), FOS, grade=(.08, .06), borda=False))
    grade_cima((nome, grade_estilo)); return f


def denso_meia(c, passo=.03):
    c = A([p[:2] for p in c], float); out = [c[0]]
    for a, b in zip(c[:-1], c[1:]): n = max(int(np.linalg.norm(b - a) / passo), 1); out += [a + (b - a) * i / n for i in range(1, n + 1)]
    return A(out)


def moldura(f, boca, dentro_, fora_, av, mat, fundo=.03):
    """Aro saliente em volta de uma boca."""
    def g(q): P, N, D = f(q); return P + N * av, N, D
    return casca(g, denso(borracha(boca, fora_), .035), mat, furos=[denso(borracha(boca, -dentro_), .035)], grade=(.05, .03), quina=.003, fundo=lambda q: fundo)


def divisoria(f, s, z0, z1, prof, larg, esp, mat):
    """Lâmina vertical dentro de uma boca."""
    z = np.linspace(z0, z1, 7); P, _, D = f(np.c_[np.full(7, s), z]); D = unit(D * (1, 1, 0)); L = np.c_[-D[:, 1], D[:, 0], 0 * z]; a = P + D * prof; b = a + D * larg
    return perfilado(np.stack([b - L * esp, a - L * esp, a - L * esp * .4 - D * esp * .6, a + L * esp * .4 - D * esp * .6, a + L * esp, b + L * esp]), mat, -D, tampas=False)


BX = lambda pts: polilinha(sx(TF, pts), arco=5)
rel = lambda a, b, v: suave(a, b, v)

# ---- Roush: boca trapezoidal com moldura preta e os faróis de neblina dentro dela; três guelras em cada canto
F_ROUSH = 'Para_Choque_Dianteiro_Roush'
d = lambda s, z: .012 * rel(.40, .27, z) * (1 - rel(.55, .75, s)) - .010 * rel(.52, .58, s) * (1 - rel(.70, .80, s)) * rel(.40, .36, z)
bR = simetrica(BX([(0, .400), (.49, .394, .022), (.535, .372, .014), (.478, .268, .022), (0, .262)]))
guelras = [polilinha(A([(sx(TF, [(x, 0)])[0][0] + dx, z, .006) for dx, z in ((0, .283), (.022, .281), (.034, .372), (.012, .374))]), arco=3) for x in (.625, .68, .735)]
fR = frente_nova(F_ROUSH, d, [bR] + [c for g in guelras for c in (g, espelha2(g))], [GRADE] + [FOS] * 6, 'barras')
guarda(F_ROUSH, moldura(fR, bR, .013, .010, .005, BRI, .04))
for z in (.300, .333, .366): guarda(F_ROUSH, barra(fR, -.37, .37, z, .012, .030, .0045, BRI))
for lado in (1, -1):
    s = float(TF.s_do_x(.448)) * lado; p = fR(A([[s, .333]]))[0][0]; c = (p[0], p[2]); y = p[1]
    guarda(F_ROUSH, tubo(c, .049, .040, y + .055, y + .006, BRI, 24, y + .030), disco(c, .041, y + .024, -1, PRATA, 20, -.012), disco(c, .0405, y + .012, -1, LENTE, 20))
    for ds in (-.066,): guarda(F_ROUSH, divisoria(fR, s + ds * lado, .268, .394, .008, .044, .004, BRI))

# ---- Saleen Black Label: boca baixa enorme em tela, entradas grandes nos cantos e a faixa preta que liga a grade aos faróis
F_SAL = 'Para_Choque_Dianteiro_Saleen'
d = lambda s, z: .016 * rel(.408, .426, z) * (1 - rel(.432, .456, z)) * (1 - rel(.46, .55, s)) + .008 * rel(.30, .25, z)
bS = simetrica(BX([(0, .408), (.46, .402, .020), (.515, .378, .016), (.545, .270, .014), (0, .260)]))
cS = BX([(.590, .372, .012), (.803, .381, .012), (.835, .290, .016), (.605, .268, .014)])
fS = frente_nova(F_SAL, d, [bS, cS, espelha2(cS)], [GRADE, GRADE, GRADE], 'regua')
guarda(F_SAL, moldura(fS, bS, .009, .004, .003, PRATA, .03), moldura(fS, cS, .008, .004, .003, BRI), moldura(fS, espelha2(cS), .008, .004, .003, BRI))
for x in (-.36, -.12, .12, .36): s = float(TF.s_do_x(abs(x))) * np.sign(x); guarda(F_SAL, divisoria(fS, s, .264, .402, .006, .048, .005, BRI))
guarda(F_SAL, barra(fS, float(TF.s_do_x(.61)), float(TF.s_do_x(.815)), .322, .010, .034, .005, BRI, 9), barra(fS, -float(TF.s_do_x(.815)), -float(TF.s_do_x(.61)), .322, .010, .034, .005, BRI, 9))
# faixa preta: chapa fina colada entre a boca da grade e o farol
PC = [(.5575, .594, .006), (.503, .681, .006), (.549, .698, .004), (.587, .655, .004), (.624, .616, .006)]
g_ = np.stack(np.meshgrid(np.linspace(.50, .63, 30), np.linspace(.59, .70, 26)), -1).reshape(-1, 2); g_ = g_[dentro(polilinha(PC), g_)]
y_ = A([toca(DIANT, (x, -3, z), (0, 1, 0))[1] for x, z in g_]); q_ = lambda q: np.c_[np.ones(len(q)), np.abs(q[:, 0]), q[:, 1], q[:, 0]**2, q[:, 1]**2, np.abs(q[:, 0]) * q[:, 1]]; ok = ~np.isnan(y_)
for k in range(4): cf = np.linalg.lstsq(q_(g_[ok]), y_[ok], rcond=None)[0]; e_ = np.abs(q_(g_) @ cf - y_); ok = e_ < max(.002, 2 * np.nanmedian(e_))
sobra = float(np.nanmax((q_(g_) @ cf - y_)[ok]))       # quanto a chapa passa à frente da curva ajustada


def colada(q):
    q = np.asarray(q, float); y = lambda a, b: q_(np.c_[a, b]) @ cf; x, z = q[:, 0], q[:, 1]; h = .003
    n = unit(np.c_[(y(x + h, z) - y(x - h, z)) / (2 * h), -np.ones(len(q)), (y(x, z + h) - y(x, z - h)) / (2 * h)]); return np.c_[x, y(x, z) - sobra - .002, z], n, -n


for k in (1, -1):
    c = polilinha(PC, arco=3) * (k, 1)
    guarda(F_SAL, casca(colada, denso(c, .025), BRI, grade=(.03, .03), quina=.002, fundo=lambda q: .009))

# ---- GT350 (como os kits "Type-GR" da Anderson): boca central sextavada, "presas" inclinadas dos lados e tomadas em tela nos cantos
F_GT = 'Para_Choque_Dianteiro_GT350'
def d(s, z):
    presa = rel(.350, .392, s) * (1 - rel(.545, .580, s)) * rel(.418, .395, z) * (1 - rel(.262, .245, z))
    return .026 * presa - .012 * rel(.575, .62, s) * (1 - rel(.80, .86, s)) * rel(.390, .365, z) + .010 * rel(.29, .25, z) * (1 - rel(.6, .8, s))
bG = simetrica(BX([(0, .404), (.335, .399, .016), (.402, .335, .020), (.352, .262, .016), (0, .256)]))
cG = BX([(.548, .374, .012), (.800, .384, .014), (.822, .300, .016), (.742, .272, .02), (.585, .272, .014)])
presa = BX([(.412, .394, .006), (.500, .390, .008), (.528, .370, .006), (.542, .270, .008), (.385, .264, .010), (.428, .334, .016)])
fG = frente_nova(F_GT, d, [bG, cG, espelha2(cG)], [GRADE, GRADE, GRADE], 'tela', vaos=[borracha(presa, -.012), borracha(espelha2(presa), -.012)], linhas_s=(.27, .31, .35, .39))
guarda(F_GT, moldura(fG, bG, .010, .006, .004, BRI), moldura(fG, cG, .009, .005, .004, BRI), moldura(fG, espelha2(cG), .009, .005, .004, BRI))
guarda(F_GT, barra(fG, -.352, .352, .300, .008, .040, .008, BRI))
for c in (presa, espelha2(presa)):
    c = borracha(c, -.006); guarda(F_GT, casca(lambda q: (lambda r: (r[0] + r[1] * .0045, r[1], r[2]))(fG(q)), denso(c, .03), PRATA, grade=(.035, .025), quina=.003, fundo=lambda q: .010))


# ================================================================================================ SPLITTERS
def lamina(volta, perfil, mats, n=73, ate=1.0, ponta=None, tampas=True):
    """Perfil (para fora, z) varrido no contorno. perfil(a) recebe a = |s|/fim e devolve a lista de pontos."""
    s = volta.fim * ate * np.sin(np.linspace(-1, 1, n) * 1.25) / math.sin(1.25); P, N = volta(s)
    c = A([perfil(abs(v) / volta.fim) for v in s]); X = P[:, None] + N[:, None] * c[..., :1]
    return perfilado(np.concatenate([X, c[..., 1:]], 2).transpose(1, 0, 2), mats, np.c_[N, np.full(n, .3)], tampas=tampas, vinco=30)


def cerca(volta, a, o0, o1, poli, esp, mat):
    """Placa vertical na ponta da lâmina, no plano que sai do para-choque: poli = [(fração para fora, z)]."""
    M = Malha()
    for k in (1, -1):
        P, N = volta(A([a * volta.fim * k])); p, n = P[0], N[0]; t = A([-n[1], n[0]]); q = A(poli, float); o = o0 + (o1 - o0) * q[:, 0]
        ch = solido(np.c_[o, q[:, 1]], -esp / 2, esp / 2, mat); v = ch.verts(); nn = A(ch.n)
        R = lambda w: np.c_[w[:, :1] * t + w[:, 1:2] * n, w[:, 2]]; det = t[0] * n[1] - t[1] * n[0]
        M.junta(R(v) + np.r_[p, 0], [f if det > 0 else f[::-1] for f in ch.f], mat, R(v) * 0)      # normais logo abaixo
        j = len(M.n) - len(ch.n); z = 0
        for f in ch.f: w = R(nn[z:z + len(f)]); M.n[j:j + len(f)] = list(w if det > 0 else w[::-1]); j += len(f); z += len(f)
    return M


def labio(ext, z1, z0, sobe=lambda a: 0, desce=lambda a: 0, riser=.246):
    """Seção do splitter: aba que encosta no para-choque, lâmina e fundo."""
    def p(a):
        e, h, b = ext(a), sobe(a), desce(a); zt, zb = z1 + h - b, z0 + h - b
        return [(-.030, riser), (.003, riser - .001), (.007, riser - .007), (.009, z1 + .008), (.016, z1 + .002 + h * .1), (e - .55 * (e - .016), (z1 + zt) / 2), (e - .004, zt), (e, zt - .004), (e, zb + .003), (e - .004, zb), (e * .35, zb - h * .8), (-.12, z0 - b)]
    return p


# RTR Spec 5: queixo preto com lâmina longa e cercas nas pontas
S5 = 'Splitter_RTR'
guarda(S5, lamina(BF, labio(lambda a: .072 + .016 * suave(.72, .95, a) - .010 * suave(.96, 1.0, a), .200, .184), [BRI] * 11))
guarda(S5, cerca(BF, .955, .002, .086, [(0, .186), (1.0, .186), (1.0, .222), (.82, .262), (.10, .290), (0, .290)], .006, BRI))
for x in (.30,):       # tirantes de aço presos no queixo
    for k in (1, -1):
        s = float(BF.s_do_x(x)) * k; P, N = BF(A([s])); a = np.r_[P[0] + N[0] * .058, .199]; b = np.r_[P[0] + N[0] * .008, .240]; u = unit(b - a); v = unit(np.cross(u, (1, 0, 0))); w = np.cross(u, v)
        t = np.linspace(0, 2 * math.pi, 9)[:-1]; o = np.outer(np.cos(t), v) + np.outer(np.sin(t), w); guarda(S5, perfilado(np.stack([a + o * .0032, b + o * .0032]), ACO, o, fechada=True), parafuso(a, (0, 0, 1), .007))
# Anderson Composites Type-AR: carbono, curto no centro, com as pontas levantadas
SA = 'Splitter_Anderson'
guarda(SA, lamina(BF, labio(lambda a: .046 + .020 * suave(.55, .85, a), .206, .194, lambda a: .046 * suave(.80, 1.0, a)), [CARB] * 11))
# Liberty Walk: degrau pintado, lâmina larga de carbono com bico central e aletas nos cantos, tudo parafusado
SL = 'Splitter_Liberty_Walk'
bico = lambda a: .020 * (1 - suave(.10, .19, a))
guarda(SL, lamina(BF, lambda a: [(-.030, .246), (.004, .245), (.014, .238), (.030 + bico(a), .212), (.030 + bico(a), .202), (-.01, .202)], [PINT] * 5))
guarda(SL, lamina(BF, lambda a: [(-.02, .203), (.092 + bico(a) + .012 * suave(.7, .9, a), .203), (.096 + bico(a) + .012 * suave(.7, .9, a), .199), (.096 + bico(a) + .012 * suave(.7, .9, a), .189), (.090 + bico(a), .186), (-.12, .184)], [CARB] * 5))
guarda(SL, cerca(BF, .93, .012, .104, [(0, .200), (1.0, .200), (.93, .225), (.30, .285), (0, .290)], .007, CARB), cerca(BF, .70, .020, .092, [(0, .200), (1.0, .200), (.55, .236), (0, .240)], .006, CARB))
for x in (.16, .36, .56, .72):
    for k in (1, -1): P, N = BF(A([float(BF.s_do_x(x)) * k])); guarda(SL, parafuso(np.r_[P[0] + N[0] * .062, .203], (0, 0, 1)))


# ================================================================================================ SAIAS LATERAIS
YS = np.linspace(-1.050, .868, 49)
xs = A([np.nanmax([toca(LATARIA, (2, y, z), (-1, 0, 0))[0] for z in (.215, .225, .235, .245)] + [.80]) for y in np.clip(YS, -1.02, .84)])
xs = np.where(xs < .82, np.nan, xs); ok = ~np.isnan(xs); xs = np.interp(YS, YS[ok], xs[ok]); xs = np.convolve(np.pad(xs, 3, 'edge'), np.ones(7) / 7, 'valid')
SOLEIRA = lambda y: np.interp(y, YS, xs)


def saia(nome, perfil, mats, ys=YS, vinco=30):
    """Perfil (para fora da soleira, z) varrido ao longo do carro, nos dois lados."""
    P = A([[(SOLEIRA(y) + o, y, z) for o, z in perfil((y - ys[0]) / (ys[-1] - ys[0]))] for y in ys]).transpose(1, 0, 2)
    m = perfilado(P, mats, A([1., 0, .3]), tampas=True, vinco=vinco); guarda(nome, m, m.espelho())


def placa_x(nome, poli, y, esp, mat, x0):
    """Aleta em pé na lateral: poli = [(para fora, z)] num plano y constante."""
    q = A(poli, float); ch = solido(np.c_[q[:, 0] + x0, q[:, 1]], -esp / 2, esp / 2, mat); v = ch.verts(); G = lambda w: np.c_[w[:, 1], w[:, 0], w[:, 2]]
    M = Malha(); M.junta(G(v) + (0, y, 0), [f[::-1] for f in ch.f], mat, G(v) * 0); z = 0
    M.n = []; nn = A(ch.n)
    for f in ch.f: M.n.extend(G(nn[z:z + len(f)])[::-1]); z += len(f)
    guarda(nome, M, M.espelho())


# Roush: "aero foil" preto fosco, curvo, com a ponta traseira virada para cima
def p(t):
    e = .030 + .016 * suave(.55, .95, t); h = .060 * suave(.84, 1.0, t)**1.3
    return [(-.050, .246), (.003, .246), (.007, .240), (.010, .205 + h * .15), (.018, .192 + h * .3), (e, .186 + h), (e + .003, .182 + h), (e, .177 + h * .95), (.008, .172 + h * .1), (-.10, .165)]
saia('Saias_Roush', p, [FOS] * 9)
# Anderson Type-AR: carbono em dois degraus com aleta antes da roda traseira
def p(t):
    e = .048 + .010 * suave(0, .12, t) * (1 - suave(.88, 1, t))
    return [(-.050, .247), (.003, .247), (.008, .241), (.012, .216), (.028, .209), (.031, .196), (e, .191), (e + .002, .187), (e + .002, .180), (e - .003, .177), (-.10, .166)]
saia('Saias_Anderson', p, [CARB] * 10)
placa_x('Saias_Anderson', [(0, .186), (.055, .186), (.052, .205), (.012, .252), (0, .250)], .78, .007, CARB, float(SOLEIRA(.78)))
# Liberty Walk: soleira pintada com aba inclinada e "side diffuser" de carbono plano, parafusado
def p(t): k = .006 * suave(0, .1, t); return [(-.050, .248), (.003, .248), (.010, .243), (.034 + k, .206), (.034 + k, .186), (-.02, .186)]
saia('Saias_Liberty_Walk', p, [PINT] * 5)
def p(t): e = .086 - .040 * (1 - suave(0, .10, t)); return [(-.02, .187), (e - .004, .187), (e, .183), (e, .175), (e - .005, .171), (-.12, .169)]
saia('Saias_Liberty_Walk', p, [CARB] * 5)
for y in np.linspace(-.80, .66, 6): m = parafuso(A([float(SOLEIRA(y)) + .062, y, .187]), (0, 0, 1)); guarda('Saias_Liberty_Walk', m, m.espelho())
placa_x('Saias_Liberty_Walk', [(.020, .183), (.082, .183), (.080, .200), (.055, .232), (.014, .238)], .80, .007, CARB, float(SOLEIRA(.80)))
# Clinched: saia larga pintada, contínua entre um para-lama alargado e o outro, com vinco e base preta
def p(t):
    e = .056 + .022 * (1 - suave(0, .22, t)) + .022 * suave(.74, 1.0, t)
    return [(-.050, .249), (.004, .249), (.010, .2475), (e - .012, .236), (e, .226), (e + .003, .215), (e - .006, .206), (e - .006, .190)]
saia('Saias_Clinched', p, [PINT] * 7, vinco=34)
def p(t):
    e = .056 + .022 * (1 - suave(0, .22, t)) + .022 * suave(.74, 1.0, t); return [(e - .02, .191), (e + .006, .191), (e + .009, .187), (e + .009, .179), (e + .004, .176), (-.10, .168)]
saia('Saias_Clinched', p, [FOS] * 5)


# ================================================================================================ TRASEIRA
FIM_T = TT.fim
STX = lambda x: math.copysign(float(TT.s_do_x(abs(x))), x)
TX = lambda pts: polilinha(sx(TT, pts), arco=5)
REC_T = lambda s, z: -.012 - .35 * np.clip(.46 - z, 0, None) + .062 * np.clip((.46 - z) / .21, 0, 1) - .009 * suave(.435, .462, z)        # em relação à fachada do para-choque novo
VERM = TX([(.474, .4335, .003), (.500, .408, .010), (.716, .3985, .003), (.690, .4315, .012)])
RE = [(-.152, .3265), (.152, .3265), (.146, .3835), (-.146, .3835)]
fT0 = fachada(TT, BT, ZT, PT, INC_T, curva=1.7)
ESCAPE = lambda x, r, z=.315: A([(STX(x) + r * math.cos(t), z + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 24, endpoint=False)])


def valance(nome, mat, contorno, furos=(), extra=lambda s, z: 0 * s, passo=(.05, .035)):
    """Painel baixo da traseira, atrás da borda do para-choque, com os furos das luzes e dos escapes."""
    f = fachada(TT, BT, ZT, PT, INC_T, lambda s, z: REC_T(s, z) + extra(s, z), curva=1.7)
    F = [denso(c, .03) for c in furos]
    guarda(nome, casca(f, denso(contorno, .035), mat, furos=F, grade=passo, quina=.004, fundo=lambda q: .035))
    for c in F: guarda(nome, casca(recuada(f, .050), borracha(c, .006), FOS, grade=(.08, .06), borda=False)) if len(c) != 24 else None
    return f


def aleta(nome, x, mat, y_topo, alto=.40, ponta=2.415, baixo=.196, esp=.007, frente_=1.93, corte=.0):
    """Aleta vertical do difusor."""
    dy = float(np.interp(abs(x), TT.p[:300, 0], TT.p[:300, 1]) - TT.p[0, 1])
    q = [(y_topo + dy - .05, alto), (y_topo + dy + .004, alto), (ponta + dy - .012, .262 + corte), (ponta + dy, .240), (ponta + dy - .010, baixo + .006), (ponta + dy - .03, baixo), (frente_, baixo), (frente_, baixo + .03), (y_topo + dy - .10, .262)]
    guarda(nome, solido(q, x - esp / 2, x + esp / 2, mat))


def rampa(nome, x1, mat, y0=2.325, z0=.330, y1=1.72, z1=.205, abre=.05):
    """Fundo inclinado do difusor, entre as aletas."""
    n = 13; y = np.linspace(y0, y1, n); t = (y0 - y) / (y0 - y1); z = z0 + (z1 - z0) * (1 - (1 - t)**1.8); x = x1 + abre * (1 - t)
    X = np.linspace(-1, 1, 15); P = A([[(u * a, b - .16 * (u * a)**2 * (1 - k), c) for u in X] for a, b, c, k in zip(x, y, z, t)])
    guarda(nome, perfilado(P, mat, A([0, .3, -1.])))


def canto(nome, mat, ext=.030, x0=.735, z=.252, sobe=.0, esp=.012, ate=1.0):
    """Lábio sob o canto do para-choque traseiro, até a caixa de roda."""
    a0 = float(BT.s_do_x(x0 - .03)); s = np.linspace(a0, BT.fim * ate, 22); P, N = BT(s); t = (s - a0) / (s[-1] - a0); e = .008 + (ext - .008) * suave(0, .30, t); h = z + sobe * (1 - suave(0, .4, t))
    z2 = h - esp
    R = [(-.05 + 0 * e, h + .010), (.004 + 0 * e, h + .010), (.007 + 0 * e, h + .002), (e - .003, h), (e, h - .004), (e, z2 + .003), (e - .004, z2), (-.06 + 0 * e, z2)]
    G = A([np.c_[P + N * o[:, None], np.broadcast_to(c, len(s))] for o, c in R]); m = perfilado(G, mat, np.c_[N, np.full(len(s), .3)], tampas=True, vinco=30); guarda(nome, m, m.espelho())


# contorno do painel sob o para-choque original (passa 1 cm por trás da borda pintada)
V_ORIG = simetrica(denso_meia([(0, .470), (STX(.45), .467), (STX(.62), .463), (STX(.70), .455), (STX(.745), .425), (STX(.785), .355), (STX(.815), .312), (STX(.83), .270), (STX(.70), .254), (STX(.56), .250), (0, .290)]))
FUROS = [RE, VERM, espelha2(VERM)]

# ---- Anderson Type-AR: carbono, quatro aletas longas
D = 'Difusor_Anderson'
valance(D, CARB, V_ORIG, FUROS + [ESCAPE(.62, .062), ESCAPE(-.62, .062)])
rampa(D, .47, CARB)
for x in (.115, .27, .43): aleta(D, x, CARB, 2.335, .385); aleta(D, -x, CARB, 2.335, .385)
canto(D, CARB, .026)
# ---- GT350R: preto, seis aletas curtas e quatro ponteiras
D = 'Difusor_GT350R'
valance(D, BRI, V_ORIG, FUROS + [ESCAPE(.62, .062), ESCAPE(-.62, .062), ESCAPE(.488, .058, .322), ESCAPE(-.488, .058, .322)])
rampa(D, .38, FOS)
for x in (.07, .20, .335): aleta(D, x, BRI, 2.330, .330, 2.395, .200, .009); aleta(D, -x, BRI, 2.330, .330, 2.395, .200, .009)
canto(D, BRI, .034, esp=.014)
def ponteira(nome, x, z=.318, y1=2.262, r=.046):
    for k in (1, -1): guarda(nome, tubo((x * k, z), r, r - .004, 2.05, y1, ACO, 24, y1 - .09), disco((x * k, z), r - .003, y1 - .088, 1, FOS, 24, 0))
ponteira(D, .488, .322)
# ---- Liberty Walk: prancha parafusada, aletas altas com ponta e luz central
D = 'Difusor_Liberty_Walk'
valance(D, FOS, V_ORIG, FUROS + [ESCAPE(.62, .062), ESCAPE(-.62, .062)])
rampa(D, .50, CARB, z0=.300)
for x in (.105, .33, .50): aleta(D, x, CARB, 2.330, .372 if x < .45 else .300, 2.455, .180, .008, corte=.012); aleta(D, -x, CARB, 2.330, .372 if x < .45 else .300, 2.455, .180, .008, corte=.012)
yb = 2.352
guarda(D, solido([(yb - .05, .232), (yb + .022, .232), (yb + .030, .240), (yb + .030, .300), (yb + .022, .308), (yb - .05, .308)], -.046, .046, BRI), solido([(yb + .02, .242), (yb + .0335, .242), (yb + .0335, .298), (yb + .02, .298)], -.036, .036, REFL))
canto(D, CARB, .042, esp=.010)
for x in (.215, .42):
    for k in (1, -1): p_, n_, _ = fachada(TT, BT, ZT, PT, INC_T, REC_T, curva=1.7)(A([[STX(x) * k, .345]])); guarda(D, parafuso(p_[0], n_[0], .007))


# ---- para-choques traseiros (com difusor próprio)
def traseira_nova(nome, desloca, borda, zs):
    f = fachada(TT, BT, ZT, PT, INC_T, desloca, curva=1.7, nt=NOR_T)
    guarda(nome, recorta('Para_Choque_Traseiro', ZT))
    guarda(nome, casca(f, simetrica(denso_meia([(0, ZT + EMENDA), (FIM_T, ZT + EMENDA), (FIM_T, PT)] + borda)), PINT, extras=linhas(zs, -FIM_T + .02, FIM_T - .02, .035), grade=(.045, .028), quina=.005, fundo=lambda q: .030 if q[1] < ZT - .01 and abs(q[0]) < FIM_T - .01 else .012))
    return f

# Saleen Black Label: saia pintada até embaixo, com um grande recorte trapezoidal preto e quatro aletas
P = 'Para_Choque_Traseiro_Saleen'
bT = [(STX(.80), PT), (STX(.735), .268), (STX(.700), .395), (STX(.665), .428), (0, .436)]
traseira_nova(P, lambda s, z: .010 * suave(.47, .44, z) * (1 - suave(.70, .85, s)) + .010 * suave(.33, .27, z) * suave(.74, .82, s), bT, (.471, .4625, .454, .446))
V = simetrica(denso_meia([(0, .447), (STX(.67), .440), (STX(.712), .402), (STX(.748), .262), (STX(.56), .250), (0, .290)]))
valance(P, BRI, V, [RE, VERM, espelha2(VERM), ESCAPE(.62, .064), ESCAPE(-.62, .064)])
rampa(P, .47, FOS)
for x in (.165, .40): aleta(P, x, BRI, 2.335, .410, 2.425, .192, .010); aleta(P, -x, BRI, 2.335, .410, 2.425, .192, .010)
canto(P, BRI, .036, .74, .250, 0, .014)
# GT350R: borda alta, painel de ponta a ponta com ponteiras quádruplas, aletas e saídas de ar nos cantos
P = 'Para_Choque_Traseiro_GT350R'
bT = [(STX(.86), PT), (STX(.835), .292), (STX(.800), .345), (STX(.775), .405), (STX(.735), .442), (0, .452)]
traseira_nova(P, lambda s, z: .009 * suave(.490, .452, z) * (1 - suave(.72, .82, s)) + .006 * suave(.80, .84, s) * suave(.36, .30, z), bT, (.480, .465))
V = simetrica(denso_meia([(0, .464), (STX(.74), .454), (STX(.787), .412), (STX(.812), .350), (STX(.848), .292), (STX(.852), .262), (STX(.56), .250), (0, .290)]))
valance(P, BRI, V, [RE, VERM, espelha2(VERM), ESCAPE(.62, .062), ESCAPE(-.62, .062), ESCAPE(.488, .058, .322), ESCAPE(-.488, .058, .322)])
rampa(P, .39, CARB, z0=.318)
for x in (.075, .215, .355): aleta(P, x, CARB, 2.332, .340, 2.430, .190, .007); aleta(P, -x, CARB, 2.332, .340, 2.430, .190, .007)
ponteira(P, .488, .322)
canto(P, CARB, .046, .70, .250, 0, .011)


# ================================================================================================ AEROFÓLIOS
def tampo(x, y):
    z = toca(TAMPA, (abs(x), y, 1.6), (0, 0, -1))[2]; return z
borda_y = lambda x: 2.236 - .30 * np.abs(x)**2.2
XT = np.linspace(-.72, .72, 49)


def z_tampa(x, y):
    """Altura da tampa/lateral, sem cair depois da borda."""
    for k in range(40):
        z = tampo(x, y - k * .004)
        if not np.isnan(z) and z > .955: return z
    return 1.0


def asa(nome, mat, x, corda, z, y_fuga, ang, esp=.11, cava=.05, tampas=True, gurney=0, n=9):
    """Asa de perfil invertido: por estação x, corda, altura do bordo de fuga, y dele e ângulo (rad)."""
    t = (1 - np.cos(np.linspace(0, math.pi, n))) / 2; e = 5 * esp * (.2969 * np.sqrt(t) - .126 * t - .3516 * t**2 + .2843 * t**3 - .1015 * t**4)
    m = -cava * 4 * t * (1 - t); sup, inf = np.c_[t, m + e], np.c_[t, m - e]; anel = np.vstack([sup[::-1], inf[1:]])        # bordo de fuga -> ataque por cima -> fuga
    P = []
    for X, c, zz, yy, a in zip(x, corda, z, y_fuga, ang):
        u = (anel[:, 0] - 1) * c; w = anel[:, 1] * c; P.append(np.c_[np.full(len(anel), X), yy + u * math.cos(a) - w * math.sin(a), zz + u * math.sin(a) + w * math.cos(a)])
    G = A(P).transpose(1, 0, 2); G = np.concatenate([G, G[:1]]); m = perfilado(G, mat, A([0, 0, 1.]), tampas=False)      # orientação pela face de cima (primeiras linhas)
    guarda(nome, _para_fora(m))
    if tampas:
        for i, k in ((0, -1), (-1, 1)):
            q = G[:-1, i]; f = tuple(range(len(q))); nn = np.cross(q[2] - q[0], q[-3] - q[0]); f = f if nn[0] * k > 0 else f[::-1]
            guarda(nome, Malha().junta(q, [f], mat, np.tile(A([k, 0, 0.]), (len(q), 1))))
    if gurney:
        F = A(P)[:, 0]; Y, Z = A([0, 1., 0]), A([0, 0, 1.]); guarda(nome, perfilado(np.stack([F - Y * .003, F - Y * .003 + Z * gurney, F + Y * .001 + Z * gurney, F + Y * .001 - Z * .002]), mat, A([0, 0, 1.]), tampas=True))
    return A(P)


def _para_fora(m):
    """Malha fechada com as faces todas para o mesmo lado: vira tudo se o volume der negativo."""
    v = m.verts(); vol = sum(v[f[0]] @ np.cross(v[f[a]], v[f[a + 1]]) for f in m.f for a in range(1, len(f) - 1))
    if vol < 0:
        k = 0; n = A(m.n); ns = []
        for f in m.f: ns.extend(-n[k:k + len(f)][::-1]); k += len(f)
        m.f = [f[::-1] for f in m.f]; m.n = ns
    return m


# Roush / Saleen: aerofólio pintado sobre pedestais, com as pontas descendo até a lateral
W = 'Aerofolio_Roush'
x = np.linspace(-.735, .735, 57); ax = np.abs(x); q = suave(.56, .725, ax); yf = borda_y(ax * .93) + .050 - .02 * q
zl = A([z_tampa(a, b - .10) for a, b in zip(ax, yf)]); zl = np.convolve(np.pad(zl, 4, 'edge'), np.ones(9) / 9, 'valid')
alto = .098 * (1 - q) + .016 * q
asa(W, PINT, x, .185 - .015 * q, zl + alto, yf, np.full(57, .13) - .05 * q, .15, .03)
for k in (.27, -.27):
    y1 = float(borda_y(k)) + .02; z0 = z_tampa(k, y1 - .12); guarda(W, solido([(y1 - .165, z0 - .012), (y1 - .040, z0 - .012), (y1 - .010, z0 + .066), (y1 - .105, z0 + .052)], k - .016, k + .016, PINT, .005))
# Liberty Walk / Clinched: rabo de pato de ponta a ponta, parafusado na tampa
W = 'Aerofolio_Ducktail'
xd = np.linspace(-.735, .735, 53); LIN = []
for X in xd:
    a = abs(X); f = 1 - .55 * suave(.60, .735, a); yb = float(borda_y(a)); y0 = yb - .225 + .06 * suave(.55, .735, a); L = []
    for t in np.linspace(0, 1, 7)[:4]: Y = y0 + (yb - .035 - y0) * t; L.append((X, Y, z_tampa(a, Y) + .0025 + .006 * min(t * 3, 1) + .062 * f * t**2.2))
    zt = L[-1][2]; yq = yb + .066
    L += [(X, yb + .015, zt + .034 * f), (X, yq - .006, zt + .072 * f), (X, yq, zt + .073 * f), (X, yq + .003, zt + .066 * f), (X, yq - .010, zt + .046 * f), (X, yb + .012, z_tampa(a, yb - .02) - .008), (X, yb - .012, z_tampa(a, yb - .02) - .022)]
    LIN.append([(X, y0 - .004, z_tampa(a, y0) - .004)] + L)
G = A(LIN).transpose(1, 0, 2)
guarda(W, perfilado(G, [PINT] * (len(G) - 1), A([0, .25, 1.]), tampas=False, vinco=40))
for i, k in ((0, -1), (-1, 1)):
    q = G[:, i]; T = _tri(q[:, 1:]); g = np.cross(q[T[0][1]] - q[T[0][0]], q[T[0][2]] - q[T[0][0]])[0]; guarda(W, Malha().junta(q, [t if g * k > 0 else t[::-1] for t in T], PINT, np.tile(A([k, 0, 0.]), (len(q), 1))))
for X in (.08, .24, .40, .55):
    for k in (1, -1): Y = float(borda_y(X)) - .200; guarda(W, parafuso(A([X * k, Y, z_tampa(X, Y) + .004]), (0, -.1, 1), .007))
# GT350R: lâmina de carbono fina, baixa no meio, com as pontas subindo e indo para a frente sobre dois apoios
W = 'Aerofolio_GT350R'
x = np.linspace(-.725, .725, 53); ax = np.abs(x); q = suave(.40, .725, ax); yf = borda_y(ax * .9) + .085 - .035 * q
zc = z_tampa(0, 2.12); asa(W, CARB, x, .205 - .045 * q, zc + .078 + .058 * q, yf, .20 - .04 * q, .085, .07, gurney=.012)
for k in (1, -1):
    X = .640 * k; y1 = float(borda_y(.64)); z0 = z_tampa(.64, y1 - .07); guarda(W, solido([(y1 - .150, z0 - .010), (y1 - .025, z0 - .012), (y1 + .000, z0 + .130), (y1 - .080, z0 + .116)], X - .006, X + .006, BRI, .003))
# GT Wing: asa alta de corrida, suportes "pescoço de cisne" e placas nas pontas
W = 'Aerofolio_GT_Wing'
x = np.linspace(-.815, .815, 45); ax = np.abs(x); c3 = suave(.62, .22, ax)
B = asa(W, CARB, x, .245 + .045 * c3, 1.350 - .020 * c3, 2.385 + .010 * c3, .16 + .06 * c3, .12, .06, gurney=.014)
for k in (1, -1):
    X = .815 * k; guarda(W, solido([(2.095, 1.235), (2.375, 1.235), (2.405, 1.262), (2.420, 1.420), (2.395, 1.432), (2.150, 1.378), (2.095, 1.330)], X - .003, X + .003, CARB, .0015))
    X = .330 * k; y1 = float(borda_y(.33)); z0 = z_tampa(.33, y1 - .12)
    guarda(W, solido([(y1 - .215, z0 - .006), (y1 - .030, z0 - .010), (y1 - .058, z0 + .040), (y1 - .112, z0 + .111), (y1 - .128, z0 + .182), (y1 - .118, z0 + .237), (y1 - .085, z0 + .278), (y1 - .020, z0 + .294), (y1 + .060, z0 + .299), (y1 + .062, z0 + .316),
                      (y1 - .030, z0 + .314), (y1 - .110, z0 + .295), (y1 - .160, z0 + .245), (y1 - .172, z0 + .182), (y1 - .160, z0 + .103)], X - .004, X + .004, BRI, .0015))
    guarda(W, solido([(y1 - .220, z0 - .008), (y1 - .025, z0 - .012), (y1 - .025, z0 + .000), (y1 - .220, z0 + .006)], X - .030, X + .030, BRI, .002))


# ================================================================================================ ALARGADORES
CH2 = arvore('Para_Choque_Dianteiro', 'Paralama_Esquerdo', 'Porta_Esquerda', 'Carroceria', 'Para_Choque_Traseiro', 'Saias_Laterais', LABIO)
R0 = {'d': (FY, [(0, .392), (30, .380), (70, .370), (110, .372), (150, .388), (180, .400)]), 't': (TY, [(0, .396), (30, .390), (80, .382), (110, .384), (150, .398), (180, .406)])}


def caminho(roda, n=41, z0=.250):
    """Boca da caixa de roda, da frente para trás: ponto (y, z), direção para fora dela e quanto do caminho já passou (0 a 1)."""
    cy, tab = R0[roda]; g = np.linspace(0, 180, n); r = np.interp(g, *zip(*tab)); a = np.radians(g)
    q = np.c_[cy - np.cos(a) * r, EZ + np.sin(a) * r]; o = np.c_[-np.cos(a), np.sin(a)]; m = 5; h = np.linspace(z0, EZ, m, endpoint=False)
    q = np.vstack([np.c_[np.full(m, q[0, 0]), h], q, np.c_[np.full(m, q[-1, 0]), h[::-1]]]); o = np.vstack([np.tile([-1., 0], (m, 1)), o, np.tile([1., 0], (m, 1))])
    return q, o, np.r_[np.linspace(-20, 0, m, endpoint=False), g, np.linspace(200, 180, m, endpoint=False)[::-1]]


def chapa_x(q):
    """x da lataria em cada (y, z); fora dela, o vizinho mais próximo do caminho."""
    x = A([toca(CH2, (2, y, z), (-1, 0, 0))[0] for y, z in q]); x[x < .80] = np.nan; k = np.arange(len(x)); ok = ~np.isnan(x); return np.interp(k, k[ok], x[ok]) if ok.any() else x


def liso(v, n=2): return np.convolve(np.pad(v, n, 'edge'), np.ones(2 * n + 1) / (2 * n + 1), 'valid')


def alargador(nome, roda, largura, sai, secao, mats, para=(), rpar=.5, vinco=30):
    """
    secao: [(u, v)] da raiz para a boca: u = 0 na raiz, 1 na boca; v = fração do quanto a peça sai (sai) sobre a chapa.
    para: graus dos parafusos, à fração rpar da largura.
    """
    q, o, g = caminho(roda); w, e = largura(g), sai(g); L = []; xb = liso(chapa_x(q + o * .006), 1)
    raiz = [q + o * w[:, None] * (1 - u) for u, _ in secao]; X = [liso(chapa_x(r), 1) for r in raiz]
    L.append(np.c_[X[0] - .012, raiz[0] + o * .001])
    for (u, v), r, xx in zip(secao, raiz, X): k = suave(0, 1, u); L.append(np.c_[np.maximum(xx, 0) * (1 - k) + xb * k + v * e + .0018 * (1 - u), r - o * .004 * (u >= 1)])
    boca = L[-1]; L += [boca - np.c_[np.full(len(q), .004), o * .003], boca - np.c_[np.full(len(q), .055) + e * .5, o * .002]]
    G = A(L); m = perfilado(G, mats, np.c_[np.ones(len(q)), o * .4], tampas=False, vinco=vinco); guarda(nome, m, m.espelho())
    for i, k in ((0, -1), (-1, 1)):       # tampas das pontas
        p = G[:, i]; d = A([0, 0, -1.]); T = [(0, j, j + 1) for j in range(1, len(p) - 1)]; v = []
        for t in T: n_ = np.cross(p[t[1]] - p[t[0]], p[t[2]] - p[t[0]]); v.append(t if n_ @ d > 0 else t[::-1])
        c = Malha().junta(p, v, mats, np.tile(d, (len(p), 1))); guarda(nome, c, c.espelho())
    P0 = G[1:len(secao) + 1]
    for gr in para:
        i = np.interp(gr, g, np.arange(len(g))); a, f = int(i), i - int(i); a = min(a, len(g) - 2); col = P0[:, a] * (1 - f) + P0[:, a + 1] * f
        U = A([u for u, _ in secao]); c = A([np.interp(rpar, U, col[:, k]) for k in range(3)]); d = A([np.interp(rpar + .04, U, col[:, k]) for k in range(3)]) - c
        oo = o[a]; tg = A([0, -oo[1], oo[0]]); nn = unit(np.cross(d, tg)); nn = nn if nn[0] > 0 else -nn; m = parafuso(c, nn, .0095); guarda(nome, m, m.espelho())
    return G


# discreto (RTR / Roush): aba preta estreita que acompanha a boca
W = 'Alargadores_RTR'
for r in 'dt': alargador(W, r, lambda g: .046 + 0 * g, lambda g: .022 + 0 * g, [(0, 0), (.12, .12), (.45, .60), (.80, .96), (1, 1)], BRI, range(8, 180, 27), .42, vinco=40)
# Liberty Walk: flange plana rebitada, degrau e face larga; pontas cortadas retas
W = 'Alargadores_Liberty_Walk'
for r in 'dt':
    alargador(W, r, lambda g: .118 + .014 * suave(120, 180, g), lambda g: .070 + 0 * g, [(0, .05), (.015, .10), (.27, .10), (.30, .36), (.74, .92), (.80, 1.0), (1, 1.0)], PINT, range(6, 181, 19), .14, vinco=18)
# Clinched: alargador que cresce para trás da roda, com sulco acompanhando a boca e canto dianteiro integrado
W = 'Alargadores_Clinched'
for r in 'dt':
    lg = (lambda g: .105 + .085 * suave(95, 172, g)) if r == 'd' else (lambda g: .115 + .045 * suave(80, 0, g))
    alargador(W, r, lg, lambda g: .074 + 0 * g, [(0, .02), (.04, .07), (.30, .34), (.55, .70), (.70, .885), (.735, .80), (.765, .80), (.80, .94), (.92, 1.0), (1, 1.0)], PINT, vinco=33)


# ================================================================================================ CAPÔS
passo = .01; GX, GY = np.arange(-.90, .901, passo), np.arange(-2.36, -.70, passo)
Z = A([[toca(CAPO, (abs(a), b, 1.4), (0, 0, -1))[2] for a in GX] for b in GY])
MX, MY = np.meshgrid(np.abs(GX), GY); vent = (MX > .395) & (MX < .665) & (MY > -2.035) & (MY < -1.535)        # rebaixo com a saída de ar original
vazio = np.isnan(Z); borda_ = vazio.copy()
for k in (1, -1): borda_ |= np.roll(vazio, k, 0) | np.roll(vazio, k, 1)       # as dobras da beirada não contam
bom = ~(borda_ | vent)


def base_spline(v, a, b, n):
    """Base cúbica uniforme com n trechos entre a e b."""
    t = (np.asarray(v, float) - a) / (b - a) * n; out = np.zeros((len(t), n + 3)); k = np.clip(np.floor(t).astype(int), 0, n - 1); f = t - k
    for i, w in enumerate(((1 - f)**3 / 6, (3 * f**3 - 6 * f**2 + 4) / 6, (-3 * f**3 + 3 * f**2 + 3 * f + 1) / 6, f**3 / 6)): out[np.arange(len(t)), k + i] = w
    return out


# superfície lisa ajustada à chapa original por mínimos quadrados (sem o rebaixo da saída de ar)
NX, NY = 12, 9; BX_, BY_ = base_spline(GX, GX[0], GX[-1], NX), base_spline(GY, GY[0], GY[-1], NY); I, J = np.nonzero(bom)
B_ = (BY_[I][:, :, None] * BX_[J][:, None, :]).reshape(len(I), -1); D2 = lambda n: np.diff(np.eye(n), 2, axis=0)
Rg = np.vstack([np.kron(np.eye(NY + 3), D2(NX + 3)), np.kron(D2(NY + 3), np.eye(NX + 3))]) * .35
W_ = np.linalg.lstsq(np.vstack([B_, Rg]), np.r_[Z[bom], np.zeros(len(Rg))], rcond=None)[0].reshape(NY + 3, NX + 3); Z0 = BY_ @ W_ @ BX_.T
er = np.where(bom, Z0 - Z, 0); print('capô: ajuste (mm) p95 %.1f máx %.1f' % (np.percentile(np.abs(er[bom]), 95) * 1000, np.abs(er).max() * 1000))
# na beirada segue a chapa original ao milímetro, para as frestas continuarem iguais
E_ = np.where(bom, Z - Z0, np.nan)
for k in range(12):
    V_ = np.stack([np.roll(E_, a, b) for a, b in ((1, 0), (-1, 0), (1, 1), (-1, 1))]); m = np.isnan(E_); c = (~np.isnan(V_)).sum(0); E_ = np.where(m & (c > 0), np.nansum(V_, 0) / np.maximum(c, 1), E_)
E_ = np.nan_to_num(E_); dist = np.full(Z.shape, 99.); dist[vazio] = 0
for k in range(12): dist = np.minimum(dist, np.minimum.reduce([np.roll(dist, a, b) + 1 for a, b in ((1, 0), (-1, 0), (1, 1), (-1, 1))]))
for k in range(6): E_[1:-1, 1:-1] = .5 * E_[1:-1, 1:-1] + .125 * (E_[:-2, 1:-1] + E_[2:, 1:-1] + E_[1:-1, :-2] + E_[1:-1, 2:])
Z0 = Z0 + E_ * (1 - suave(2, 9, dist)) * ~vent


def z_capo(x, y):
    i, j = np.clip((y - GY[0]) / passo, 0, len(GY) - 1.001), np.clip((x - GX[0]) / passo, 0, len(GX) - 1.001); a, b = i.astype(int), j.astype(int); f, g = i - a, j - b
    return (Z0[a, b] * (1 - g) + Z0[a, b + 1] * g) * (1 - f) + (Z0[a + 1, b] * (1 - g) + Z0[a + 1, b + 1] * g) * f


def contorno_capo():
    """Borda do capô original vista de cima (metade esquerda, do centro da frente ao centro de trás)."""
    out = []
    for a in np.radians(np.linspace(0, 180, 300)):
        d = A([math.sin(a), -math.cos(a)]); r = np.arange(.35, 1.2, .002); z = A([toca(CAPO, (d[0] * k, -1.52 + d[1] * k, 1.4), (0, 0, -1))[2] for k in r]); bom = ~np.isnan(z); k = np.max(r[bom]); 
        for h in np.arange(k, k + .002, .0004):
            if not np.isnan(toca(CAPO, (d[0] * h, -1.52 + d[1] * h, 1.4), (0, 0, -1))[2]): k = h
        out.append((d[0] * k, -1.52 + d[1] * k))
    p = A(out); p[0, 0] = p[-1, 0] = 0
    def dp(a, b):
        if b <= a + 1: return []
        t = p[b] - p[a]; h = np.abs(t[0] * (p[a:b, 1] - p[a, 1]) - t[1] * (p[a:b, 0] - p[a, 0])) / np.linalg.norm(t); i = int(np.argmax(h)); return dp(a, a + i) + [a + i] + dp(a + i, b) if h[i] > .0008 else []
    i = [0] + dp(0, len(p) - 1) + [len(p) - 1]; return p[i]


CC = contorno_capo(); CAPO_C = simetrica(denso_meia(CC, .05)); print('contorno do capô', len(CC), 'pontos')


def sup_capo(rel_):
    def f(q):
        q = np.asarray(q, float); z = lambda a, b: z_capo(a, b) + rel_(np.abs(a), b); x, y = q[:, 0], q[:, 1]; h = .006
        n = unit(np.c_[-(z(x + h, y) - z(x - h, y)) / (2 * h), -(z(x, y + h) - z(x, y - h)) / (2 * h), np.ones(len(q))])
        return np.c_[q, z(x, y)], n, np.tile(A([0, 0, -1.]), (len(q), 1))
    return f


def capo(nome, rel_, furos=(), extras=None, grade=(.05, .055)):
    f = sup_capo(rel_); F = [denso(c, .04) for c in furos]
    guarda(nome, casca(f, CAPO_C, PINT, furos=F, extras=extras, grade=grade, quina=.0035, fundo=lambda q: .014 if min(distancia(CAPO_C, A([q]))) < .002 else .030, matborda=lambda q: PINT if min(distancia(CAPO_C, A([q]))) < .002 else BRI))
    for c in F: guarda(nome, casca(lambda q: (lambda r: (r[0] - (0, 0, .028), r[1], r[2]))(f(q)), borracha(c, .004), FOS, grade=(.08, .08), borda=False))
    # forro do capô original, abaixado onde encostaria na chapa nova
    p, n, m = triangulos('Fixo_FordM_Opaque_PlasticRoughBlack_Max1_8'); v = p.reshape(-1, 3).copy(); v[:, 2] = np.minimum(v[:, 2], f(v[:, :2])[0][:, 2] - .036)
    guarda(nome, Malha().junta(v, [(i, i + 1, i + 2) for i in range(0, len(v), 3)], FOS, n.reshape(-1, 3)))
    return f


def persianas(nome, f, c0, c1, n, mat, abre=.010):
    """Palhetas de um extrator: c0, c1 = lados esquerdo e direito [(x, y) da frente, (x, y) de trás]; cada palheta sobe para trás."""
    c0, c1 = A(c0, float), A(c1, float)
    for i in range(n):
        a, b = (i + .02) / n, (i + .80) / n; L = []
        for t, dz in ((a, -.020), (a + (b - a) * .55, -.004), (b, abre), (b, abre - .004), (a + (b - a) * .5, -.010), (a, -.026)):
            e, d = c0[0] + (c0[1] - c0[0]) * t, c1[0] + (c1[1] - c1[0]) * t; q = e + (d - e) * np.linspace(0, 1, 7)[:, None]; P = f(q)[0]; P[:, 2] += dz; L.append(P)
        guarda(nome, perfilado(A(L), mat, A([0, .4, 1.]), tampas=False, vinco=50))


dobra = lambda v, c, l: np.exp(-((v - c) / l)**2)
# Roush: tomada central elevada, aberta para a frente, e dois extratores pretos com quatro palhetas
C = 'Capo_Roush'
ex = polilinha([(.375, -1.665, .018), (.560, -1.640, .018), (.600, -1.235, .018), (.440, -1.215, .018)], arco=4)
f = capo(C, lambda x, y: .012 * (1 - suave(.24, .40, x)) * suave(-2.15, -1.8, y) * (1 - suave(-1.15, -.98, y)), [ex, espelha2(ex)])
for k in (1, -1): persianas(C, f, [(.386 * k, -1.655), (.446 * k, -1.222)], [(.553 * k, -1.632), (.592 * k, -1.243)], 4, BRI); guarda(C, casca(lambda q: (lambda r: (r[0] + r[1] * .003, r[1], r[2]))(f(q)), denso(borracha(ex * (k, 1), .012), .04), BRI, furos=[denso(borracha(ex * (k, 1), -.006), .04)], grade=(.05, .05), quina=.0025, fundo=lambda q: .012))
yc = np.linspace(-1.735, -1.000, 17); t = (yc - yc[0]) / (yc[-1] - yc[0]); alt = .068 * (1 - suave(.25, 1, t)) * (1 - .10 * (1 - suave(0, .12, t))) + .0005; meia = .235 + .045 * t
U = np.r_[-1, -.98, -.95, -.92, -.89, -.85, -.80, -.5, -.2]; U = np.r_[U, 0, -U[::-1]]
pf = lambda u: (1 - suave(.80, 1.0, np.abs(u))) * (1 - .10 * u * u)
G = A([[np.r_[u * m, y, float(z_capo(A([u * m]), A([y]))[0]) + .012 + h * float(pf(u)) - (.012 if abs(u) == 1 else 0)] for y, h, m in zip(yc, alt, meia)] for u in U])
guarda(C, perfilado(G, PINT, A([0, 0, 1.]), vinco=50))
fr = G[:, 0]; den = fr * (1, 1, 1) + A([0, .012, -.0075]); den[:, 0] *= .97; base_ = np.c_[den[:, :2], z_capo(den[:, 0], den[:, 1]) + .010]; den[:, 2] = np.maximum(den[:, 2], base_[:, 2]); fun = den + A([0, .11, -.004]); fb = base_ + A([0, .11, .006])
guarda(C, perfilado(A([fr, fr + (0, -.004, -.003), den, fun]), [PINT, PINT, FOS], A([0, -1., .2]), vinco=20), perfilado(A([fun, fb]), FOS, A([0, -1., 0])), perfilado(A([base_ + (0, -.004, .001), fb]), FOS, A([0, 0, 1.])))
# GT350 (Type-GR da Anderson): bico baixo, dois vincos e um extrator central grande com palhetas
C = 'Capo_GT350'
r_ = lambda x, y: .016 * dobra(x, .285 - .05 * suave(-1.3, -2.1, y), .045) * suave(-2.18, -1.85, y) * (1 - suave(-1.20, -.98, y)) - .008 * (1 - suave(.15, .26, x)) * suave(-2.12, -1.9, y) * (1 - suave(-1.80, -1.74, y)) + .014 * (1 - suave(.18, .30, x)) * suave(-1.62, -1.50, y) * (1 - suave(-1.35, -1.05, y))
ex = simetrica([(0, -1.822), (.165, -1.800), (.178, -1.788), (.232, -1.600), (.222, -1.585), (0, -1.560)])
f = capo(C, r_, [ex], grade=(.036, .045)); persianas(C, f, [(-.168, -1.803), (-.224, -1.575)], [(.168, -1.803), (.224, -1.575)], 4, CARB, .008)
guarda(C, casca(lambda q: (lambda r: (r[0] + r[1] * .003, r[1], r[2]))(f(q)), denso(borracha(ex, .014), .04), CARB, furos=[denso(borracha(ex, -.005), .04)], grade=(.05, .05), quina=.0025, fundo=lambda q: .012))
# Saleen: domo central comprido com fenda na ponta e duas fendas finas junto do para-brisa
C = 'Capo_Saleen'
r_ = lambda x, y: .034 * (1 - suave(.165, .265, x + .05 * suave(-1.5, -2.0, y))) * suave(-1.955, -1.915, y) * (1 - suave(-1.32, -1.0, y))
fe = simetrica([(0, -1.978), (.140, -1.968), (.150, -1.958), (.146, -1.944), (0, -1.950)])
fi = polilinha([(.400, -1.285, .008), (.424, -1.290, .008), (.508, -1.060, .008), (.482, -1.052, .008)], arco=3)
f = capo(C, r_, [fe, fi, espelha2(fi)], extras=linhas(np.linspace(-1.925, -1.89, 2), -.20, .20, .03)[:, [0, 1]], grade=(.034, .042))
for k in (1, -1): guarda(C, casca(lambda q: (lambda r: (r[0] + r[1] * .0025, r[1], r[2]))(f(q)), denso(borracha(fi * (k, 1), .008), .04), BRI, furos=[denso(borracha(fi * (k, 1), -.003), .04)], grade=(.05, .05), quina=.002, fundo=lambda q: .012))


# ================================================================================================ SEGUNDA LEVA: estilos Super Snake, Cervini, APR e acessórios
# Super Snake (como o "Type-SN" da Anderson): tomada larga e baixa no centro e um par de extratores compridos
C = 'Capo_Super_Snake'
ex = polilinha([(.400, -1.700, .016), (.545, -1.675, .016), (.610, -1.300, .016), (.485, -1.280, .016)], arco=4)
f = capo(C, lambda x, y: .010 * dobra(x, .33, .05) * suave(-2.15, -1.85, y) * (1 - suave(-1.15, -.98, y)), [ex, espelha2(ex)], grade=(.036, .05))
for k in (1, -1): persianas(C, f, [(.412 * k, -1.690), (.492 * k, -1.288)], [(.538 * k, -1.668), (.602 * k, -1.306)], 6, CARB, .009); guarda(C, casca(lambda q: (lambda r: (r[0] + r[1] * .003, r[1], r[2]))(f(q)), denso(borracha(ex * (k, 1), .012), .04), CARB, furos=[denso(borracha(ex * (k, 1), -.006), .04)], grade=(.05, .05), quina=.0025, fundo=lambda q: .012))
def bico_de_ar(nome, x0, meia0, meia1, y0, y1, h0):
    """Tomada aberta para a frente, centrada em x0."""
    yc = np.linspace(y0, y1, 17); t = (yc - y0) / (y1 - y0); alt = h0 * (1 - suave(.25, 1, t)) * (1 - .10 * (1 - suave(0, .12, t))) + .0005; meia = meia0 + (meia1 - meia0) * t; zc = lambda x, y: z_capo(np.atleast_1d(x), np.atleast_1d(y))
    G = A([[(x0 + u * m, y, float(zc(x0 + u * m, y)[0]) + h * float(pf(u)) - (.010 if abs(u) == 1 else 0)) for y, h, m in zip(yc, alt, meia)] for u in U]); guarda(nome, perfilado(G, PINT, A([0, 0, 1.]), vinco=50))
    fr = G[:, 0]; den = fr + A([0, .012, -.0075]); den[:, 0] = x0 + (den[:, 0] - x0) * .97; b_ = np.c_[den[:, :2], zc(den[:, 0], den[:, 1]) + .003]; den[:, 2] = np.maximum(den[:, 2], b_[:, 2]); fu = den + A([0, .10, -.004]); fb_ = b_ + A([0, .10, .004])
    guarda(nome, perfilado(A([fr, fr + (0, -.004, -.003), den, fu]), [PINT, PINT, FOS], A([0, -1., .2]), vinco=20), perfilado(A([fu, fb_]), FOS, A([0, -1., 0])), perfilado(A([b_ + (0, -.004, .001), fb_]), FOS, A([0, 0, 1.])))
bico_de_ar(C, 0, .285, .300, -1.690, -1.060, .050)
# Ram Air (Cervini): duas tomadas gêmeas na frente do capô
C = 'Capo_Ram_Air'
capo(C, lambda x, y: .012 * (1 - suave(.34, .46, x)) * suave(-2.10, -1.8, y) * (1 - suave(-1.2, -.98, y)))
Z0_, Z0 = Z0, Z0 + .012 * (1 - suave(.34, .46, np.abs(GX)))[None] * (suave(-2.10, -1.8, GY) * (1 - suave(-1.2, -.98, GY)))[:, None]
for x0 in (.215, -.215): bico_de_ar(C, x0, .115, .125, -1.860, -1.250, .046)
Z0 = Z0_
# APR: lâmina plana e larga de carbono, presa por quatro tirantes
W = 'Splitter_APR'
guarda(W, lamina(BF, labio(lambda a: .104 - .018 * suave(.90, 1.0, a), .202, .191), [CARB] * 11))
for x in (.24, .52):
    for k in (1, -1):
        s = float(BF.s_do_x(x)) * k; P_, N_ = BF(A([s])); a = np.r_[P_[0] + N_[0] * .086, .200]; b = np.r_[P_[0] + N_[0] * .006, .243]; u = unit(b - a); v = unit(np.cross(u, (1, 0, 0))); w = np.cross(u, v)
        t = np.linspace(0, 2 * math.pi, 9)[:-1]; o = np.outer(np.cos(t), v) + np.outer(np.sin(t), w); guarda(W, perfilado(np.stack([a + o * .0032, b + o * .0032]), ACO, o, fechada=True), parafuso(a, (0, 0, 1), .007))
# APR GTC: asa de carbono de meia altura sobre suportes inclinados
W = 'Aerofolio_APR'
x = np.linspace(-.760, .760, 41); asa(W, CARB, x, .215 + 0 * x, 1.215 + 0 * x, 2.335 + 0 * x, .19 + 0 * x, .115, .06, gurney=.010)
for k in (1, -1):
    X = .760 * k; guarda(W, solido([(2.085, 1.120), (2.335, 1.130), (2.352, 1.225), (2.300, 1.245), (2.085, 1.205)], X - .003, X + .003, CARB, .0015))
    X = .400 * k; y1 = float(borda_y(.40)); z0 = z_tampa(.40, y1 - .12)
    guarda(W, solido([(y1 - .200, z0 - .006), (y1 - .040, z0 - .010), (y1 + .052, z0 + .172), (y1 - .058, z0 + .150)], X - .005, X + .005, BRI, .0015), solido([(y1 - .205, z0 - .008), (y1 - .035, z0 - .012), (y1 - .035, z0 + .000), (y1 - .205, z0 + .006)], X - .026, X + .026, BRI, .002))
# canards: duas aletas por lado, seguindo a curva do para-choque
W = 'Canards'
for z0, z1, n_ in ((.300, .372, .050), (.400, .458, .042)):
    s = np.linspace(BF.fim * .70, BF.fim * .955, 15); t = np.linspace(0, 1, 15); z = z0 + (z1 - z0) * t**1.4; P_, N_ = BF(s)
    d_ = A([toca(DIANT, np.r_[p + n * .4, h], -np.r_[n, 0]) for p, n, h in zip(P_, N_, z)]); o = ((d_[:, :2] - P_) * N_).sum(1); i = np.arange(15); ok = ~np.isnan(o); o = liso(np.interp(i, i[ok], o[ok]), 2); w = n_ * np.sin(np.pi * (.10 + .80 * t))**.7
    L = [np.c_[P_ + N_ * (o + e)[:, None], z + h] for e, h in ((-.014, 0), (w, 0), (w, .011), (w - .004, .011), (w - .004, .004), (-.014, .004), (-.014, 0))]; m = _para_fora(perfilado(A(L), CARB, A([0, 0, -1.]), vinco=25)); guarda(W, m, m.espelho())
# persiana do vidro traseiro: oito palhetas pretas entre duas travessas
W = 'Persiana_Traseira'; VID = arvore('Fixo_Vidro_1', 'Carroceria', 'Tampa_Porta_Malas', *[o.name for o in bpy.data.objects if o.name.startswith('Fixo_Serigrafia')])
def zv(x, y): z = [toca(VID, (x + d, y + d, 1.6), (0, 0, -1))[2] for d in (0, .002, -.004)]; return next((v for v in z if not np.isnan(v)), 1.1)
lx = lambda y: .515 - .02 * suave(1.45, 1.76, y)
for y in np.linspace(1.045, 1.690, 9):
    X = np.linspace(-lx(y), lx(y), 17); f_, b_, c_ = (A([(a, y + dy, zv(a, y + dy) + h) for a in X]) for dy, h in ((-.004, .010), (.074, .044), (.070, .037)))
    guarda(W, perfilado(A([f_, b_, c_, f_ - (0, 0, .004)]), FOS, A([0, .2, 1.]), tampas=True, vinco=40))
for x in (0, .27, -.27, .505, -.505):
    y = np.linspace(1.030, 1.745, 15); xx = np.sign(x) * np.minimum(abs(x), [lx(v) - .006 for v in y]); q = A([(a, b, zv(a, b)) for a, b in zip(xx, y)]); L = [q + (d, 0, h) for d, h in ((-.007, .001), (-.007, .013), (.007, .013), (.007, .001))]; guarda(W, perfilado(A(L), FOS, A([0, 0, 1.]), tampas=True, vinco=40))
# tomadas do vidro lateral traseiro: capa pintada com boca para a frente
W = 'Tomadas_Vidro'; LAT = arvore('Fixo_Vidro_3', 'Carroceria', *[o.name for o in bpy.data.objects if o.name.startswith('Fixo_Serigrafia') or o.name.startswith('Fixo_FordM_Opa')])
c_ = polilinha([(.775, 1.030, .012), (1.085, 1.036, .020), (1.045, 1.130, .025), (.905, 1.182, .015), (.830, 1.165, .012)], arco=4)
def f(q, h=.030):
    q = np.asarray(q, float); x = .7675 - .43 * (q[:, 1] - 1.0) - .080 * (q[:, 0] - .75); s = suave(.775, .800, q[:, 0]) * 0 + h * (1 - suave(.86, 1.075, q[:, 0])) + .004; n = np.tile(unit(A([1., .20, .43])), (len(q), 1)); return np.c_[x + s, q], n, np.tile(A([-1., 0, 0]), (len(q), 1))
m = casca(f, denso(c_, .03), PINT, grade=(.04, .03), quina=.004, fundo=lambda q: .040 if q[0] < .85 else .012, matborda=lambda q: FOS if q[0] < .84 else PINT); guarda(W, m, m.espelho())
