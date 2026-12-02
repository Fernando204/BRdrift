# Porsche 911 (930) Turbo 1975 — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "Porsche 911 (930) Turbo 1975", de Lexyc16 (CC-BY-4.0)
#        https://sketchfab.com/3d-models/porsche-911-930-turbo-1975-de1ffd344c41481892511f7fd332c136
#
# O original vem em escala reduzida (3,40 m de comprimento) e fora da origem: aqui ele vai para o
# tamanho real do 930 (4,29 m; entre-eixos 2,27 m), com o chão em z = 0. Não tem interior (só uma caixa
# preta atrás de vidros escuros) nem volante: os vidros ficam claros e o interior é montado aqui, simples,
# no estilo do 930 (bancos concha, painel com 5 mostradores, volante de 3 raios, console e alavanca).
#
# Uso (Blender): ns = {'__file__': r'<repo>/blender/scripts/importados/porsche_930.py'}
#                exec(open(ns['__file__'], encoding='utf-8').read(), ns); ns['run']()
import bpy, bmesh, math, os
import numpy as np
from mathutils import Matrix, Vector

C = {}
exec(open(os.path.join(os.path.dirname(__file__), 'comum.py'), encoding='utf-8').read(), C)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', 'porsche_911_930_turbo_1975.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'porsche_930.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'porsche_930.blend')
ESCALA = 1.262                               # 4,291 m (930 real) / 3,40 m (modelo)
LADO = {1: 'Esquerda', -1: 'Direita'}
LADO_M = {1: 'Esquerdo', -1: 'Direito'}

# interior (Blender: frente -Y, motorista +X)
X_MOT = 0.36                                 # eixo do banco e do volante do motorista
VOLANTE_C = Vector((X_MOT, -0.36, 0.76))     # centro do aro
VOLANTE_N = Vector((0, math.cos(math.radians(24)), math.sin(math.radians(24))))   # normal do aro (para o motorista)
QUADRIL = Vector((X_MOT, 0.30, 0.45))        # ponto do quadril do motorista
Z_PISO = 0.24


def materiais():
    M = C['material']
    def r(antigo, novo, **kw):
        m = bpy.data.materials.get(antigo)
        if m is not None:
            m.name = novo
        return M(novo, **kw)
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    out = dict(
        pintura=r('Material.001', 'Pintura_Porsche', cor=srgb('#141416'), metal=0.15, rugosidade=0.3, clearcoat=1.0),
        preto=r('Material.002', 'Plastico_Preto', cor=(0.02, 0.02, 0.021), metal=0.1, rugosidade=0.5),
        faixa=r('Material.003', 'Faixa_Traseira'),
        roda=r('Material.005', 'Roda_Liga'),
        vermelha=r('Material.006', 'Lente_Vermelha'),
        cromo=r('Material.007', 'Cromado'),
        pneu=r('Material.008', 'Pneu', cor=(0.022, 0.022, 0.024), rugosidade=0.88),
        fosco=r('Material.009', 'Preto_Fosco'),
        farol=r('Material.010', 'Lente_Farol'),
        ambar=r('Material.011', 'Lente_Ambar', cor=(0.9, 0.35, 0.02), alfa=0.85),
        re=r('Material.012', 'Lente_Re_Branca', cor=(0.85, 0.85, 0.85), alfa=0.7),
        lente=r('Material.013', 'Vidro_Lente'),
        vidro=r('Material.014', 'Vidro', cor=(0.06, 0.08, 0.08), rugosidade=0.03, alfa=0.3),
        couro=M('Interior_Couro', cor=(0.025, 0.024, 0.023), rugosidade=0.55),
        carpete=M('Interior_Carpete', cor=(0.03, 0.03, 0.03), rugosidade=0.95),
        painel=M('Interior_Painel', cor=(0.035, 0.035, 0.037), rugosidade=0.7),
        mostrador=M('Interior_Mostradores', cor=(0.01, 0.01, 0.012), rugosidade=0.2),
        aro=M('Interior_Aro_Cromado', cor=(0.8, 0.8, 0.82), metal=1.0, rugosidade=0.2),
        forro=M('Interior_Forro', cor=(0.03, 0.03, 0.032), rugosidade=0.95),
    )
    b = next(n for n in out['vidro'].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Transmission Weight'].default_value = 0.0          # vidro comum (o jogo controla a transparência)
    return out


# ------------------------------------------------------------------ peças simples do interior
def _caixa(bm, c, s, bisel=0.0):
    """Caixa (centro c, tamanho s) com cantos chanfrados opcionais, acrescentada ao bmesh."""
    g = bmesh.ops.create_cube(bm, size=1.0)['verts']
    for v in g:
        v.co = Vector((c[0] + v.co.x * s[0], c[1] + v.co.y * s[1], c[2] + v.co.z * s[2]))
    if bisel > 0:
        edges = list({e for v in g for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bisel, segments=2, affect='EDGES', profile=0.5)
    return g


def _cilindro(bm, c, raio, altura, eixo=Vector((0, 0, 1)), seg=24):
    r = bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=raio, radius2=raio, depth=altura)
    R = Vector((0, 0, 1)).rotation_difference(eixo).to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=Matrix.Translation(c) @ R, verts=r['verts'])
    return r['verts']


def _objeto(nome, bm, mat):
    me = bpy.data.meshes.new(nome)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = False
    o = bpy.data.objects.new(nome, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def _girar(o, angulo, eixo, centro):
    o.data.transform(Matrix.Translation(centro) @ Matrix.Rotation(angulo, 4, eixo) @ Matrix.Translation(-centro))


def interior(mats):
    criados = []
    # assoalho e carpete (um pouco acima do assoalho do modelo)
    bm = bmesh.new()
    _caixa(bm, (0, 0.15, Z_PISO - 0.01), (1.36, 1.9, 0.02))
    _caixa(bm, (0, -0.80, 0.42), (1.34, 0.03, 0.38))                    # parede corta-fogo (atrás do painel)
    _caixa(bm, (0, 1.10, 0.52), (1.30, 0.04, 0.56))                     # divisória atrás do banco traseiro
    criados.append(_objeto('Interior_Assoalho', bm, mats['carpete']))
    # túnel central e console
    bm = bmesh.new()
    _caixa(bm, (0, -0.10, Z_PISO + 0.06), (0.20, 1.40, 0.12), 0.02)
    _caixa(bm, (0, -0.62, 0.50), (0.24, 0.22, 0.30), 0.02)              # console sob o painel
    criados.append(_objeto('Interior_Console', bm, mats['painel']))
    # painel: corpo, capota dos instrumentos e 5 mostradores redondos diante do motorista
    bm = bmesh.new()
    _caixa(bm, (0, -0.66, 0.74), (1.34, 0.26, 0.20), 0.03)
    _caixa(bm, (0, -0.72, 0.855), (1.30, 0.20, 0.05), 0.02)
    _caixa(bm, (X_MOT, -0.58, 0.79), (0.56, 0.12, 0.11), 0.03)          # capota dos instrumentos
    criados.append(_objeto('Interior_Painel', bm, mats['painel']))
    bm = bmesh.new(); bm2 = bmesh.new()
    for i, dx in enumerate((-0.2, -0.1, 0.0, 0.1, 0.2)):
        r = 0.05 if i == 2 else 0.04
        c = Vector((X_MOT + dx, -0.515, 0.78 if i in (1, 2, 3) else 0.77))
        _cilindro(bm, c, r * 0.86, 0.012, Vector((0, 1, 0)))
        _cilindro(bm2, c + Vector((0, -0.004, 0)), r, 0.014, Vector((0, 1, 0)))
    criados.append(_objeto('Interior_Mostradores', bm, mats['mostrador']))
    criados.append(_objeto('Interior_Mostradores_Aros', bm2, mats['aro']))
    # alavanca do câmbio
    bm = bmesh.new()
    _cilindro(bm, Vector((0, -0.12, 0.46)), 0.009, 0.32, Vector((0, -0.25, 1)).normalized(), 10)
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=0.025,
                              matrix=Matrix.Translation((0, -0.16, 0.62)))
    criados.append(_objeto('Interior_Cambio', bm, mats['couro']))
    # bancos: dois concha na frente (encosto alto, com o apoio de cabeça) e um pequeno banco traseiro
    for s in (1, -1):
        x = s * X_MOT
        bm = bmesh.new()
        _caixa(bm, (x, 0.30, 0.34), (0.50, 0.50, 0.11), 0.04)            # assento
        _caixa(bm, (x + s * 0.0, 0.30, 0.31), (0.36, 0.40, 0.10), 0.02)  # base
        o = _objeto('Banco_' + LADO[s], bm, mats['couro'])
        bm = bmesh.new()
        _caixa(bm, (x, 0.58, 0.70), (0.50, 0.11, 0.62), 0.04)            # encosto
        _caixa(bm, (x, 0.60, 1.06), (0.28, 0.09, 0.16), 0.035)           # apoio de cabeça
        for dx in (-0.21, 0.21):                                          # abas laterais (concha)
            _caixa(bm, (x + dx, 0.53, 0.62), (0.07, 0.12, 0.44), 0.025)
        e = _objeto('Banco_Encosto_' + LADO[s], bm, mats['couro'])
        _girar(e, math.radians(-14), 'X', Vector((x, 0.55, 0.40)))       # encosto inclinado para trás
        criados += [o, e]
    bm = bmesh.new()
    _caixa(bm, (0, 0.84, 0.36), (1.06, 0.30, 0.10), 0.035)
    _caixa(bm, (0, 1.03, 0.58), (1.06, 0.10, 0.42), 0.035)
    criados.append(_objeto('Banco_Traseiro', bm, mats['couro']))
    # laterais internas atrás das portas (entre a porta e a divisória)
    bm = bmesh.new()
    for s in (1, -1):
        _caixa(bm, (s * 0.66, 0.80, 0.56), (0.04, 0.62, 0.56), 0.01)
    criados.append(_objeto('Interior_Laterais', bm, mats['couro']))
    # retrovisor interno: logo abaixo da moldura do para-brisa (topo em z 1,233), acima da linha dos olhos
    bm = bmesh.new()
    _caixa(bm, (0, -0.19, 1.185), (0.20, 0.02, 0.05), 0.01)
    _caixa(bm, (0, -0.21, 1.215), (0.02, 0.03, 0.03))
    criados.append(_objeto('Retrovisor_Interno', bm, mats['painel']))
    # coluna de direção (fixa) e volante de 3 raios (gira no eixo da coluna)
    bm = bmesh.new()
    _cilindro(bm, VOLANTE_C - VOLANTE_N * 0.16, 0.025, 0.24, VOLANTE_N, 12)
    criados.append(_objeto('Coluna_Direcao', bm, mats['painel']))
    bm = bmesh.new()
    _toro(bm, 0.19, 0.014, 40, 10)                                       # aro de 380 mm, como o do 930
    _cilindro(bm, Vector((0, 0, -0.025)), 0.045, 0.04, Vector((0, 0, 1)), 20)   # cubo
    # raios às 3, 9 e 6 horas (no plano do aro, +Y local aponta para baixo: ver a base abaixo)
    for ang in (0, 180, 90):
        a = math.radians(ang)
        d = Vector((math.cos(a), math.sin(a), 0))
        v = _caixa(bm, d * 0.115, (0.15, 0.03, 0.008))
        R = Matrix.Rotation(a, 4, 'Z')
        bmesh.ops.transform(bm, matrix=Matrix.Translation(d * 0.115) @ R @ Matrix.Translation(-d * 0.115), verts=v)
        bmesh.ops.translate(bm, vec=Vector((0, 0, -0.012)), verts=v)
    vol = _objeto('Volante', bm, mats['couro'])
    # base do volante: Z = eixo da coluna (para o motorista), X = lateral do carro, Y = Z x X (para baixo/frente)
    z = VOLANTE_N.normalized(); x = Vector((1, 0, 0)); x = (x - z * x.dot(z)).normalized(); y = z.cross(x)
    vol.matrix_world = Matrix.Translation(VOLANTE_C) @ Matrix((x, y, z)).transposed().to_4x4()
    for p in vol.data.polygons:
        p.use_smooth = True
    criados.append(vol)
    return criados


CABINE_C = Vector((0, 0.2, 0.8))               # um ponto no meio da cabine


def forro(origem, mat, nome, recuo=0.008, dentro=None):
    """Forro da casca pintada: o modelo original é uma casca só, e de dentro se via o verso da pintura (que no
    jogo reflete o céu e a grama). Copia as faces voltadas para fora da cabine (as voltadas para dentro, como os
    batentes, já mostram a pintura do lado certo), 8 mm para dentro e viradas para a cabine."""
    me = origem.data.copy()
    me.name = nome
    bm = bmesh.new()
    bm.from_mesh(me)
    apagar = [f for f in bm.faces if (f.calc_center_median() - CABINE_C).dot(f.normal) <= 0
              or (dentro is not None and not dentro(f.calc_center_median()))]
    bmesh.ops.delete(bm, geom=apagar, context='FACES')
    bm.normal_update()
    for v in bm.verts:
        v.co -= v.normal * recuo
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(mat)
    o = bpy.data.objects.new(nome, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def forrar(novos, mat):
    """Teto e carroceria (só dentro da cabine) ganham forro fixo; o das portas vai junto com o forro de cada
    porta, para abrir com ela."""
    cabine = lambda c: abs(c.x) < 0.9 and (-1.0 < c.y < 1.15 and c.z > 0.12 or 1.15 <= c.y < 1.45 and c.z > 0.75)
    criados = [forro(novos['Teto'], mat, 'Interior_Forro'),
               forro(novos['Carroceria'], mat, 'Interior_Forro_Carroceria', dentro=cabine)]
    for lado in LADO.values():
        f = forro(novos['Porta_' + lado], mat, 'Forro_Porta_%s_Casca' % lado)
        alvo = novos['Forro_Porta_' + lado]
        with bpy.context.temp_override(active_object=alvo, object=alvo, selected_objects=[alvo, f],
                                       selected_editable_objects=[alvo, f]):
            bpy.ops.object.join()
        C['renomear'](alvo, 'Forro_Porta_' + lado)
    return criados


def _toro(bm, R, r, nu, nv):
    vs = []
    for i in range(nu):
        a = 2 * math.pi * i / nu
        anel = []
        for j in range(nv):
            b = 2 * math.pi * j / nv
            anel.append(bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b))))
        vs.append(anel)
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((vs[i][j], vs[(i + 1) % nu][j], vs[(i + 1) % nu][(j + 1) % nv], vs[i][(j + 1) % nv]))
    return vs


# ------------------------------------------------------------------ montagem
def run(exportar=True):
    objs = C['importar'](SRC, Matrix.Scale(ESCALA, 4) @ Matrix.Translation((1.093, 0.1155, 1.567)))
    mat = lambda o: o.data.materials[0].name
    # caixa preta que fazia as vezes de interior
    for o in list(objs):
        p = C['coords'](o.data)
        if mat(o) == 'Material.009' and len(o.data.polygons) < 400 and p[:, 2].min() > 0.6 and p[:, 0].max() > 0.6:
            objs.remove(o); bpy.data.objects.remove(o)
    cantos = {}
    for o in objs:
        if mat(o) != 'Material.008': continue
        p = C['coords'](o.data)
        c = (p.min(0) + p.max(0)) / 2
        cantos[(int(np.sign(c[0])), int(np.sign(c[1])))] = (p.min(0), p.max(0))
    rodas = {}
    for (sx, sy), (mn, mx) in cantos.items():
        nome = 'Roda_%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
        rodas[nome] = dict(c=(mn + mx) / 2, r=(mx[2] - mn[2]) / 2)

    def roda_de(mn, mx):
        c = (mn + mx) / 2
        for nome, w in rodas.items():
            W = w['c']
            if abs(c[0]) > 0.45 and abs(c[0] - W[0]) < 0.16 and mn[1] > W[1] - w['r'] - 0.02 and mx[1] < W[1] + w['r'] + 0.02 \
                    and mn[2] > -0.02 and mx[2] < 2 * w['r'] + 0.02:
                return nome
        return ''

    def regra(m, nf, mn, mx):
        c = (mn + mx) / 2; sz = mx - mn; s = 1 if c[0] > 0 else -1
        porta = abs(c[0]) > 0.6 and mn[1] > -0.76 and mx[1] < 0.47
        if m in ('Material.008', 'Material.005', 'Material.002'):
            w = roda_de(mn, mx)
            if w: return w
        if m == 'Material.001':
            if porta and mn[2] > 0.3 and mx[2] < 0.86: return 'Porta_' + LADO[s]
            if abs(c[0]) > 0.69 and mn[1] > -0.56 and mx[1] < -0.38 and mn[2] > 0.78: return 'Retrovisor_%s_Carcaca' % LADO_M[s]
            if mn[1] < -1.95 and mx[1] < -0.7 and mn[2] > 0.5 and sz[1] > 1.0: return 'Capo'
            if mn[2] > 0.84 and sz[1] > 2.0: return 'Teto'
            if mx[1] < -1.6 and mx[2] < 0.53: return 'Para_Choque_Dianteiro'
            if mn[1] > 1.3 and mx[2] < 0.51: return 'Para_Choque_Traseiro'
            return 'Carroceria'
        if m == 'Material.009' and porta:
            if mn[2] > 0.3 and mx[2] < 0.86 and sz[2] > 0.3: return 'Forro_Porta_' + LADO[s]
            if mx[2] < 0.33: return 'Porta_%s_Borracha' % LADO[s]
        if m == 'Material.002' and abs(c[0]) > 0.74 and 0.2 < c[1] < 0.4 and 0.7 < c[2] < 0.76: return 'Porta_%s_Macaneta' % LADO[s]
        if m == 'Material.014' and abs(c[0]) > 0.48 and mn[1] > -0.45 and mx[1] < 0.52: return 'Vidro_Porta_' + LADO[s]
        if m == 'Material.007' and abs(c[0]) > 0.7 and -0.5 < c[1] < -0.35 and c[2] > 0.8: return 'Retrovisor_%s_Espelho' % LADO_M[s]
        if m == 'Material.013' and mn[2] > 0.38: return 'Seta_Dianteira'
        return ''

    pecas = {}
    for o in list(objs):
        m = mat(o)
        rot = np.full(len(o.data.polygons), '', dtype=object)
        for fidx, mn, mx in C['ilhas'](o.data):
            rot[fidx] = regra(m, len(fidx), mn, mx)
        if m == 'Material.002':      # moldura do vidro: a parte da porta vai junto com ela
            cen = C['centros'](o.data)
            sel = (rot == '') & (np.abs(cen[:, 0]) > 0.48) & (cen[:, 1] > -0.46) & (cen[:, 1] < 0.45) & (cen[:, 2] > 0.85) & (cen[:, 2] < 1.2)
            rot[sel] = np.where(cen[sel, 0] > 0, 'Porta_Esquerda_Borracha', 'Porta_Direita_Borracha')
        for nome, me in C['separar'](o, rot).items():
            pecas.setdefault(nome, []).append(me)
        if not len(o.data.polygons):
            bpy.data.objects.remove(o)

    mats = materiais()
    for me in pecas.get('Seta_Dianteira', []):
        me.materials[0] = mats['ambar']
    novos = {nome: C['montar'](nome, lista) for nome, lista in pecas.items()}
    sobras = {}
    for o in sorted([o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos], key=lambda o: o.name):
        m = o.data.materials[0].name
        sobras[m] = sobras.get(m, 0) + 1
        C['renomear'](o, 'Fixo_%s_%d' % (m, sobras[m]))
    for o in interior(mats) + forrar(novos, mats['forro']):
        novos[o.name] = o
    for nome, w in rodas.items():
        C['origem'](novos[nome], Vector((w['c'][0], w['c'][1], w['r'])))
    print('triangulos', C['triangulos']())
    info = relatorio(novos, rodas)
    if exportar:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        print('glb', C['exportar'](OUT))
        bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    return info


def relatorio(novos, rodas):
    g = C['gltf']
    porta = C['coords'](novos['Porta_Esquerda'].data)
    faixa = porta[(porta[:, 2] > 0.45) & (porta[:, 2] < 0.8)]
    i = np.argmin(faixa[:, 1])
    dobradica = Vector((faixa[i, 0] - 0.03, faixa[i, 1] + 0.03, 0))
    fl = rodas['Roda_Dianteira_Esquerda']; rl = rodas['Roda_Traseira_Esquerda']
    farol = C['coords'](bpy.data.objects['Fixo_Lente_Farol_1'].data)
    farol = farol[farol[:, 0] > 0]
    tudo = np.vstack([C['coords'](o.data) @ np.array(o.matrix_world.to_3x3()).T + np.array(o.matrix_world.translation)
                      for o in bpy.data.objects if o.type == 'MESH'])
    info = dict(
        dobradica=g(dobradica), porta_y=[round(float(-porta[:, 1].max()), 3), round(float(-porta[:, 1].min()), 3)],
        roda_dianteira=g(fl['c']), roda_traseira=g(rl['c']), raio=round(float(fl['r']), 3),
        entre_eixos=round(float(rl['c'][1] - fl['c'][1]), 3), bitola_d=round(float(2 * fl['c'][0]), 3),
        bitola_t=round(float(2 * rl['c'][0]), 3), farol=g((farol.min(0) + farol.max(0)) / 2),
        volante=g(VOLANTE_C), quadril=g(QUADRIL), caixa=[g(tudo.min(0)), g(tudo.max(0))],
    )
    for k, val in info.items():
        print(k, val)
    return info
