# Os quatro Ducktails (executado por ducktails.py, que traz as ferramentas). Metros; traseira em +Y, esquerda em +X, x sempre >= 0 aqui.
# Tampa: de x = -0,687 a 0,687; quina de trás em y ~ 1,925 e z ~ 0,868; fechadura em z = 0,822 no centro; letreiros entre z 0,808 e 0,834.
# ang: inclinação do lábio (graus); esp: espessura do lábio; aba: espessura da aba de trás; ka, kl, kb, kc: quanto cada ponta puxa a curva.

def labio(x, y, z): return np.c_[x, y, z]
def quinas(x1, *zonas): return [s * v for a, b, n in zonas for v in np.linspace(a, b, n) for s in (-1, 1)] + [0.]
NT, NB = 13, 9

# ================================================================================================ 1. Clássico
# Lábio baixo e macio, no espírito dos spoilers de borracha do Escort RS e do Kadett C GT/E: as pontas morrem na tampa e correm para a frente.
XC = .664
fimC = lambda a: suave(.360, XC + .030, a)
classico = dict(
    A=lambda a: 1.846 - .010 * (1 - (a / XC)**2) - .060 * cresce(a, .420, XC, 2.4),
    L=lambda a: labio(a, borda(a) + .026 - .034 * fimC(a), .9075 - .007 * (a / XC)**2 - .021 * fimC(a)),
    ang=lambda a: 24 - 27 * fimC(a), esp=.0075, aba=.0040, pe=.0030,
    C=lambda a: .8530 + 0 * a, D=lambda a: .8450 + 0 * a, ka=.42, kl=.40, kb=.26, kc=.12, nt=NT, nb=NB)
guarda('Classico', casca(classico, -XC, XC, .042, quinas(XC, (.50, .655, 10)), quina=.0030))

# ================================================================================================ 2. Esportivo
# Perfil dos ducktails de drift para Chevette 83-93 (lâmina média, passando da traseira): pontas em diagonal, levemente levantadas.
XE = .668
sobeE = lambda a: cresce(a, .300, XE, 2.2)
esportivo = dict(
    A=lambda a: 1.800 - .012 * (1 - (a / XE)**2) - .034 * cresce(a, .400, XE, 2.6),
    L=lambda a: labio(a + .026 * cresce(a, .400, XE, 2.4), borda(a) + .048 + .010 * sobeE(a), .9380 - .010 * (a / XE)**2 + .024 * sobeE(a)),
    ang=lambda a: 43 + 6 * sobeE(a), esp=.0062, aba=.0045,
    C=lambda a: .8600 + 0 * a, D=lambda a: .8420 + 0 * a, ka=.46, kl=.34, kb=.30, kc=.20, nt=NT + 1, nb=NB + 1)
guarda('Esportivo', casca(esportivo, -XE, XE, .042, quinas(XE, (.47, .66, 10)), mats=[PLA] + [PINT] * (len(secao(A([0., .1]), esportivo)) - 2)))
guarda('Esportivo', *parafusos(esportivo, (-.632, -.330, .330, .632)))

# ================================================================================================ 3. Largo
# Três partes, como nos kits largos de drift: o centro na tampa e duas ponteiras aparafusadas nos para-lamas, com a junta no mesmo corte da tampa.
XL = .720
voltaL = lambda a: cresce(a, .560, XL)
largo = dict(
    A=lambda a: 1.772 + .010 * (a / XL)**2 - .034 * cresce(a, .560, XL),
    L=lambda a: labio(a + .056 * cresce(a, .560, XL), borda(a) + .064 - .018 * voltaL(a), .9240 - .008 * (a / XL)**2 - .010 * voltaL(a)),
    ang=lambda a: 25 - 4 * voltaL(a), esp=.0070, aba=.0050,
    C=lambda a: .8500 - .006 * voltaL(a), D=lambda a: .8000 + recorte(a, .021, .040, .0430), ka=.48, kl=.42, kb=.34, kc=.20, nt=NT, nb=NB)
matL = [PLA] + [PINT] * (len(secao(A([0., .1]), largo)) - 2)
guarda('Largo', casca(largo, -.6845, .6845, .045, quinas(.68, (.014, .046, 9), (.61, .675, 4)), mats=matL))
lado_ = casca(largo, .6895, XL, .0105, mats=matL, moldada=True); guarda('Largo', lado_, lado_.espelho())
guarda('Largo', *parafusos(largo, (-.648, -.500, -.350, -.200, -.075, .075, .200, .350, .500, .648)))

# ================================================================================================ 4. Agressivo
# Lâmina alta e muito curva, dos ducktails artesanais e do CWD: abas laterais que nascem lá na frente, pontas altas, centro mais baixo e régua preta no lábio.
XA = .672
pontaA = lambda a: cresce(a, .180, XA, 2.4)
agressivo = dict(
    A=lambda a: 1.782 - .014 * (1 - (a / XA)**2) - .165 * cresce(a, .440, XA, 3.),
    L=lambda a: labio(a + .034 * cresce(a, .380, XA, 2.4), borda(a) + .066 + .020 * pontaA(a), .9760 - .006 * (a / XA)**2 + .044 * pontaA(a)),
    ang=lambda a: 64 - 8 * pontaA(a), esp=.0066, aba=.0050,
    C=lambda a: .8560 + 0 * a, D=lambda a: .8000 + recorte(a, .021, .040, .0430), ka=lambda a: .54 - .32 * cresce(a, .44, XA), kl=.42, kb=.38, kc=.26, nt=NT + 2, nb=NB + 1)
matA = [PLA] + [PINT] * (len(secao(A([0., .1]), agressivo)) - 2)
guarda('Agressivo', casca(agressivo, -XA, XA, .042, quinas(XA, (.014, .046, 9), (.42, .662, 13)), mats=matA))
guarda('Agressivo', *parafusos(agressivo, (-.632, -.480, -.320, -.160, .160, .320, .480, .632)))
# régua (gurney): tira preta de 3 mm que passa 13 mm do lábio, encostada por trás dele
x = np.linspace(-.664, .664, 45); a = np.abs(x); L = agressivo['L'](a); g = np.radians(agressivo['ang'](a))[:, None]; e = agressivo['esp']
t = np.c_[0 * a, np.cos(g), np.sin(g)]; n = np.c_[0 * a, -np.sin(g), np.cos(g)]; L[:, 0] *= np.where(x < 0, -1, 1); b = L - n * (e + .0004)
R = np.stack([b + t * u - n * v for u, v in ((-.016, 0), (-.016, .0026), (-.0155, .0030), (.0125, .0030), (.0130, .0025), (.0130, .0005), (.0125, 0), (.0, 0))])
guarda('Agressivo', perfilado(np.concatenate([R, R[:1]]), PLA, A([0, 1., -.3]), tampas=True, vinco=40))
