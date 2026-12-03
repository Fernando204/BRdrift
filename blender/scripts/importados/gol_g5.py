# Volkswagen Gol G5 (2008-2012, 5 portas) — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "VW+GOL+G5", de vinishows-1753d1 (CC-BY-4.0)
#        https://sketchfab.com/3d-models/vwgolg5-aeb6f3a944184ec78cc0dc1e1bb69107
#
# O original vem fora da origem, com a frente em +Y, numa escala ~21% maior que a real e em "sopa de
# triângulos" (nenhum vértice compartilhado, peças fundidas por material). Aqui ele é girado (frente em
# -Y, motorista em +X), posto no tamanho do Gol G5 real (entre-eixos de 2,465 m), os vértices são soldados
# (as peças voltam a ser partes ligadas e a malha pode ser simplificada) e as partes de cada material são
# distribuídas nas peças que o jogo usa. O vidro da porta da frente direita não existe no original
# (a janela está aberta).
#
# Uso (Blender): ns = {'__file__': r'<repo>/blender/scripts/importados/gol_g5.py'}
#                exec(open(ns['__file__'], encoding='utf-8').read(), ns); ns['run']()
#   ou, sem abrir o Blender:  blender -b --factory-startup --python blender/scripts/importados/gol_g5.py
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

C = {}
exec(open(os.path.join(os.path.dirname(__file__), 'comum.py'), encoding='utf-8').read(), C)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', 'vwgolg5.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'gol_g5.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'gol_g5.blend')
LADO = {1: 'Esquerda', -1: 'Direita'}          # +X = esquerda do carro (motorista)
LADO_M = {1: 'Esquerdo', -1: 'Direito'}
CANTO = lambda sx, sy: '%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
# centro do carro na origem, meia-volta (frente para -Y) e escala: entre-eixos 2,98 -> 2,465 m
TRANSFORMACAO = Matrix.Scale(0.8272, 4) @ Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Translation((1.155, 2.37, 0))
VOLANTE = Vector((0.341, -0.42, 0.884))        # centro aproximado do volante (para achar as peças dele)


def soldar(o, dist=0.0002):
    """Junta os vértices repetidos (o original não compartilha nenhum) e refaz a suavização por ângulo
    (sem as normais por canto do original, que impediriam o GLB de compartilhar os vértices)."""
    for nome in [a.name for a in o.data.attributes if a.name in ('custom_normal', 'sharp_face', 'sharp_edge')]:
        o.data.attributes.remove(o.data.attributes[nome])
    if o.data.has_custom_normals:
        with bpy.context.temp_override(object=o, active_object=o):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    while o.data.uv_layers:                       # sem texturas: os UVs soltos de cada triângulo só duplicariam vértices
        o.data.uv_layers.remove(o.data.uv_layers[0])
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    bm.to_mesh(o.data)
    bm.free()
    o.data.shade_smooth()
    o.data.set_sharp_from_angle(angle=math.radians(35))
    o.data.update()


def materiais():
    M = C['material']
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    def r(antigo, novo, **kw):
        m = bpy.data.materials.get(antigo)
        if m is not None:
            m.name = novo
        return M(novo, **kw)
    return dict(
        pintura=r('auto_22', 'Pintura_Gol', cor=srgb('#a5161d'), metal=0.1, rugosidade=0.3, clearcoat=1.0),
        vidro=r('Translucent_Glass_Dark_Green', 'Vidro', cor=(0.05, 0.07, 0.07), rugosidade=0.03, alfa=0.3),
        painel=r('Translucent_Glass_Blue_1', 'Vidro_Painel', cor=(0.05, 0.06, 0.08), rugosidade=0.03, alfa=0.3),
        farol=r('Translucent_Glass_Tinted', 'Lente_Farol', cor=(0.9, 0.9, 0.9), rugosidade=0.05, alfa=0.3),
        vermelha=r('Translucent_Glass_Blue', 'Lente_Vermelha', cor=(0.55, 0.02, 0.02), rugosidade=0.1, alfa=0.8),
        clara=r('Translucent_Glass_Gray', 'Lente_Clara', cor=(0.85, 0.85, 0.85), rugosidade=0.05, alfa=0.35),
        cromo=r('Color_M00', 'Refletor_Cromado', metal=1.0, rugosidade=0.15),
        lanterna=r('Color_B08', 'Lanterna_Interna'),
        re=r('Color_M01', 'Lente_Re_Branca', cor=(0.85, 0.85, 0.85), rugosidade=0.2),
        calota=r('secondary_003', 'Calota', metal=0.6, rugosidade=0.3),
        preto=r('bancos_4', 'Plastico_Preto', cor=(0.02, 0.02, 0.021), rugosidade=0.6),
        cinza=r('auto_3', 'Interior_Cinza'),
        ambar=M('Lente_Ambar', cor=(0.95, 0.42, 0.02), rugosidade=0.2),
    )


def run(exportar=True):
    objs = C['importar'](SRC, TRANSFORMACAO)
    for o in objs:
        soldar(o)
    mat = lambda o: o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''

    # ---- rodas: pneus (o material preto genérico) em cada canto
    rodas = {}
    for o in objs:
        if mat(o) != 'bancos_4': continue
        for fidx, mn, mx in C['ilhas'](o.data):
            c = (mn + mx) / 2
            if len(fidx) > 3000 and abs(c[0]) > 0.6 and mn[2] < 0.01 and 0.55 < mx[2] < 0.7:
                rodas['Roda_' + CANTO(1 if c[0] > 0 else -1, 1 if c[1] > 0 else -1)] = dict(c=c, r=(mx[2] - mn[2]) / 2, larg=mx[0] - mn[0])
    assert len(rodas) == 4, rodas

    def roda_de(mn, mx):
        c = (mn + mx) / 2
        for nome, w in rodas.items():
            W = w['c']
            if abs(c[0]) > 0.55 and abs(c[0] - W[0]) < 0.15 and abs(c[1] - W[1]) < w['r'] + 0.01 and mx[2] < 2 * w['r'] + 0.02 \
                    and mx[1] - mn[1] < 2 * w['r'] + 0.03:
                return nome
        return ''

    def regra(m, nf, mn, mx):
        c = (mn + mx) / 2; sz = mx - mn; s = 1 if c[0] > 0 else -1; ax = abs(c[0])
        dentro = min(abs(mn[0]), abs(mx[0])) if mn[0] * mx[0] > 0 else 0     # face de dentro (lado do carro)
        if m in ('bancos_4', 'secondary_003', 'auto_31'):
            w = roda_de(mn, mx)
            if w: return w
        # volante: aro, raios, centro e logotipo (a coluna e o painel ficam)
        if m in ('auto_3', 'bancos_2', 'bancos_4') and mn[1] > -0.53 and mx[1] < -0.32 \
                and abs(c[0] - VOLANTE.x) < 0.18 and abs(c[2] - VOLANTE.z) < 0.18 and sz[0] < 0.4:
            return 'Volante'
        if m == 'auto_22':
            if dentro > 0.5 and mn[1] > -0.74 and mx[1] < 0.4: return 'Porta_' + LADO[s]
            if dentro > 0.5 and mn[1] > 0.28 and mx[1] < 1.33: return 'Porta_Traseira_' + LADO[s]
            if mn[1] > -1.9 and mx[1] < -0.85 and mn[2] > 0.7: return 'Capo'
            if c[1] < -1.3 and mx[2] < 0.8: return 'Para_Choque_Dianteiro'
            if mn[1] > 1.45 and mx[2] < 0.8 and sz[0] > 1.0: return 'Para_Choque_Traseiro'
            if ax < 0.1 and sz[0] < 1.3 and mx[2] > 1.4 and mx[1] > 1.8: return 'Teto'                 # teto + tampa (separados abaixo)
            return 'Carroceria'
        if m == 'Translucent_Glass_Dark_Green' and dentro > 0.55 and mn[1] > -0.6 and mx[1] < 0.35: return 'Vidro_Porta_' + LADO[s]
        if m == 'Color_M00' and ax > 0.69 and c[1] < -1.4: return 'Seta_Dianteira'
        # porta da frente: forro, maçanetas, manivela, alto-falante, borrachas e o retrovisor
        if m in ('bancos_4', 'auto_3') and dentro > 0.53 and mn[1] > -0.735 and mx[1] < 0.395 \
                and not (mx[1] < -0.49 and c[2] > 0.85 and dentro < 0.67):                   # saídas de ar do painel
            if ax > 0.75 and c[1] < -0.45 and c[2] > 0.94: return 'Retrovisor_%s_Carcaca' % LADO_M[s]
            if m == 'auto_3' or dentro < 0.7: return 'Forro_Porta_' + LADO[s]
            return 'Porta_%s_Borracha' % LADO[s]
        return ''

    aro = None
    pecas = {}
    for o in list(objs):
        m = mat(o)
        rot = np.full(len(o.data.polygons), '', dtype=object)
        for fidx, mn, mx in C['ilhas'](o.data):
            rot[fidx] = regra(m, len(fidx), mn, mx)
            if m == 'auto_3' and rot[fidx[0]] == 'Volante' and len(fidx) > 2500:
                aro = C['coords'](o.data)[np.unique(np.concatenate([list(o.data.polygons[i].vertices) for i in fidx]))]
        if m == 'auto_22':           # teto e tampa traseira são uma peça só no original
            cen = C['centros'](o.data)
            rot[(rot == 'Teto') & (cen[:, 1] > 1.42)] = 'Tampa_Porta_Malas'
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
        m = mat(o)
        sobras[m] = sobras.get(m, 0) + 1
        C['renomear'](o, 'Fixo_%s_%d' % (m, sobras[m]))
    fixos = C['juntar_fixos']()
    C['sem_transmissao']()

    # ---- menos triângulos: pneus e grades muito densos
    for nome, o in novos.items():
        if nome.startswith('Roda_'): C['dizimar'](o, 0.35)
        elif nome.startswith('Forro_Porta'): C['dizimar'](o, 0.4)
    for o in fixos:
        if len(o.data.polygons) > 20000: C['dizimar'](o, 0.35)

    for nome, w in rodas.items():
        C['origem'](novos[nome], Vector(w['c'].tolist()))
    base, centro_v = C['base_volante'](aro)
    C['origem'](novos['Volante'], centro_v, base)
    print('triangulos', C['triangulos']())
    for o in sorted(bpy.data.objects, key=lambda o: -len(o.data.polygons) if o.type == 'MESH' else 0)[:10]:
        print('  ', o.name, len(o.data.polygons))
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
    corpo = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith('Roda_')]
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
