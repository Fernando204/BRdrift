# Vidros, borrachas, faróis, grade, para-choques, frisos, retrovisores, emblemas e caixas de roda (executado por construir.py).
DET, VID = 'Detalhes_Externos', 'Vidros'
VIDRO = 'Vidro_Automotivo'


# ------------------------------------------------------------------------------------------------ peças soltas
def de_bmesh(bm, mat, matriz=None, angulo=40):
    me = bpy.data.meshes.new('t'); bm.normal_update(); bm.to_mesh(me); bm.free()
    if matriz is not None: me.transform(matriz)
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(angulo)); me.update()
    M = Malha(); v = np.array([x.co[:] for x in me.vertices]); M.v.append(v); M.t = len(v)
    for p in me.polygons: M.f.append(list(p.vertices)); M.m.append(mat)
    M.n = [np.array(n.vector[:]) for n in me.corner_normals]; bpy.data.meshes.remove(me)
    return M


def caixa(c, t, mat, bisel=.003, seg=2, matriz=None, molda=None):
    """Caixa de centro c e tamanho t com as quinas arredondadas; molda(v) deforma os vértices antes do bisel."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector([a * b for a, b in zip(v.co, t)])
        if molda: v.co = Vector(molda(v.co))
        v.co += Vector(c)
    if bisel: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bisel, segments=seg, affect='EDGES', profile=.5)
    return de_bmesh(bm, mat, matriz)


def tubo(P, r, mat, lados=6, r2=None):
    """Tubo ao longo de uma linha 3D, com as pontas fechadas."""
    P = np.asarray(P, float); T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True)
    u = np.cross(T, (0, 0, 1)); m = np.linalg.norm(u, axis=1) < .2; u[m] = np.cross(T[m], (0, 1, 0)); u /= np.linalg.norm(u, axis=1, keepdims=True); w = np.cross(T, u)
    rr = np.linspace(r, r if r2 is None else r2, len(P))[:, None]
    M = Malha(); a = np.linspace(0, 2 * math.pi, lados, endpoint=False); n = len(P)
    D = np.stack([u * math.cos(t) + w * math.sin(t) for t in a]); V = P[None] + D * rr[None]
    fs = [(i * n + k, i * n + k + 1, (i + 1) % lados * n + k + 1, (i + 1) % lados * n + k) for i in range(lados) for k in range(n - 1)]
    a0, b0, c0 = (V.reshape(-1, 3)[j] for j in fs[0][:3])
    if np.cross(b0 - a0, c0 - a0) @ D.reshape(-1, 3)[fs[0][0]] < 0: fs = [f[::-1] for f in fs]
    M.junta(V.reshape(-1, 3), fs, mat, D.reshape(-1, 3))
    for k, s in ((0, -1), (n - 1, 1)):
        q = V[:, k]; nn = T[k] * s; f = tuple(range(lados)); ar = np.cross(q[1] - q[0], q[2] - q[1]) @ nn
        M.junta(q, [f if ar > 0 else f[::-1]], mat, np.tile(nn, (lados, 1)))
    return M


def guarnicao(curva, secao, mats, fechada=True, tampas=False, dentro_para=None):
    """Perfil (a, b) ao longo de uma linha da superfície: a = para fora da linha (sobre a chapa), b = para cima da chapa."""
    N = normal(curva)
    T = (np.roll(curva, -1, 0) - np.roll(curva, 1, 0)) if fechada else np.gradient(curva, axis=0)
    L = np.cross(T, N); L /= np.linalg.norm(L, axis=1, keepdims=True)
    c = A(dentro_para) if dentro_para is not None else curva.mean(0)
    if ((curva - c) * L).sum() < 0: L = -L
    P = np.stack([curva + L * a + N * b for a, b in secao])
    return perfilado(P, mats, N, fechada, tampas)


# ------------------------------------------------------------------------------------------------ vidros e borrachas
# para-brisa e vidro traseiro: borracha preta com o friso cromado no meio, como no SL
SEC_VIDRO = [(-.017, -.006), (-.014, .0015), (-.008, .0045), (-.001, .0050), (.0000, .0066), (.0050, .0066), (.0060, .0048), (.0105, .0038), (.0140, .0005), (.0145, -.006)]
MAT_VIDRO = [BOR, BOR, BOR, CRO, CRO, CRO, BOR, BOR, BOR]
def vidro(curva, rec):
    N = normal(curva); T = np.roll(curva, -1, 0) - np.roll(curva, 1, 0); L = np.cross(T, N); L /= np.linalg.norm(L, axis=1, keepdims=True)
    if ((curva - curva.mean(0)) * L).sum() < 0: L = -L
    return curva - L * rec
class DeFrente:
    para = staticmethod(lambda p: p[:, [0, 2]].copy())
    @staticmethod
    def de(q): return raio(np.c_[q[:, 0], np.full(len(q), -1.02), q[:, 1]], (0, 1, 0), 1.2, True)
class DeTras:
    para = staticmethod(lambda p: p[:, [0, 2]].copy())
    @staticmethod
    def de(q): return raio(np.c_[q[:, 0], np.full(len(q), 1.62), q[:, 1]], (0, -1, 0), 1.2, True)
guarda('Para_Brisa', VID, chapa(DeFrente, [(DeFrente.de(vidro(WS, .012)[:, [0, 2]]), 'solda')], VIDRO, (.075, .05), fora=-.004, aba=0))
guarda('Vidro_Traseiro', VID, chapa(DeTras, [(DeTras.de(vidro(RW, .012)[:, [0, 2]]), 'solda')], VIDRO, (.075, .05), fora=-.004, aba=0))
guarda('Borracha_Para_Brisa', VID, guarnicao(WS, SEC_VIDRO, MAT_VIDRO)); guarda('Borracha_Vidro_Traseiro', VID, guarnicao(RW, SEC_VIDRO, MAT_VIDRO))

# janelas laterais: quadro preto, borracha, friso cromado em volta do conjunto e quebra-vento
ab_p = rala(polilinha([(-.7480, .884, .016), (-.3360, 1.2555, .115), (.250, 1.2585, .024), (.250, .889, .022)], True, 8), .018, True)
ab_t = rala(polilinha([(.314, .889, .024), (.314, 1.2585, .024), (.691, 1.2585, .150), (1.041, .891, .036)], True, 10), .018, True)
AP, AT = Lado.de(ab_p), Lado.de(ab_t)
topo_p = entre(DLO, dF, perto(DLO, (.290, 1.2755), (1, 2))); topo_t = entre(DLO, perto(DLO, (.290, 1.2755), (1, 2)), dM)
bp = Lado.de(rala(np.vstack([topo_p[-1, 1:], DLO2[dM]]), .03)); bp[0], bp[-1] = topo_p[-1], DLO[dM]
quadro_p = chapa(Lado, [(topo_p, 'junta'), (bp, 'junta'), (cinta_p, 'dobra')], PLA, (.10, .03), furos=[AP], avesso=ESC, fora=-.0015)
quadro_t = chapa(Lado, [(topo_t, 'dobra'), (bp[::-1], 'junta')], PLA, (.10, .03), furos=[AT], avesso=ESC, fora=-.0015)
dos_dois_lados('Porta_{}a', 'Chevette_SL', quadro_p)
dos_dois_lados('Borracha_Vidro_Lateral_Traseiro_{}o', VID, quadro_t)
SEC_CANAL = [(.0045, .0005), (.0020, .0026), (-.0030, .0026), (-.0060, -.0015), (-.0065, -.0080)]
dos_dois_lados('Borracha_Janela_Porta_{}o', VID, guarnicao(AP, SEC_CANAL, BOR)); dos_dois_lados('Borracha_Vidro_Lateral_Traseiro_{}o', VID, guarnicao(AT, SEC_CANAL, BOR))
FRISO = [(-.0075, -.002), (-.0065, .0032), (-.002, .0056), (.0025, .0056), (.0065, .0032), (.0075, -.002)]
fr = lambda c, ref: guarnicao(c, FRISO, CRO, False, True, ref)
CEN = A((.6, .1, 1.05))
i0 = perto(cinta_p, (.283, .868), (1, 2)); dos_dois_lados('Borracha_Janela_Porta_{}o', VID, fr(cinta_p[i0 + 1:], CEN))             # cintura da porta
dos_dois_lados('Friso_Calha_{}o', DET, fr(entre(DLO, dF, perto(DLO, (1.07, .885), (1, 2))), CEN))                                    # calha do teto, da coluna A à C
k = perto(DLO, (1.07, .885), (1, 2)); dos_dois_lados('Friso_Calha_{}o', DET, fr(entre(DLO, k, perto(DLO, (.298, .868), (1, 2))), CEN))   # cintura atrás

def corta(poli, a, b, lado_):
    """Parte de um polígono 2D de um lado da reta a-b."""
    a, b = A(a, float), A(b, float); n = A([-(b - a)[1], (b - a)[0]]) * lado_; out = []; d = (poli - a) @ n
    for i in range(len(poli)):
        j = (i + 1) % len(poli)
        if d[i] >= 0: out.append(poli[i])
        if d[i] * d[j] < 0: out.append(poli[i] + (poli[j] - poli[i]) * d[i] / (d[i] - d[j]))
    return A(out)
DV = ((-.342, .86), (-.312, 1.29))
alarga = lambda q: q + (q - q.mean(0)) / np.linalg.norm(q - q.mean(0), axis=1, keepdims=True) * .003
for nome, pol in (('Vidro_Quebra_Vento_{}o', corta(ab_p, *DV, 1)), ('Vidro_Porta_{}o', corta(ab_p, *DV, -1)), ('Vidro_Lateral_Traseiro_{}o', ab_t)):
    dos_dois_lados(nome, VID, chapa(Lado, [(Lado.de(alarga(pol)), 'solda')], VIDRO, (.09, .06), fora=-.007, aba=0))
dv = Lado.de(rala(A([(-.3405, .884), (-.3135, 1.253)]), .03)); Nd = normal(dv); Td = np.gradient(dv, axis=0); Ld = np.cross(Td, Nd); Ld /= np.linalg.norm(Ld, axis=1, keepdims=True)
dos_dois_lados('Divisor_Quebra_Vento_{}o', VID, perfilado(np.stack([dv + Ld * a + Nd * b for a, b in ((-.010, -.012), (-.010, .001), (-.007, .003), (.007, .003), (.010, .001), (.010, -.012))]), PLA, Nd))

# saída de ar da coluna C: moldura e aletas inclinadas (no lugar do antigo vidro triangular, que o SL não tem)
gr = polilinha([(.945, 1.128, .014), (1.044, 1.130, .014), (1.250, .957, .014), (1.114, .942, .014)], True, 5); GR = Lado.de(rala(gr, .02, True))
dos_dois_lados('Vidro_Coluna_C_{}o', VID, chapa(Lado, [(GR, 'solda')], FOS, (.05, .05), fora=.0025, aba=0))
dos_dois_lados('Borracha_Vidro_Coluna_C_{}o', VID, guarnicao(GR, [(.004, -.002), (.003, .004), (-.003, .006), (-.008, .005), (-.009, .000)], PLA))
for t in np.linspace(.10, .90, 6):
    a = A([.945 + .099 * t, 1.124]); b = A([1.114 + .136 * t, .946 + .012 * t]); c = Lado.de(rala(np.vstack([a + (b - a) * .02, a + (b - a) * .98]), .05)); n = normal(c); T_ = np.gradient(c, axis=0)
    l = np.cross(T_, n); l /= np.linalg.norm(l, axis=1, keepdims=True); l *= np.sign(l[0, 1])
    dos_dois_lados('Vidro_Coluna_C_{}o', VID, perfilado(np.stack([c + l * p + n * h for p, h in ((-.0055, .001), (-.0045, .0065), (-.001, .0070), (.0055, .0015))]), PLA, n))


# ------------------------------------------------------------------------------------------------ para-choques
def lamina(ponta, y, z0, sec, mats, nome):
    """Peça central do para-choque, varrida de um canto ao outro. sec: (saliência, altura a partir de z0)."""
    uy = u_do_y(ponta, y, z0 - .06); c = rala(na_ponta(ponta, np.linspace(-uy, uy, 241), z0 - .06), .05, giro=7); m = len(c) // 2
    T = np.gradient(c, axis=0); N = np.cross(T, (0, 0, 1)); N /= np.linalg.norm(N, axis=1, keepdims=True); N *= np.sign(N[m, 1]) * ponta.s
    folga = lambda d: d * (1 - .22 * (c[:, 0] / .80)**2)[:, None] * N
    guarda(nome, DET, perfilado(np.stack([np.c_[(c + folga(d))[:, :2], np.full(len(c), z0 + h)] for d, h in sec]), mats, N, False, True))

SEC_PC = [(-.012, 0), (.020, .000), (.034, -.003), (.045, -.010), (.0495, -.0200), (.0520, -.0205), (.0525, -.0245), (.0512, -.0285), (.0490, -.0290), (.0500, -.045), (.0500, -.088), (.0470, -.112), (.038, -.126), (.022, -.133), (-.012, -.134)]
MAT_PC = [BOR] * 4 + [CRO] * 4 + [BOR] * 6
ZD, ZT = .513, .580
lamina(FRENTE, YF - .004, ZD, SEC_PC, MAT_PC, 'Para_Choque_Dianteiro'); lamina(TRAS, YT + .004, ZT, SEC_PC, MAT_PC, 'Para_Choque_Traseiro')


def tira(ya, yb, linhas, mats, z0=lambda y: 0 * y, passo=.045):
    """Friso na lateral, da linha ya(z) à yb(z). linhas: (altura, saliência); z0(y): inclinação do friso ao longo do carro."""
    P, k = [], max(int(abs(yb(linhas[0][0]) - ya(linhas[0][0])) / passo) + 1, 4)
    for z, d in linhas:
        y = np.linspace(ya(z), yb(z), k); p = Lado.de(np.c_[y, z0(y) + z]); P.append(p + normal(p) * d)
    return perfilado(np.stack(P), mats, normal(Lado.de(np.c_[np.linspace(ya(0.45), yb(0.45), k), np.full(k, .45)])), False, True)

def boca(nome, lado_, rec):
    cy, a, b = S.RODA[nome]
    return lambda z: cy + lado_ * (a + rec) * math.sqrt(max(1 - (max(z - S.EIXO_Z, 0) / (b + rec))**2, .02))
f = lambda v: (lambda z: v)
LAT_PC = lambda z0: [(z0, -.004), (z0 - .001, .030), (z0 - .009, .0395), (z0 - .0200, .0420), (z0 - .0205, .0440), (z0 - .0245, .0445), (z0 - .0285, .0435), (z0 - .0290, .0415), (z0 - .045, .0425), (z0 - .088, .0425), (z0 - .112, .040), (z0 - .126, .031), (z0 - .133, .016), (z0 - .134, -.004)]
def ponteira(ya, yb, z0, largo):
    """Extensão lateral do para-choque: nasce rente a ele e afina até a boca da roda."""
    linhas = LAT_PC(z0); P = []; k = 7
    for z, d in linhas:
        y = np.linspace(ya, yb(z), k); p = Lado.de(np.c_[y, np.full(k, z)]); t = np.linspace(0, 1, k)[:, None]
        P.append(p + normal(p) * (d * (1 - .52 * t * t * (3 - 2 * t)) if d > 0 else d))
    return perfilado(np.stack(P), [BOR] * 4 + [CRO] * 4 + [BOR] * 5, normal(P[8]), False, True)
for nome, m in (('Para_Choque_Dianteiro', ponteira(YF, boca('d', -1, .012), ZD, 0)), ('Para_Choque_Traseiro', ponteira(YT, boca('t', 1, .012), ZT, 0))):
    guarda(nome, DET, m); guarda(nome, DET, m.espelho())

# frisos laterais (faixa preta com filete cromado em cima), com a leve subida para trás que o carro tem
SUBIDA = lambda y: .0215 * (y + 1.0)
FL = [(.5060, -.002), (.5050, 0.0110), (.5000, 0.0140), (.4965, 0.0160), (.4890, 0.0165), (.4855, 0.0145), (.4700, 0.0140), (.4250, 0.0140), (.4170, 0.0115), (.4160, -.002)]
MFL = [BOR, BOR, CRO, CRO, CRO, BOR, BOR, BOR, BOR]
dos_dois_lados('Friso_Paralama_{}o', DET, tira(boca('d', 1, .030), f(-.8615), FL, MFL, SUBIDA))
dos_dois_lados('Friso_Porta_{}o', DET, tira(f(-.8515), f(.290), FL, MFL, SUBIDA))
dos_dois_lados('Friso_Lateral_Traseiro_{}o', DET, tira(f(.2995), lambda z: boca('t', -1, .030)(z + .035), FL, MFL, SUBIDA))


# ------------------------------------------------------------------------------------------------ frente
def malha_ponta(ponta, us, zs, fora, mat, molda=None, nmod=None):
    """Grade sobre a frente/traseira (linhas zs, colunas us) afastada `fora` da superfície."""
    U, Z = np.meshgrid(us, zs); p = na_ponta(ponta, U.ravel(), Z.ravel()); n = normal(p); d = fora if molda is None else fora + molda(U.ravel(), Z.ravel())
    p = p + n * np.reshape(d, (-1, 1)); nn = n if nmod is None else nmod(n, U.ravel(), Z.ravel())
    C = len(us); fs = []
    for r in range(len(zs) - 1):
        for c in range(C - 1):
            i = r * C + c; q = (i, i + 1, i + C + 1, i + C); fs.append(q)
    a, b, c_ = p[fs[0][0]], p[fs[0][1]], p[fs[0][2]]
    if np.cross(b - a, c_ - a) @ n[0] < 0: fs = [q[::-1] for q in fs]
    return Malha().junta(p, fs, mat, nn)

def contorno(ponta, v, passo=.02): return na_ponta(ponta, *rala(polilinha(v, True, 8), passo, True).T)

# farol: aro, corpo, refletor parabólico, lâmpada e lente com as caneluras verticais do vidro original
u0, u1_, z0_, z1_ = .437, .668, .522, .689
FAR = contorno(FRENTE, [(u0, z0_ + .001, .006), (u1_, z0_, .006), (u1_, z1_, .006), (u0 + .004, z1_, .006)], .018)
dos_dois_lados('Farol_{}o_Aro_Cromado', DET, guarnicao(FAR, [(.0010, -.012), (.0010, .0020), (-.0010, .0032), (-.0040, .0030), (-.0060, .0005), (-.0065, -.006)], CRO))
us, zs = np.linspace(u0 + .006, u1_ - .005, 46), np.linspace(z0_ + .005, z1_ - .005, 9)
um, zm = (u0 + u1_) / 2, (z0_ + z1_) / 2
def canelura(n, u, z):
    g = .16 * np.sin((u - um) / .0100 * 2 * math.pi) * S.suave(.095, .070, np.abs(u - um)) ; g = np.where(np.abs(z - zm) > .066, 0, g)
    m = n + np.c_[g, 0 * g, .10 * (z - zm) / .08]; return m / np.linalg.norm(m, axis=1, keepdims=True)
dos_dois_lados('Farol_{}o_Lente', DET, malha_ponta(FRENTE, us, zs, -.001, 'Lente_Farol', lambda u, z: .006 * (1 - ((u - um) / .115)**2) * (1 - ((z - zm) / .082)**2), canelura))
def bacia(u, z): r = ((u - um) / .115)**2 * .55 + ((z - zm) / .083)**2 * .75; return -.052 + .036 * np.minimum(r, 1.25)
def nbacia(n, u, z):
    m = n + np.c_[-(u - um) * 5.2, 0 * u, -(z - zm) * 9.0]; return m / np.linalg.norm(m, axis=1, keepdims=True)
dos_dois_lados('Farol_{}o_Refletor', DET, malha_ponta(FRENTE, np.linspace(u0, u1_, 15), np.linspace(z0_, z1_, 11), 0, 'Refletor_Cromado', bacia, nbacia))
P = np.stack([FAR + normal(FAR) * h for h in (-.004, -.060)]); dos_dois_lados('Farol_{}o_Carcaca', DET, perfilado(P, FOS, FAR.mean(0) - FAR, True))
cl = na_ponta(FRENTE, [um], zm)[0]; dos_dois_lados('Farol_{}o_Lampada', DET, tubo(np.array([cl + (0, .046, 0), cl + (0, .034, 0), cl + (0, .020, 0)]), .011, CRO, 10, .009))

# seta: dobra do canto da frente até a lateral, rente à lataria
uS = u_do_y(FRENTE, YF - .003, .60)
def seta(fora, mat, i0, i1, z0, z1, nu=22, nz=9, borda=False):
    us = lambda z: np.linspace(i0, u_do_y(FRENTE, yF(z) - .003, z) if i1 is None else i1, nu)
    zs = np.linspace(z0, z1, nz); G = np.stack([na_ponta(FRENTE, us(z), z) for z in zs]); return G
G = seta(0, None, .672, None, .522, .689); n = normal(G.reshape(-1, 3)).reshape(G.shape)
dos_dois_lados('Seta_Dianteira_{}a', DET, perfilado(G + n * .002, 'Lente_Ambar', n[4]))
bor = junta(G[0], G[:, -1], G[-1][::-1], G[:, 0][::-1])[:-1]; nb = normal(bor)
dos_dois_lados('Seta_Dianteira_{}a', DET, perfilado(np.stack([bor + nb * .002, bor - nb * .020]), 'Lente_Ambar', bor - bor.mean(0), True))
G2 = G - n * .022; dos_dois_lados('Farol_{}o_Refletor', DET, perfilado(G2, 'Refletor_Cromado', n[4]))

# grade: moldura larga, quatro barras horizontais e o fundo escuro
gx_, gz0, gz1 = .428, .519, .689
quad = contorno(FRENTE, [(-gx_, gz0, .003), (gx_, gz0, .003), (gx_ + .003, gz1, .003), (-gx_ - .003, gz1, .003)], .035)
furo = contorno(FRENTE, [(-.372, .545, .006), (.372, .545, .006), (.378, .666, .006), (-.378, .666, .006)], .035)
guarda('Grade_Frontal', DET, chapa(FRENTE, [(quad, 'dobra')], PLA, (.08, .05), furos=[furo], fora=.002, aba=.022))
ug = np.linspace(-.376, .376, 25)
for z in np.linspace(.545, .666, 6)[1:-1]:
    p = na_ponta(FRENTE, ug, z); nh = A([(0, -1, 0)] * len(ug), float)
    guarda('Grade_Frontal', DET, perfilado(np.stack([p + (0, dy, dz) for dy, dz in ((.030, .0075), (.004, .0070), (.0005, .0045), (.0005, -.0010), (.004, -.0045), (.030, -.0085))]), PLA, nh))
for x in (-.19, .19):
    p = na_ponta(FRENTE, [x], .605)[0]; guarda('Grade_Frontal', DET, caixa(p + (0, .020, 0), (.008, .026, .118), PLA, .0015, 1))
uf = np.linspace(-.72, .72, 25); ct, cb = na_ponta(FRENTE, uf, .684), na_ponta(FRENTE, uf, .512)
fundo = np.stack([ct + (0, .020, 0), ct + (0, .062, -.004), cb + (0, .085, .008), cb + (0, .012, 0)]); fundo[:, :, 0] *= .985
guarda('Alojamento_Farois_Grade', DET, perfilado(fundo, FOS, (0, -1, 0)))
for x in (.432, .672): p = na_ponta(FRENTE, [x], .605)[0]; m = caixa(p + (0, .075, -.004), (.006, .09, .150), FOS, 0); guarda('Alojamento_Farois_Grade', DET, m); guarda('Alojamento_Farois_Grade', DET, m.espelho())

# gravata azul com contorno cromado
def gravata(l, h, y, prof, mat):
    a, b, c = l / 2, h / 2, l * .185; s = h * .28
    v = [(-a, -b + s), (-c - .004, -b + s), (-c - .004 + .003, -b), (c - .003, -b), (c + .000, -b + s), (a - .010, -b + s), (a, b - s), (c + .004, b - s), (c + .001, b), (-c + .003, b), (-c, b - s), (-a + .010, b - s)]
    bm = bmesh.new(); F0 = bm.faces.new([bm.verts.new((x, y, z)) for x, z in v]); r = bmesh.ops.extrude_face_region(bm, geom=[F0])
    for q in r['geom']:
        if isinstance(q, bmesh.types.BMVert): q.co.y += prof
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); return de_bmesh(bm, mat, angulo=20)
ye = na_ponta(FRENTE, [0], .607)[0, 1]; Mx = Matrix.Translation((0, 0, .607))
def poe(m, d): m.v = [m.verts() + d]; return m
guarda('Emblema_Chevrolet_Contorno', DET, poe(gravata(.134, .046, ye - .007, .010, CRO), (0, 0, .607))); guarda('Emblema_Chevrolet', DET, poe(gravata(.121, .036, ye - .0085, .008, 'Emblema_Azul'), (0, 0, .607)))

# entradas de ar da saia: duas fendas de cada lado
for a0, a1, z0, z1 in ((.05, .405, .333, .357), (.05, .405, .294, .318)):
    c = contorno(FRENTE, [(a0, z0, .008), (a1, z0, .008), (a1, z1, .008), (a0, z1, .008)], .03)
    m = chapa(FRENTE, [(c, 'solda')], FOS, (.10, .03), fora=.0030, aba=0); m.mais(guarnicao(c, [(.0040, -.001), (.0020, .0050), (-.0015, .0050), (-.003, .0028)], PLA))
    guarda('Saia_Dianteira_Entradas_Ar', DET, m); guarda('Saia_Dianteira_Entradas_Ar', DET, m.espelho())

# grelhas de ventilação na base do para-brisa
for s in (1, -1):
    c = rala(polilinha([(.060, -.948, .006), (.385, -.941, .006), (.385, -.905, .006), (.060, -.917, .006)], True, 4), .04, True); C3 = Cima.de(c * (1, 1))
    m = chapa(Cima, [(C3, 'solda')], FOS, (.1, .03), fora=.0006, aba=0); m.mais(guarnicao(C3, [(.003, -.001), (.002, .003), (-.002, .003), (-.003, .0005)], PLA))
    for x in np.linspace(.075, .372, 24):
        p = Cima.de(A([(x, -.944 + (x - .06) * .02), (x, -.915 + (x - .06) * .035)])); m.mais(perfilado(np.stack([p + (dx, 0, dz) for dx, dz in ((-.0032, .000), (-.0016, .0028), (.0016, .0028), (.0032, .000))]), PLA, (0, 0, 1)))
    guarda('Grelha_Capo_Esquerda' if s > 0 else 'Grelha_Capo_Direita', DET, m if s > 0 else m.espelho())


# ------------------------------------------------------------------------------------------------ traseira
# lanterna em três andares, dobrando no canto: seta âmbar, luz vermelha e ré branca
lz0, lz1 = .588, .779
def uL_(z): return u_do_y(TRAS, YT + .003, z)
def faixa_l(za, zb, mat, sal=.007):
    zs = np.linspace(za, zb, 4); G = np.stack([na_ponta(TRAS, np.linspace(LX + .004, uL_(z), 26), z) for z in zs]); n = normal(G.reshape(-1, 3)).reshape(G.shape)
    m = perfilado(G + n * sal, mat, n[1]); b = junta(G[0], G[:, -1], G[-1][::-1], G[:, 0][::-1])[:-1]; nb = normal(b)
    m.mais(perfilado(np.stack([b + nb * sal, b - nb * .006]), mat, b - b.mean(0), True)); return m
for za, zb, mat in ((lz0 + .003, .6435, 'Lente_Re_Branca'), (.6455, .7135, 'Lente_Vermelha'), (.7155, lz1 - .003, 'Lente_Ambar')):
    dos_dois_lados('Lanterna_Traseira_{}a', DET, faixa_l(za, zb, mat))
zs = np.linspace(lz0 - .004, lz1 + .003, 6); G = np.stack([na_ponta(TRAS, np.linspace(LX + .001, uL_(z) + .001, 26), z) for z in zs]); n = normal(G.reshape(-1, 3)).reshape(G.shape)
dos_dois_lados('Lanterna_Traseira_{}a', DET, perfilado(G - n * .010, 'Refletor_Cromado', n[2]))
b = junta(G[0], G[:, -1], G[-1][::-1], G[:, 0][::-1])[:-1]; nb = normal(b)
dos_dois_lados('Lanterna_Traseira_{}a', DET, guarnicao(b, [(.0030, -.010), (.0030, .0025), (.0005, .0040), (-.0025, .0035), (-.0030, -.008)], PLA))

# suporte da placa, fechadura, emblemas e escapamento
yp = na_ponta(TRAS, [0], .688)[0, 1]
o_placa = caixa((0, yp + .004, .690), (.420, .012, .142), PLA, .004, 2); guarda('Moldura_Placa_Traseira', DET, o_placa)
guarda('Moldura_Placa_Traseira', DET, caixa((0, yp + .012, .690), (.400, .006, .130), FOS, .002, 1))
pf = fTampa.de(np.c_[[0.], [fTampa.para(na_ponta(TRAS, [0], .822))[0, 1]]])[0]; nf = normal(pf[None])[0]
guarda('Fechadura_Porta_Malas', DET, tubo(np.array([pf - nf * .004, pf + nf * .003, pf + nf * .006]), .0125, PLA, 14, .011)); guarda('Fechadura_Porta_Malas', DET, tubo(np.array([pf, pf + nf * .004, pf + nf * .0075]), .0070, CRO, 12))
guarda('Escapamento', DET, tubo(rala(A([(-.42, 1.30, .285), (-.42, 1.78, .282), (-.42, 1.945, .272)]), .08), .021, 'Ferro_Freio', 14))


fonte = bpy.data.fonts.load('C:/Windows/Fonts/ariblk.ttf')
def texto(corpo, tam, prof, matriz, mat, nome, larg=None, negrito=.0):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = corpo; cu.size = tam; cu.extrude = prof; cu.offset = negrito; cu.resolution_u = 2; cu.font = fonte; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.space_character = 1.06
    o = bpy.data.objects.new('t', cu); bpy.context.scene.collection.objects.link(o); dg = bpy.context.evaluated_depsgraph_get(); me = o.evaluated_get(dg).to_mesh()
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    if larg:
        xs = [v.co.x for v in bm.verts]; k = larg / (max(xs) - min(xs))
        for v in bm.verts: v.co.x = (v.co.x - (max(xs) + min(xs)) / 2) * k
    m = de_bmesh(bm, mat, matriz, 25); o.to_mesh_clear(); bpy.data.objects.remove(o); guarda(nome, DET, m)

def assenta(p, dirx):
    """Matriz que deita um texto na superfície em p, com a leitura para dirx."""
    n = Vector(normal(p[None])[0]); x = Vector(dirx); x = (x - n * x.dot(n)).normalized(); y = n.cross(x); M = Matrix((x, y, n)).transposed().to_4x4(); M.translation = Vector(p) + n * .0008; return M
for x, t, l in ((-.550, '1.6/S', .140), (.520, 'CHEVROLET', .235)):
    x = -x   # no carro visto de trás: 1.6/S à esquerda e CHEVROLET à direita
    p = na_ponta(TRAS, [x], .822)[0]; Mt = assenta(p, (-1, 0, 0))
    texto(t, .038 if l < .15 else .030, .0022, Mt, PLA, 'Emblema_Traseiro', l + .006, .0022); Mt2 = Mt.copy(); Mt2.translation += Mt.to_3x3() @ Vector((0, 0, .0012)); texto(t, .038 if l < .15 else .030, .0022, Mt2, CRO, 'Emblema_Traseiro', l)
for s, lado_ in ((1, 'Esquerdo'), (-1, 'Direito')):
    y = -.600; p = Lado.de(A([(y, SUBIDA(y) + .4475)]))[0]; p = p + normal(p[None])[0] * .0135; p[0] *= s
    texto('CHEVETTE SL', .024, .0009, assenta(p, (0, s, 0)), CRO, f'Emblema_Lateral_{lado_}', .185)


# ------------------------------------------------------------------------------------------------ maçanetas, retrovisores e limpadores
hc = (.150, .800)
mc = rala(polilinha([(hc[0] - .066, hc[1] - .026, .022), (hc[0] + .066, hc[1] - .026, .022), (hc[0] + .066, hc[1] + .026, .022), (hc[0] - .066, hc[1] + .026, .022)], True, 6), .015, True); MC = Lado.de(mc)
m = chapa(Lado, [(MC, 'solda')], FOS, (.05, .05), fora=.0006, aba=0); m.mais(guarnicao(MC, [(.004, -.001), (.003, .0035), (-.001, .0045), (-.005, .003), (-.006, .0005)], PLA)); dos_dois_lados('Macaneta_{}a_Base', DET, m)
ph = Lado.de(A([hc]))[0]; nh = normal(ph[None])[0]
dos_dois_lados('Macaneta_{}a', DET, caixa(ph + nh * .004 + (0, 0, .006), (.012, .112, .024), PLA, .0045, 3))
pl = Lado.de(A([(hc[0] - .092, hc[1] + .004)]))[0]; nl = normal(pl[None])[0]; dos_dois_lados('Macaneta_{}a', DET, tubo(np.array([pl - nl * .002, pl + nl * .002, pl + nl * .004]), .0095, CRO, 12, .0085))

def forma_retro(v):
    f = (v.y + .055) / .11                     # 0 na frente (arredondada e menor), 1 atrás (boca do espelho)
    k = .70 + .30 * f; return (v.x * (.86 + .14 * f), v.y + .018 * (v.x / .085), v.z * k)
c0 = A((.795, -.560, .930))
dos_dois_lados('Retrovisor_{}o_Carcaca', DET, caixa(c0, (.166, .100, .104), PLA, .020, 4, molda=forma_retro))
dos_dois_lados('Retrovisor_{}o_Espelho', DET, caixa(c0 + (.004, .0515, .000), (.142, .004, .082), 'Espelho', .0015, 1, molda=lambda v: (v.x, v.y + .018 * (v.x / .085), v.z)))
pb = Lado.de(A([(-.585, .915)]))[0]
dos_dois_lados('Retrovisor_{}o_Base', DET, caixa(A((pb[0] + .016, -.585, .912)), (.052, .090, .040), PLA, .012, 3))

def na_janela(x, z, h): p = DeFrente.de(A([[x, z]])); return (p + normal(p) * h)[0]
for lado_, bx, px, x0, x1 in (('Motorista', .100, .300, .040, .545), ('Passageiro', -.360, -.190, -.440, .010)):
    base = Cima.de(A([(bx + .02, -.918)]))[0]; ponta_ = na_janela(px, .958, .020)
    guarda(f'Limpador_Braco_{lado_}', DET, tubo(np.array([base + (0, 0, -.004), base + (0, 0, .012), base + (0, 0, .020)]), .012, PLA, 8, .010))
    guarda(f'Limpador_Braco_{lado_}', DET, tubo(np.array([base + (0, .0, .014), (base + ponta_) / 2 + (0, -.006, .010), ponta_]), .0055, PLA, 5, .0035))
    q = np.array([na_janela(x, .953 - .010 * ((x - (x0 + x1) / 2) / .25)**2, .010) for x in np.linspace(x0, x1, 9)]); guarda(f'Limpador_Palheta_{lado_}', DET, tubo(q, .0042, PLA, 5))
    guarda(f'Limpador_Palheta_{lado_}', DET, tubo(q[2:7] + normal(q[2:7]) * .008, .0035, PLA, 5))


# ------------------------------------------------------------------------------------------------ caixas de roda e fundo
for nome, chave in (('Dianteira', 'd'), ('Traseira', 't')):
    cy = S.RODA[chave][0]; t = np.linspace(.09, math.pi - .09, 26); R = .428
    y, z = cy + R * np.cos(t), S.EIXO_Z + R * np.sin(t); z = np.minimum(z, .700)
    fora = Lado.de(np.c_[y, z]); xo = fora[:, 0] - .014; r0 = np.c_[cy + (R - .03) * np.cos(t), S.EIXO_Z + np.minimum((R - .03) * np.sin(t), .395)]
    P = np.stack([np.c_[xo, y, z], np.c_[np.full(26, .45), y, z]])
    m = perfilado(P, BOR, np.c_[0 * t, -np.cos(t), -np.sin(t)])
    cen = np.vstack([[(.45, cy, S.EIXO_Z)], P[1]]); m.junta(cen, [(0, i + 1, i + 2) for i in range(25)] , BOR, np.tile((1., 0, 0), (27, 1)))
    a, b, c = cen[0], cen[1], cen[2]
    if np.cross(b - a, c - a)[0] < 0: m.f[-25:] = [f[::-1] for f in m.f[-25:]]
    dos_dois_lados(f'Caixa_Roda_{nome}_{{}}a', 'Rodas', m)
# chapa escura fechando por baixo a frente e a traseira
for ys, z in (((-1.94, -1.05), .300), ((1.17, 1.83), .335)):
    v = A([(-.45, ys[0], z), (.45, ys[0], z), (.45, ys[1], z), (-.45, ys[1], z)]); guarda('Assoalho_Fundo', 'Chevette_SL', Malha().junta(v, [(3, 2, 1, 0)], ESC, np.tile((0, 0, -1.), (4, 1))))
