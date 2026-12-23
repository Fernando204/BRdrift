# As peças de cada carro (executado por kits_carros.py, com as ferramentas e medidas de lá).
if CARRO == 'golf_gti':
    splitter('Splitter_Maxton', BRI, .045, .020)
    splitter('Splitter_Racing', CARB, .078, .012, base=PINT); aletas_frente('Splitter_Racing', CARB, (.90,), .080)
    canards('Canards', CARB, 33, 50, [(.30, .375), (.40, .47)], .050)
    saia('Saias_Maxton', BRI, 'lamina', .048); aleta_da_saia('Saias_Maxton', BRI, .044)
    saia('Saias_Clubsport', PINT, 'lisa', .036)
    difusor('Difusor_Maxton', BRI, (.10, .27), larg=.40)
    difusor('Difusor_Racing', CARB, (0, .16, .32), larg=.42, ponta=.075, baixo=.075, luz=False)
    aba_traseira('Aerofolio_Maxton', BRI, .575, 1.45, 1.85, .012, .060, .10)
    aba_traseira('Aerofolio_Clubsport', PINT, .575, 1.45, 1.85, .050, .115, .13)
    asa_com_pes('Aerofolio_TCR', CARB, .66, .21, 1.545, 1.86, .36, (1.44, 1.60))
    alargadores('Alargadores_Discretos', BRI, .040, .016, 'aba')
    alargadores('Alargadores_Widebody', PINT, .088, .048, 'rebite')
    guelras('Capo_Guelras', BRI, .24, .44, -1.62, -1.34)

if CARRO == 'civic_type_r':
    splitter('Splitter_Mugen', BRI, .040, .024)
    splitter('Splitter_Racing', CARB, .072, .014); aletas_frente('Splitter_Racing', CARB, (.90,), .076)
    canards('Canards', CARB, 34, 49, [(.36, .43), (.47, .54)], .048)
    saia('Saias_Mugen', BRI, 'lamina', .040); aleta_da_saia('Saias_Mugen', BRI, .038)
    saia('Saias_Racing', CARB, 'lamina', .066); aleta_da_saia('Saias_Racing', CARB, .062)
    difusor('Difusor_Mugen', CARB, (.26, .42), larg=.52, ponta=.045, baixo=.045)
    aba_traseira('Aerofolio_Ducktail', PINT, .60, 1.95, 2.25, .055, .060, .14)
    asa_com_pes('Aerofolio_Mugen', CARB, .70, .24, 1.345, 2.27, .40, (1.99, 2.13))
    asa_com_pes('Aerofolio_GT', CARB, .84, .27, 1.50, 2.36, .34, (1.98, 2.13))
    alargadores('Alargadores_Widebody', PINT, .085, .045, 'rebite')
    guelras('Capo_Guelras', CARB, .40, .58, -1.66, -1.40)

if CARRO == 'escort_xr3':
    splitter('Splitter_RS', PINT, .050, .010)
    splitter('Splitter_Rali', FOS, .085, .006, base=PINT)
    saia('Saias_RS_Turbo', PINT, 'lisa', .055)
    saia('Saias_Rali', FOS, 'lamina', .075)
    difusor('Difusor_Track', FOS, (.12, .30), larg=.40, baixo=.09)
    aba_traseira('Aerofolio_RS', PINT, .66, 1.80, 2.06, .060, .070, .12)
    asa_com_pes('Aerofolio_Cosworth', PINT, .64, .24, 1.16, 2.10, .42, (1.80, 1.93))
    alargadores('Alargadores_RS_Turbo', PINT, .060, .034, 'liso')
    alargadores('Alargadores_Rali', PINT, .095, .062, 'rebite')
    guelras('Capo_RS_Turbo', FOS, .22, .42, -1.42, -1.20, 4)

if CARRO == 'gol_g5':
    splitter('Splitter_Street', FOS, .045, .012)
    splitter('Splitter_Track', CARB, .075, .010, base=PINT); aletas_frente('Splitter_Track', CARB, (.88,), .076)
    saia('Saias_Street', PINT, 'lisa', .040)
    saia('Saias_Track', FOS, 'lamina', .062); aleta_da_saia('Saias_Track', FOS, .056)
    difusor('Difusor_Street', FOS, (.13, .33), larg=.45, baixo=.10)
    aba_traseira('Aerofolio_Teto', PINT, .53, 1.28, 1.62, .030, .100, .13)
    asa_com_pes('Aerofolio_Track', CARB, .62, .20, 1.60, 1.66, .34, (1.22, 1.38))
    alargadores('Alargadores_Rallye', FOS, .055, .022, 'aba')
    alargadores('Alargadores_Widebody', PINT, .088, .050, 'rebite')
    tomada('Capo_Tomada', PINT, .20, .235, -1.53, -1.115, .055)

if CARRO == 'porsche_930':
    splitter('Splitter_RSR', PINT, .045, .010)
    splitter('Splitter_RWB', FOS, .085, .012, base=PINT); aletas_frente('Splitter_RWB', FOS, (.90,), .085)
    canards('Canards_RWB', FOS, 36, 56, [(.27, .34), (.37, .44)], .060)
    saia('Saias_RSR', PINT, 'lisa', .045)
    saia('Saias_Hakama', FOS, 'lamina', .095); aleta_da_saia('Saias_Hakama', FOS, .085)
    difusor('Difusor_RWB', FOS, (.15, .36), larg=.46, baixo=.05, fundo=.40)
    asa_com_pes('Aerofolio_RWB', PINT, .74, .27, 1.225, 2.14, .44, (1.84, 2.00))
    asa_com_pes('Aerofolio_38_RSR', PINT, .70, .22, 1.070, 2.16, .42, (1.86, 2.02), placas=False)
    alargadores('Alargadores_RWB', PINT, .105, .072, 'rebite')
    alargadores('Alargadores_RSR', PINT, .075, .042, 'liso')

if CARRO == 'mustang':
    splitter('Splitter_GT350R', PINT, .040, .010)
    splitter('Splitter_Trans_Am', FOS, .090, .0)
    saia('Saias_Shelby', PINT, 'lisa', .045)
    saia('Saias_Pro_Touring', FOS, 'lamina', .070)
    difusor('Difusor_Pro_Touring', FOS, (.12, .32), larg=.42, baixo=.10)
    aba_traseira('Aerofolio_Ducktail', PINT, .80, 2.02, 2.24, .075, .045, .15)
    asa_com_pes('Aerofolio_Trans_Am', PINT, .70, .20, 1.045, 2.20, .46, (1.96, 2.09), placas=False, pe=PINT)
    alargadores('Alargadores_GT350R', PINT, .050, .026, 'liso')
    alargadores('Alargadores_Trans_Am', PINT, .100, .066, 'rebite')
    guelras('Capo_Guelras', FOS, .36, .56, -1.62, -1.30, 6)

if CARRO == 'saveiro':
    splitter('Splitter_Street', FOS, .045, .010)
    splitter('Splitter_Track', CARB, .075, .008, base=PINT)
    saia('Saias_Street', PINT, 'lisa', .040)
    saia('Saias_Track', FOS, 'lamina', .065); aleta_da_saia('Saias_Track', FOS, .058)
    difusor('Difusor_Street', FOS, (.13, .33), larg=.45, baixo=.12)
    aba_traseira('Aerofolio_Teto', PINT, .60, .30, .62, .022, .085, .12)
    aba_traseira('Aerofolio_Cacamba', PINT, .82, 2.19, 2.30, .070, .050, .035, ye=lambda x: 2.250 + 0 * x)
    alargadores('Alargadores_Cross', FOS, .070, .040, 'aba')
    alargadores('Alargadores_Widebody', PINT, .092, .056, 'rebite')
    tomada('Capo_Tomada', PINT, .22, .26, -1.62, -1.10, .060)
    # santo antônio: arco principal, pernas para trás e travessa com dois faróis de milha
    N = 'Santo_Antonio'; zb = 1.022
    guarda(N, cano([(-.775, .640, zb), (-.700, .625, 1.445), (.700, .625, 1.445), (.775, .640, zb)], .030, ACO), cano([(-.735, .632, 1.250), (.735, .632, 1.250)], .018, ACO))
    for k in (1, -1): guarda(N, cano([(.690 * k, .630, 1.425), (.740 * k, 1.060, 1.240), (.780 * k, 1.420, zb)], .024, ACO), solido([(.59, zb - .006), (.69, zb - .006), (.69, zb + .010), (.59, zb + .010)], .775 * k - .040, .775 * k + .040, FOS), solido([(1.37, zb - .006), (1.47, zb - .006), (1.47, zb + .010), (1.37, zb + .010)], .780 * k - .036, .780 * k + .036, FOS))
    # capota marítima: lona esticada com travessas e trilho em volta
    N = 'Capota_Maritima'; X = np.linspace(-.800, .800, 21); Y = np.linspace(.585, 2.185, 49); cur = 1 - np.abs(X / .8)**2.6
    Zc = A([[1.036 + .016 * c * (.72 + .28 * abs(math.cos(math.pi * (y - .585) / .40))) for c in cur] for y in Y]); G = A([[(x, y, z) for x, z in zip(X, l)] for y, l in zip(Y, Zc)]); guarda(N, perfilado(G, FOS, A([0, 0, 1.]), vinco=60), perfilado(G - (0, 0, .006), FOS, A([0, 0, -1.]), vinco=60))
    for k in (1, -1): guarda(N, solido([(.580, 1.012), (2.190, 1.012), (2.190, 1.042), (.580, 1.042)], .812 * k - .016, .812 * k + .016, FOS, .004))
    for y in (.585, 2.185): guarda(N, solido([(y - .014, 1.012), (y + .014, 1.012), (y + .014, 1.043), (y - .014, 1.043)], -.80, .80, FOS, .004))

if CARRO == 'civic_cupe':
    splitter('Splitter_Spoon', PINT, .042, .012)
    splitter('Splitter_Track', CARB, .078, .012, base=PINT); aletas_frente('Splitter_Track', CARB, (.90,), .080)
    canards('Canards', CARB, 38, 52, [(.33, .39), (.42, .48)], .050)
    saia('Saias_Type_R', PINT, 'lisa', .040)
    saia('Saias_Track', CARB, 'lamina', .062); aleta_da_saia('Saias_Track', CARB, .058)
    difusor('Difusor_Track', CARB, (.12, .30), larg=.42, ponta=.055, baixo=.085)
    aba_traseira('Aerofolio_Spoon', PINT, .640, 1.95, 2.16, .055, .050, .13)
    asa_com_pes('Aerofolio_Mugen', PINT, .66, .20, 1.255, 2.13, .46, (1.86, 1.99), pe=PINT)
    asa_com_pes('Aerofolio_GT_3D', CARB, .74, .25, 1.400, 2.20, .34, (1.84, 1.99), meio=.045)
    alargadores('Alargadores_Discretos', FOS, .046, .020, 'aba')
    alargadores('Alargadores_Hyper_Wide', PINT, .092, .058, 'rebite')
    guelras('Capo_Guelras', CARB, .26, .46, -1.62, -1.34)
    tomada('Capo_Tomada', PINT, .19, .225, -1.60, -1.12, .055)
    aba_traseira('Defletor_Vidro', BRI, .530, .9, 1.0, -.010, .170, .06, cai=.25, ye=lambda x: .972 - .02 * (x / .53)**2)

    # ---- para-choques esportivos: a parte de cima é a original recortada e o pé é o mesmo do original, por isso splitter, canards e
    #      difusor servem nos dois. Ferramentas dos para-choques do Mustang (fachada, casca, moldura...).
    exec(trecho(M1, 'def volta_de(', '# contornos:')); exec(trecho(M1, 'def fachada(', 'INC_F, INC_T')); exec(trecho(M1, 'sx = lambda', 'NOR_F, NOR_T')); exec(trecho(M2, 'def moldura(', 'BX = lambda'))
    EMENDA = .0062

    def base_parachoque(orig, sent, z1, z0, zp, cy):
        """Contornos do para-choque original no corte (z1) e perto do pé (zp) e a superfície nova entre os dois."""
        arv = arvore(lambda n: n == orig); P = triangulos(orig)[0]; L = []
        for z in (z1, zp):       # corte exato da chapa: o ponto mais de fora em cada direção, até a borda da caixa de roda
            g = []
            for t in P:
                c = [a + (b - a) * (z - a[2]) / (b[2] - a[2]) for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])) if (a[2] - z) * (b[2] - z) < 0]
                if len(c) == 2: g.append((c[0][:2], c[1][:2]))
            g = A(g) - (0, cy); a, e = g[:, 0], g[:, 1] - g[:, 0]; q = g.reshape(-1, 2); q = q[q[:, 0] > .80]; b = q[np.argmin(q[:, 1] * sent)]; r = []; an = np.radians(np.arange(0, 130, .5))
            for w in an:
                d = A([math.sin(w), sent * math.cos(w)]); den = d[0] * e[:, 1] - d[1] * e[:, 0]; den = np.where(np.abs(den) < 1e-12, np.nan, den); k = (a[:, 0] * e[:, 1] - a[:, 1] * e[:, 0]) / den; u = (a[:, 0] * d[1] - a[:, 1] * d[0]) / den
                ok = (u >= -1e-6) & (u <= 1 + 1e-6) & (k > .3); r.append(k[ok].max() if ok.any() else np.nan)
            r = A(r); ok = ~np.isnan(r); p_ = np.c_[r * np.sin(an), sent * r * np.cos(an)][ok]; p_ = np.vstack([p_[p_[:, 1] * sent > b[1] * sent + .004], b]) + (0, cy)
            L.append(Contorno(sent, p_, None)); print('contorno', orig, z, L[-1].p[0].round(3), L[-1].p[-1].round(3), 'fim', round(L[-1].fim, 3))
        inc, nor = inclinacao(arv, L[0], sent, z1), normais_do_corte(orig, L[0], z1)
        return L[0], lambda d: fachada(L[0], L[1], z1, z0, inc, d, nt=nor)

    def fendas(volta, ys, z0, z1, larg=.020, deita=.030):
        """Fendas verticais inclinadas na lateral do para-choque."""
        r = []
        for y in ys: s = volta.s_do_y(y); c = polilinha([(s, z0, .008), (s + larg, z0, .008), (s + larg - deita, z1, .008), (s - deita, z1, .008)], arco=3); r += [c, espelha2(c)]
        return r

    # dianteiro: boca larga com réguas e os faróis de neblina dentro dela, queixo saliente e fendas atrás dos cantos
    N = 'Para_Choque_Dianteiro'; Z1, Z0 = .500, .254; V, faz = base_parachoque(N, -1, Z1, Z0, .278, -1.55)
    PX = lambda pts: polilinha(sx(V, pts), arco=5); SX = lambda x: math.copysign(float(V.s_do_x(abs(x))), x)
    f = faz(lambda s, z: .012 * suave(.286, .262, z) * (1 - suave(.75, 1.0, s)) + .007 * suave(.455, .435, z) * suave(.405, .425, z) * (1 - suave(.42, .52, s)))
    boca = simetrica(PX([(0, .424), (.425, .419, .030), (.480, .345, .030), (.455, .292, .022), (0, .286)])); lat = fendas(V, (-1.905, -1.945), .345, .440)
    guarda(N, recorta(N, Z1), casca(f, simetrica(denso_meia([(0, Z1 + EMENDA), (V.fim, Z1 + EMENDA), (V.fim, Z0), (0, Z0)])), PINT, furos=[denso(c, .03) for c in [boca] + lat], grade=(.045, .024), quina=.005,
           extras=np.vstack([linhas((z,), -V.fim + .02, V.fim - .02, p_) for z, p_ in ((.262, .02), (.270, .02), (.278, .02), (.432, .035), (.445, .035))]), fundo=lambda q: .050 if q[1] < Z1 - .01 and abs(q[0]) < V.fim - .01 else .012, matborda=lambda q: BRI if Z0 + .01 < q[1] < Z1 - .01 and abs(q[0]) < V.fim - .01 else PINT))
    guarda(N, casca(recuada(f, .052), denso(borracha(boca, .008), .05), FOS, grade=(.06, .05), borda=False), moldura(f, boca, .010, .005, .004, BRI, .035))
    for c in lat: guarda(N, casca(recuada(f, .040), borracha(c, .005), FOS, grade=(.08, .06), borda=False))
    for z in (.316, .340, .364, .388): guarda(N, barra(f, SX(-.285), SX(.285), z, .014, .030, .0045, BRI))
    for k in (1, -1):
        s = SX(.375) * k; p = f(A([[s, .352]]))[0][0]; c = (p[0], p[2]); y = p[1]
        guarda(N, divisoria(f, SX(.295) * k, .288, .421, .006, .044, .005, BRI), tubo(c, .049, .041, y + .055, y + .010, BRI, 24, y + .034), disco(c, .042, y + .030, -1, ACO, 20, -.012), disco(c, .0415, y + .015, -1, 'Vidro_Lente', 20))

    # traseiro: recorte preto com aletas no centro, refletores nos cantos e as mesmas fendas atrás da roda
    N = 'Para_Choque_Traseiro'; Z1, Z0 = .520, .312; V, faz = base_parachoque(N, 1, Z1, Z0, .345, 1.45)
    f = faz(lambda s, z: .010 * suave(.375, .345, z) * suave(.58, .70, s) * (1 - suave(.90, 1.05, s)))
    fr = [(SX(.690), Z0), (SX(.668), .345), (SX(.622), .432), (SX(.598), .444), (0, .447)]; lat = fendas(V, (1.830, 1.870), .365, .460, .020, .030); refl = PX([(.705, .398, .006), (.800, .398, .006), (.796, .420, .006), (.700, .420, .006)])
    guarda(N, recorta(N, Z1), casca(f, simetrica(denso_meia([(0, Z1 + EMENDA), (V.fim, Z1 + EMENDA), (V.fim, Z0)] + fr)), PINT, furos=[denso(c, .03) for c in lat], grade=(.045, .024), quina=.005,
           extras=np.vstack([linhas((z,), -V.fim + .02, V.fim - .02, .035) for z in (.455, .47)]), fundo=lambda q: .040 if q[1] < Z1 - .01 and abs(q[0]) < V.fim - .01 else .012, matborda=lambda q: BRI if Z0 + .01 < q[1] < Z1 - .01 and abs(q[0]) < V.fim - .01 else PINT))
    painel = simetrica(denso_meia([(0, .455), (SX(.605), .452), (SX(.632), .438), (SX(.679), .345), (SX(.700), Z0 + .001), (0, Z0 + .001)]))
    guarda(N, casca(recuada(f, .020), denso(painel, .035), FOS, grade=(.05, .035), quina=.003, fundo=lambda q: .03))
    for c in lat: guarda(N, casca(recuada(f, .034), borracha(c, .005), FOS, grade=(.08, .06), borda=False))
    for x in (.10, .245, .39):
        for k in (1, -1):
            yy = lambda z: float(f(A([[SX(x) * k, z]]))[0][0, 1]); guarda(N, solido([(yy(.44) - .035, .438), (yy(.44) - .010, .438), (yy(.36) + .014, .362), (yy(.33) + .014, Z0 + .012), (yy(.33) + .004, Z0 - .004), (yy(.33) - .06, Z0 - .004)], x * k - .004, x * k + .004, BRI, .0012))
    for c in (refl, espelha2(refl)): guarda(N, casca(lambda q: (lambda r: (r[0] + r[1] * .003, r[1], r[2]))(f(q)), denso(c, .025), REFL, grade=(.03, .02), quina=.0025, fundo=lambda q: .008))
