# Ford Mustang RTR 2015 — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "2015 Ford Mustang RTR", de Ddiaz Design (CC-BY-NC-SA-4.0)
#        https://sketchfab.com/3d-models/2015-ford-mustang-rtr-6ceaeec6654848a48fdabc44de53fddc
#
# O original vem em escala de 1:100 e já separado em peças com nome (porta, capô, para-lamas, volante,
# rodas...). Aqui ele vai para metros, com o chão em z = 0, e as peças ganham os nomes que o jogo usa.
# As pinças de freio ficam em objetos próprios: esterçam com a roda, mas não giram com ela.
#
# Uso (Blender): ns = {'__file__': r'<repo>/blender/scripts/importados/mustang_rtr.py'}
#                exec(open(ns['__file__'], encoding='utf-8').read(), ns); ns['run']()
#   ou, sem abrir o Blender:  blender -b --factory-startup --python blender/scripts/importados/mustang_rtr.py
import bpy, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

C = {}
exec(open(os.path.join(os.path.dirname(__file__), 'comum.py'), encoding='utf-8').read(), C)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', '2015_ford_mustang_rtr.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'mustang_rtr.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'mustang_rtr.blend')
LADO = {1: 'Esquerda', -1: 'Direita'}          # +X = esquerda do carro (motorista)
LADO_M = {1: 'Esquerdo', -1: 'Direito'}
CANTO = lambda sx, sy: '%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
# 1:100 -> metros; centraliza no comprimento e apoia os pneus no chão
TRANSFORMACAO = Matrix.Translation((0, -0.023, 0.005)) @ Matrix.Scale(100, 4)
RODA = ('TireBlur', 'rim_1', 'rim_2', 'Rim_B', 'BrakeDisc')


def materiais():
    M = C['material']
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    def r(antigo, novo, **kw):
        m = bpy.data.materials.get(antigo)
        if m is not None:
            m.name = novo
        return M(novo, **kw)
    return dict(
        pintura=r('FordM_CarPaint_Max_016', 'Pintura_Mustang_RTR', cor=srgb('#141517'), metal=0.2, rugosidade=0.28, clearcoat=1.0),
        vidro=r('FordM_Glass_WindowFront_Low1', 'Vidro', cor=(0.05, 0.07, 0.07), rugosidade=0.03, alfa=0.3),
        serigrafia=r('FordM_Glass_WindowSurroundFront_Low1', 'Serigrafia_Preta', cor=(0.01, 0.01, 0.01), rugosidade=0.3),
        vermelha=r('FordM_LightGlass_Red_Low_006', 'Lente_Vermelha', cor=(0.5, 0.01, 0.01), rugosidade=0.1, alfa=0.85),
        carcaca=r('FordM_Light_Max1', 'Luzes_Carcaca'),
        espelho=r('FordM_GlassOpaque_Mirror_Max_002', 'Espelho', cor=(0.9, 0.9, 0.9), metal=1.0, rugosidade=0.04),
        farol=M('Lente_Farol', cor=(0.9, 0.9, 0.9), rugosidade=0.05, alfa=0.3),
        re=M('Lente_Re_Branca', cor=(0.85, 0.85, 0.85), rugosidade=0.2, alfa=0.8),
        ambar=M('Lente_Ambar', cor=(0.95, 0.42, 0.02), rugosidade=0.2, alfa=0.85),
        refletor=M('Refletor_Vermelho', cor=(0.35, 0.01, 0.01), rugosidade=0.2),
        lente=M('Lente_Clara', cor=(0.85, 0.85, 0.85), rugosidade=0.05, alfa=0.4),
    )


def run(exportar=True):
    objs = C['importar'](SRC, TRANSFORMACAO)
    mat = lambda o: o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''
    caixa = {}
    for o in objs:
        p = C['coords'](o.data)
        caixa[o.name] = (p.min(0), p.max(0))
    centro = lambda o: (caixa[o.name][0] + caixa[o.name][1]) / 2

    # ---- centro das rodas: os pneus de cada canto
    cantos = {}
    for o in objs:
        if 'TireBlur' not in mat(o): continue
        c = centro(o)
        cantos.setdefault((int(np.sign(c[0])), int(np.sign(c[1]))), []).append(caixa[o.name])
    rodas = {}
    for (sx, sy), boxes in cantos.items():
        mn = np.min([b[0] for b in boxes], 0); mx = np.max([b[1] for b in boxes], 0)
        rodas['Roda_' + CANTO(sx, sy)] = dict(c=(mn + mx) / 2, r=(mx[2] - mn[2]) / 2, larg=mx[0] - mn[0])

    def regra(o):
        n, m, c = o.name, mat(o), centro(o)
        sx, sy = (1 if c[0] > 0 else -1), (1 if c[1] > 0 else -1)
        if any(k in m for k in RODA): return 'Roda_' + CANTO(sx, sy)
        if 'Calliper' in m: return 'Pinca_' + CANTO(sx, sy)
        if n.startswith('Ford:SteeringWheel'): return 'Volante'
        if n.startswith(('Ford:DoorL', 'Ford:DoorR')):
            s = 1 if n.startswith('Ford:DoorL') else -1
            if m == 'FordM_CarPaint_Max_016': return 'Porta_' + LADO[s]
            if m == 'FordM_Glass_WindowFront_Low1': return 'Vidro_Porta_' + LADO[s]
            if m == 'FordM_Interior_Max1': return 'Forro_Porta_' + LADO[s]
            return 'Porta_%s_Borracha' % LADO[s]
        if n.startswith(('Ford:MirrorL', 'Ford:MirrorBaseL', 'Ford:MirrorR', 'Ford:MirrorBaseR')):
            s = 1 if n.startswith(('Ford:MirrorL', 'Ford:MirrorBaseL')) else -1
            if m == 'FordM_CarPaint_Max_016': return 'Retrovisor_%s_Carcaca' % LADO_M[s]
            if m == 'FordM_GlassOpaque_Mirror_Max_002': return 'Retrovisor_%s_Espelho' % LADO_M[s]
            return 'Retrovisor_%s_Base' % LADO_M[s]
        if m == 'FordM_CarPaint_Max_016':
            if n.startswith('Ford:Hood'): return 'Capo'
            if n.startswith('Ford:FenderFL'): return 'Paralama_Esquerdo'
            if n.startswith('Ford:FenderFR'): return 'Paralama_Direito'
            if n.startswith('Ford:Chassis7'): return 'Teto'
            if n.startswith('Ford:Boot'): return 'Tampa_Porta_Malas'
            if n.startswith('Ford:BumperR'): return 'Para_Choque_Traseiro'
            if n.startswith('RTR_B:BumperF'): return 'Para_Choque_Dianteiro'
            if n.startswith('RTR_B:Skirts'): return 'Saias_Laterais'
            return 'Carroceria'
        # lentes: o mesmo vidro serve de janela, farol, barra de LED do para-choque e luz de ré
        if m == 'FordM_Glass_WindowFront_Low1':
            if n.startswith('Ford:HeadLight'): return 'Farol'
            if n.startswith('RTR_B:BumperF'): return 'Seta_Dianteira'
            if n.startswith('RTR_B:Diffuser'): return 'Luz_Re'
            if n.startswith('Ford:BumperR'): return 'Luz_Placa'
        if m == 'FordM_LightGlass_Red_Low_006' and n.startswith('Ford:BumperR'): return 'Refletor_Traseiro'
        return ''

    pecas = {}
    for o in objs:
        nome = regra(o)
        if nome:
            pecas.setdefault(nome, []).append(o.data)
    mats = materiais()
    for nome, chave in (('Farol', 'farol'), ('Seta_Dianteira', 'ambar'), ('Luz_Re', 're'), ('Luz_Placa', 'lente'),
                        ('Refletor_Traseiro', 'refletor')):
        for me in pecas.get(nome, []):
            me.materials[0] = mats[chave]
    usados = {me.name for lista in pecas.values() for me in lista}
    for o in [o for o in objs if o.data.name in usados]:      # as malhas vão para os objetos novos
        bpy.data.objects.remove(o)
    novos = {nome: C['montar'](nome, lista) for nome, lista in pecas.items()}
    sobras = {}
    for o in sorted([o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos], key=lambda o: o.name):
        m = mat(o)
        sobras[m] = sobras.get(m, 0) + 1
        C['renomear'](o, 'Fixo_%s_%d' % (m, sobras[m]))
    C['sem_transmissao']()
    C['alfa_recortado']()

    for nome, w in rodas.items():
        C['origem'](novos[nome], Vector(w['c'].tolist()))
        pinca = novos.get(nome.replace('Roda_', 'Pinca_'))
        if pinca is not None:
            C['origem'](pinca, Vector(w['c'].tolist()))
    v = novos['Volante']
    base, centro_v = C['base_volante'](C['coords'](v.data))
    C['origem'](v, centro_v, base)
    print('triangulos', C['triangulos']())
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
    farol = C['coords'](novos['Farol'].data); farol = farol[farol[:, 0] > 0]
    mn, mx = C['caixa_de'](bpy.data.objects)
    corpo = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('Roda_', 'Pinca_'))]
    pintura = [novos[n] for n in ('Carroceria', 'Porta_Esquerda', 'Paralama_Esquerdo')]
    lmn, lmx = C['caixa_de'](pintura)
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
