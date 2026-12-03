# Chevrolet Astra sedã (2003-2011, versão SS) — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "02 Chevrolet Astra", de foxcgi (CC-BY-4.0)
#        https://sketchfab.com/3d-models/02-chevrolet-astra-4dbf081570584f6d911fa6e009d35234
#
# O original vem em centímetros, fora da origem, de lado (frente em -X) e ~7% maior que o carro real; as
# peças vêm fundidas por material. Aqui ele é girado (frente em -Y, motorista em +X), centrado, posto no
# tamanho do Astra real (entre-eixos de 2,606 m) e as partes de cada material são distribuídas nas peças
# que o jogo usa. As rodas do original vêm um pouco esterçadas (até 3°): são endireitadas. As faixas
# brancas da lanterna traseira só existem na textura: a malha é cortada nas bordas delas, que viram a luz
# de ré (sem textura nenhuma no GLB final).
#
# Uso (Blender): ns = {'__file__': r'<repo>/blender/scripts/importados/astra.py'}
#                exec(open(ns['__file__'], encoding='utf-8').read(), ns); ns['run']()
#   ou, sem abrir o Blender:  blender -b --factory-startup --python blender/scripts/importados/astra.py
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

C = {}
exec(open(os.path.join(os.path.dirname(__file__), 'comum.py'), encoding='utf-8').read(), C)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', '02_chevrolet_astra.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'astra.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'astra.blend')
LADO = {1: 'Esquerda', -1: 'Direita'}          # +X = esquerda do carro (motorista)
LADO_M = {1: 'Esquerdo', -1: 'Direito'}
CANTO = lambda sx, sy: '%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
# cm -> m, frente para -Y e centro da caixa na origem (as regras abaixo usam este tamanho, ~7% maior)
TRANSFORMACAO = Matrix.Scale(0.01, 4) @ Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Translation((-20.1, -30.0, 1.121))
ESCALA = 0.937                                  # depois: entre-eixos 2,781 -> 2,606 m (Astra G real)
PINTURA = 'wire_034109046'


def soldar(o, dist=0.0001):
    """Junta os vértices repetidos (o GLB os separa em toda quina) e troca as normais por canto do original
    por suavização por ângulo: a redução de triângulos mancharia a pintura com as normais antigas."""
    for nome in [a.name for a in o.data.attributes if a.name in ('custom_normal', 'sharp_face', 'sharp_edge')]:
        o.data.attributes.remove(o.data.attributes[nome])
    if o.data.has_custom_normals:
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(o.data)
    bm.free()
    o.data.shade_smooth()
    o.data.set_sharp_from_angle(angle=math.radians(35))
    o.data.update()


def faixas_lanterna(o):
    """A lente das lanternas traseiras tem duas faixas brancas (cristal) só na textura. O UV dela é uma
    projeção plana, então cada borda de faixa (uma reta no UV) é um plano no espaço: corta a malha nesses
    planos e devolve, por face, se ela cai numa faixa."""
    me = o.data
    im = next(n.image for n in me.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE')
    W, H = im.size
    branco = np.array(im.pixels[:]).reshape(H, W, 4)[:, :, 0] > 0.5      # linha 0 = v 0
    col = branco[:, int(W * 0.68)]
    trocas = np.nonzero(np.diff(col.astype(int)))[0] + 1
    linhas = []                                                          # retas a*u + b*v = c
    for r0, r1 in zip(trocas[0::2], trocas[1::2]):                       # faixa: linhas r0..r1-1
        linhas += [(0.0, 1.0, r0 / H), (0.0, 1.0, r1 / H)]
        for lado in (0, -1):                                             # laterais inclinadas
            pts = []
            for r in (r0 + 3, r1 - 4):
                cs = np.nonzero(branco[r])[0]
                pts.append(((cs[lado] + (lado == -1)) / W, (r + 0.5) / H))
            (u1, v1), (u2, v2) = pts
            a, b = v2 - v1, u1 - u2
            linhas.append((a, b, a * u1 + b * v1))
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    uvl = bm.loops.layers.uv.active
    lay = bm.faces.layers.int.new('ilha')
    for k, (fidx, mn, mx) in enumerate(C['ilhas'](me)):
        for i in fidx:
            bm.faces[i][lay] = k
    ajustes = {}
    for k in sorted({f[lay] for f in bm.faces}):
        laços = [l for f in bm.faces if f[lay] == k for l in f.loops]
        X = np.array([[*l.vert.co, 1.0] for l in laços])
        U = np.array([l[uvl].uv[:] for l in laços])
        A = np.linalg.lstsq(X, U, rcond=None)[0]                         # uv = [p, 1] @ A
        if np.abs(X @ A - U).max() > 1e-3:
            continue
        uv = U
        amostra = branco[np.clip((uv[:, 1] * H).astype(int), 0, H - 1), np.clip((uv[:, 0] * W).astype(int), 0, W - 1)]
        if not amostra.any():
            continue
        ajustes[k] = A
        for a, b, c in linhas:
            n = a * A[:3, 0] + b * A[:3, 1]
            d = c - a * A[3, 0] - b * A[3, 1]
            faces = [f for f in bm.faces if f[lay] == k]
            geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
            bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-6, plane_co=Vector(n * d / n.dot(n)), plane_no=Vector(n))
    bm.faces.ensure_lookup_table()
    faixa = np.zeros(len(bm.faces), bool)
    for f in bm.faces:
        A = ajustes.get(f[lay])
        if A is not None:
            u, v = np.r_[f.calc_center_median(), 1.0] @ A
            faixa[f.index] = branco[min(int(v * H), H - 1), min(int(u * W), W - 1)]
    bm.to_mesh(me)
    bm.free()
    me.update()
    return faixa


def materiais():
    M = C['material']
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    def r(antigo, novo, **kw):
        m = bpy.data.materials.get(antigo)
        if m is not None:
            m.name = novo
        return M(novo, **kw)
    lanterna = r('wire_245255232', 'Vidro_Lanterna', cor=(0.08, 0.01, 0.01), rugosidade=0.05, alfa=0.3)
    C['limpar_cor'](lanterna)
    for n in [n for n in lanterna.node_tree.nodes if n.type in ('TEX_IMAGE', 'MATH')]:
        lanterna.node_tree.nodes.remove(n)
    return dict(
        pintura=r(PINTURA, 'Pintura_Astra', cor=srgb('#5c5f63'), metal=0.4, rugosidade=0.3, clearcoat=1.0),
        vidro=r('wire_004026059', 'Vidro', cor=(0.02, 0.025, 0.03), rugosidade=0.02, alfa=0.3),
        farol=r('wire_042230121', 'Lente_Farol', cor=(0.03, 0.03, 0.035), rugosidade=0.02, alfa=0.5),
        vermelha=r('wire_239153152', 'Lente_Vermelha', cor=(0.6, 0.02, 0.02), rugosidade=0.2),
        ambar=r('wire_117141254', 'Lente_Ambar', cor=(0.95, 0.42, 0.02), rugosidade=0.15),
        repetidor=bpy.data.materials.get('wire_176122068'),
        re=M('Lente_Re_Branca', cor=(0.85, 0.85, 0.85), rugosidade=0.1),
        lanterna=lanterna,
        espelho=r('wire_231151164', 'Espelho', cor=(0.9, 0.9, 0.9), metal=1.0, rugosidade=0.03),
        pneu=r('wire_036147049', 'Pneu', cor=(0.02, 0.02, 0.02), rugosidade=0.9),
        aro=r('wire_225138077', 'Aro', cor=(0.55, 0.56, 0.57), metal=0.8, rugosidade=0.25),
        freio=r('wire_072243033', 'Freio', cor=(0.12, 0.12, 0.12), metal=0.6, rugosidade=0.5),
        preto=r('wire_007071002', 'Plastico_Preto', cor=(0.015, 0.015, 0.016), rugosidade=0.6),
        interior=r('wire_020156110', 'Interior_Preto', cor=(0.03, 0.03, 0.032), rugosidade=0.8),
        brilho=r('wire_132184104', 'Preto_Brilhante', rugosidade=0.15),
        cromo=r('wire_238016035', 'Cromado', cor=(0.8, 0.8, 0.8), metal=1.0, rugosidade=0.1),
    )


def run(exportar=True):
    objs = C['importar'](SRC, TRANSFORMACAO)
    mat = lambda o: o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''

    # ---- rodas: um objeto de pneu por canto; eixo pelo PCA da banda de rodagem (vem esterçado)
    rodas = {}
    for o in objs:
        if mat(o) != 'wire_036147049': continue
        P = C['coords'](o.data)
        fidx = max(C['ilhas'](o.data), key=lambda t: len(t[0]))[0]
        Q = P[np.unique(np.concatenate([list(o.data.polygons[i].vertices) for i in fidx]))]
        m = Q.mean(0)
        ax = np.linalg.eigh(np.cov((Q - m).T))[1][:, 0]
        ax *= np.sign(ax[0])
        guinada = math.atan2(ax[1], ax[0])
        R = np.array(Matrix.Rotation(-guinada, 3, 'Z'))
        q = (P - m) @ R.T
        c = m + R.T @ ((q.min(0) + q.max(0)) / 2)                       # centro real (caixa sem a guinada)
        r = (q.max(0)[2] - q.min(0)[2]) / 2
        rodas['Roda_' + CANTO(1 if c[0] > 0 else -1, 1 if c[1] > 0 else -1)] = dict(c=c, r=r, guinada=guinada,
                                                                                       larg=q.max(0)[0] - q.min(0)[0])
    assert len(rodas) == 4, rodas

    def roda_de(mn, mx):
        c = (mn + mx) / 2
        for nome, w in rodas.items():
            W = w['c']
            if abs(c[0] - W[0]) < 0.15 and abs(c[1] - W[1]) < w['r'] and abs(c[2] - W[2]) < w['r'] \
                    and mx[1] - mn[1] < 2 * w['r'] + 0.05:
                return nome
        return ''

    def regra(m, nf, mn, mx):
        c = (mn + mx) / 2; sz = mx - mn; s = 1 if c[0] > 0 else -1; ax = abs(c[0])
        dentro = min(abs(mn[0]), abs(mx[0])) if mn[0] * mx[0] > 0 else 0     # face de dentro (lado do carro)
        if m in ('wire_036147049', 'wire_225138077'):
            return roda_de(mn, mx)
        if m == 'wire_072243033':                       # disco e pinça ficam parados; as porcas giram com a roda
            w = roda_de(mn, mx)
            if not w: return ''
            W = rodas[w]['c']
            porca = sz.max() < 0.04 and math.hypot(c[1] - W[1], c[2] - W[2]) < 0.09
            return w if porca else w.replace('Roda_', 'Pinca_')
        if m == PINTURA:
            if dentro > 0.58 and mn[1] > -0.9 and mx[1] < 0.41: return 'Porta_' + LADO[s]
            if dentro > 0.58 and mn[1] > 0.28 and mx[1] < 1.36 and mn[2] > 0.27: return 'Porta_Traseira_' + LADO[s]
            if dentro > 0.69 and mn[1] > -1.9 and mx[1] < -0.75 and mn[2] > 0.25: return 'Paralama_' + LADO_M[s]
            if mn[1] > -1.9 and mx[1] < -0.95 and mn[2] > 0.78 and ax < 0.5: return 'Capo'
            if c[1] < -1.5 and mn[1] < -1.9 and mx[2] < 0.85: return 'Para_Choque_Dianteiro'
            if c[1] > 1.6 and mx[2] < 0.72 and sz[0] > 1.0: return 'Para_Choque_Traseiro'
            if mn[1] > 1.85 and mn[2] > 0.64 and mx[2] < 1.15 and ax < 0.7: return 'Tampa_Porta_Malas'
            if ax < 0.05 and mn[2] > 1.35: return 'Teto'
            return 'Carroceria'
        # volante: aro, raios e centro (a coluna e o painel ficam)
        if m == 'wire_020156110' and mn[0] > 0.2 and mx[0] < 0.6 and mn[1] > -0.67 and mx[1] < -0.5 \
                and mn[2] > 0.72 and mx[2] < 1.1:
            return 'Volante'
        # retrovisor (preso na porta): base, carcaça e espelho
        if ax > 0.72 and mn[1] > -0.8 and mx[1] < -0.52 and c[2] > 0.9 and m != 'wire_004026059':
            if m == 'wire_231151164': return 'Retrovisor_%s_Espelho' % LADO_M[s]
            return 'Retrovisor_%s_%s' % (LADO_M[s], 'Carcaca' if dentro > 0.8 else 'Base')
        if m == 'wire_004026059':
            return 'Vidro_Porta_' + LADO[s] if dentro > 0.6 and mn[1] > -0.8 and mx[1] < 0.35 else ''
        # porta da frente: forro (interior) e o resto (borrachas, maçaneta, fechadura, friso, emblema)
        if dentro > 0.5 and mn[1] > -0.9 and mx[1] < 0.41 and mn[2] > 0.25:
            if m == 'wire_020156110': return 'Forro_Porta_' + LADO[s]
            if dentro > 0.6: return 'Porta_%s_Borracha' % LADO[s]
        return ''

    aro = None
    pecas = {}
    for o in list(objs):
        m = mat(o)
        faixa = faixas_lanterna(o) if m == 'wire_245255232' else None
        rot = np.full(len(o.data.polygons), '', dtype=object)
        cen = C['centros'](o.data)
        for fidx, mn, mx in C['ilhas'](o.data):
            rot[fidx] = regra(m, len(fidx), mn, mx)
            if rot[fidx[0]] == 'Volante' and len(fidx) > 500:
                P = C['coords'](o.data)[np.unique(np.concatenate([list(o.data.polygons[i].vertices) for i in fidx]))]
                aro = P[np.linalg.norm(P - (P.min(0) + P.max(0)) / 2, axis=1) > 0.12]
            # friso preto das janelas (uma peça só do lado todo): a parte da porta da frente vai com ela
            if m == 'wire_132184104' and len(fidx) > 2000:
                s = 1 if (mn[0] + mx[0]) > 0 else -1
                f = fidx[(cen[fidx, 1] > -0.88) & (cen[fidx, 1] < 0.345)]
                rot[f] = 'Porta_%s_Borracha' % LADO[s]
        if faixa is not None:
            rot[faixa] = 'Luz_Re'
        for nome, me in C['separar'](o, rot).items():
            pecas.setdefault(nome, []).append(me)
        if not len(o.data.polygons):
            bpy.data.objects.remove(o)

    mats = materiais()
    for me in pecas.get('Luz_Re', []):
        me.materials[0] = mats['re']
    novos = {nome: C['montar'](nome, lista) for nome, lista in pecas.items()}
    for o in bpy.data.objects:                         # repetidores laterais também piscam
        if o.type == 'MESH':
            C['trocar_material'](o, mats['repetidor'].name, mats['ambar'])
    sobras = {}
    for o in sorted([o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos], key=lambda o: o.name):
        m = mat(o)
        sobras[m] = sobras.get(m, 0) + 1
        C['renomear'](o, 'Fixo_%s_%d' % (m, sobras[m]))
    fixos = C['juntar_fixos']()
    C['sem_transmissao']()
    for me in {o.data for o in bpy.data.objects if o.type == 'MESH'}:     # sem texturas: UV não serve
        while me.uv_layers:
            me.uv_layers.remove(me.uv_layers[0])
    for im in list(bpy.data.images):
        bpy.data.images.remove(im)
    for o in bpy.data.objects:                         # normais refeitas (as do original não sobrevivem à redução)
        if o.type == 'MESH':
            soldar(o)

    # ---- endireita as rodas (giram em X no jogo) e põe tudo no tamanho real
    for nome, w in rodas.items():
        c = Vector(w['c'].tolist())
        novos[nome].data.transform(Matrix.Translation(c) @ Matrix.Rotation(-w['guinada'], 4, 'Z') @ Matrix.Translation(-c))
    C['mover_tudo'](Matrix.Scale(ESCALA, 4))
    for w in rodas.values():
        w['c'] = w['c'] * ESCALA; w['r'] *= ESCALA; w['larg'] *= ESCALA
    aro = aro * ESCALA

    # ---- menos triângulos: pneus, rodas, freios e o interior muito densos
    for nome, o in novos.items():
        if nome.startswith('Roda_'): C['dizimar'](o, 0.35)
        elif nome.startswith('Pinca_'): C['dizimar'](o, 0.3)
        elif nome.startswith('Forro_Porta'): C['dizimar'](o, 0.5)
        elif nome == 'Volante': C['dizimar'](o, 0.4)
        # a lataria fica inteira: reduzida, ela mancha nas quinas das portas
    for o in fixos:
        n = len(o.data.polygons)
        if 'Lente' in o.name or 'Vidro' in o.name or n < 3000: continue
        C['dizimar'](o, 0.35 if n > 15000 else 0.5)

    for nome, w in rodas.items():
        C['origem'](novos[nome], Vector(w['c'].tolist()))
        p = novos.get(nome.replace('Roda_', 'Pinca_'))
        if p is not None:
            C['origem'](p, Vector(w['c'].tolist()))
    base, centro_v = C['base_volante'](aro)
    C['origem'](novos['Volante'], centro_v, base)
    print('triangulos', C['triangulos']())
    for o in sorted(bpy.data.objects, key=lambda o: -len(o.data.polygons) if o.type == 'MESH' else 0)[:12]:
        print('  ', o.name, len(o.data.polygons))
    print('pecas', sorted(novos))
    info = relatorio(novos, rodas)
    if exportar:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        print('glb', C['exportar'](OUT))
        bpy.ops.wm.save_as_mainfile(filepath=BLEND, compress=True)
    return info


def relatorio(novos, rodas):
    """Números para o vehicles.config.js, já no referencial do jogo."""
    g = C['gltf']
    porta = C['coords'](novos['Porta_Esquerda'].data)
    faixa = porta[(porta[:, 2] > 0.5) & (porta[:, 2] < 0.85)]
    i = np.argmin(faixa[:, 1])
    dobradica = Vector((faixa[i, 0] - 0.03, faixa[i, 1] + 0.03, 0))
    fl = rodas['Roda_Dianteira_Esquerda']; rl = rodas['Roda_Traseira_Esquerda']
    farol = C['coords'](bpy.data.objects['Fixo_Lente_Farol'].data); farol = farol[farol[:, 0] > 0]
    mn, mx = C['caixa_de'](bpy.data.objects)
    corpo = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('Roda_', 'Pinca_'))]
    lmn, lmx = C['caixa_de']([novos['Carroceria'], novos['Porta_Esquerda']])
    info = dict(
        dobradica=g(dobradica), porta_y=[round(float(-porta[:, 1].max()), 3), round(float(-porta[:, 1].min()), 3)],
        roda_dianteira=g(fl['c']), roda_traseira=g(rl['c']), raio=round(float(fl['r']), 3),
        raio_traseira=round(float(rl['r']), 3),
        entre_eixos=round(float(rl['c'][1] - fl['c'][1]), 3), bitola_d=round(float(2 * fl['c'][0]), 3),
        bitola_t=round(float(2 * rl['c'][0]), 3), farol=g((farol.min(0) + farol.max(0)) / 2),
        volante=g(novos['Volante'].matrix_world.translation), caixa=[g(mn), g(mx)],
        meia_largura_lataria=round(float(lmx[0]), 3),
        folga_dianteira=C['folga_paralama'](fl['c'], corpo, fl['r'], fl['larg'] / 2),
        folga_traseira=C['folga_paralama'](rl['c'], corpo, rl['r'], rl['larg'] / 2),
    )
    for k, val in info.items():
        print(k, val)
    return info


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    run(exportar='--sem-exportar' not in args)
    if '--secao' in args:
        x = float(args[args.index('--secao') + 1])
        print('secao', C['secao'](args[args.index('--secao') + 2], x))
