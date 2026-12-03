# Volkswagen Golf GTI (7ª geração, 5 portas) — prepara o modelo do Sketchfab para o jogo.
#
# Fonte: "VW Golf GTi MK7 | www.vecarz.com", de vecarz (CC-BY-NC-4.0)
#        https://sketchfab.com/3d-models/vw-golf-gti-mk7-wwwvecarzcom-60c87f48ba28491c9748a083371fd8ce
#
# O original já vem em metros e com a frente em -Y, mas tem 883 objetos e ~700 mil triângulos (motor
# completo sob o capô, pinças e calotas muito detalhadas). Aqui as peças ganham os nomes que o jogo usa
# (portas da frente com vidro, forro, alto-falante e retrovisor; portas de trás só para a pintura),
# o motor escondido sai, as peças pesadas são simplificadas e os fixos são juntados por material.
#
# Uso (Blender): ns = {'__file__': r'<repo>/blender/scripts/importados/golf_gti.py'}
#                exec(open(ns['__file__'], encoding='utf-8').read(), ns); ns['run']()
#   ou, sem abrir o Blender:  blender -b --factory-startup --python blender/scripts/importados/golf_gti.py
import bpy, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

C = {}
exec(open(os.path.join(os.path.dirname(__file__), 'comum.py'), encoding='utf-8').read(), C)
SRC = os.path.join(C['REPO'], 'modelos carros 3d', 'vw_golf_gti_mk7__www.vecarz.com.glb')
OUT = os.path.join(C['REPO'], 'blender', 'export', 'golf_gti.glb')
BLEND = os.path.join(C['REPO'], 'blender', 'golf_gti.blend')
LADO = {1: 'Esquerda', -1: 'Direita'}          # +X = esquerda do carro (motorista)
LADO_M = {1: 'Esquerdo', -1: 'Direito'}
CANTO = lambda sx, sy: '%s_%s' % ('Dianteira' if sy < 0 else 'Traseira', LADO[sx])
# centraliza no comprimento (para-choques em -2,37 e 1,90) e apoia os pneus (z -0,02) no chão
MOVER = Matrix.Translation((0, 0.235, 0.02))
RODA = ('EXT_tyre', 'rims_black', 'caps_silver', 'wheels_silver', 'brakediscs')
# porta: peças internas (forro, alto-falante, maçaneta...) a partir daqui para fora; o cinto fica na coluna
SO_CARROCERIA = ('seatbelts', 'cluster', 'warning_lights', 'default')


def materiais():
    M = C['material']
    srgb = lambda h: tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))
    def r(antigo, novo, **kw):
        m = bpy.data.materials.get(antigo)
        if m is not None:
            m.name = novo
        return M(novo, **kw)
    out = dict(
        pintura=r('Carpaint', 'Pintura_Golf_GTI', cor=srgb('#ecebe7'), metal=0.0, rugosidade=0.3, clearcoat=1.0),
        vidro=r('GlassExt', 'Vidro', cor=(0.05, 0.07, 0.07), rugosidade=0.03, alfa=0.3),
        teto=r('glass_ext_tint', 'Vidro_Teto', cor=(0.03, 0.03, 0.03), rugosidade=0.03, alfa=0.5),
        vermelha=r('Glasstail', 'Lente_Vermelha', cor=(0.5, 0.01, 0.01), rugosidade=0.08, alfa=0.85),
        farol=M('Lente_Farol', cor=(0.9, 0.9, 0.9), rugosidade=0.05, alfa=0.3),
        re=M('Lente_Re_Branca', cor=(0.85, 0.85, 0.85), rugosidade=0.2),
        ambar=r('f_ind', 'Lente_Ambar', cor=(0.95, 0.42, 0.02), rugosidade=0.2),
    )
    C['limpar_cor'](out['pintura'])
    return out


def run(exportar=True):
    objs = C['importar'](SRC, Matrix.Identity(4))
    mat = lambda o: o.data.materials[0].name if o.data.materials and o.data.materials[0] else ''
    caixa = {}
    for o in objs:
        p = C['coords'](o.data)
        caixa[o.name] = (p.min(0), p.max(0)) if len(p) else (np.zeros(3), np.zeros(3))

    # ---- fora: motor e peças do cofre escondidas sob o capô fechado, e o forro interno dos vidros
    def escondido(o):
        mn, mx = caixa[o.name]
        return (mat(o) == 'GlassInt' or mat(o) == 'engine'
                or (mn[1] > -2.05 and mx[1] < -1.2 and np.abs([mn[0], mx[0]]).max() < 0.75 and mn[2] > 0.3 and mx[2] < 0.95
                    and mat(o) not in ('Carpaint',)))
    for o in [o for o in objs if escondido(o)]:
        objs.remove(o); bpy.data.objects.remove(o)

    # ---- centro das rodas: os pneus de cada canto
    rodas = {}
    for o in objs:
        if mat(o) != 'EXT_tyre': continue
        mn, mx = caixa[o.name]; c = (mn + mx) / 2
        rodas['Roda_' + CANTO(1 if c[0] > 0 else -1, 1 if c[1] > 0 else -1)] = dict(c=c, r=(mx[2] - mn[2]) / 2, larg=mx[0] - mn[0])

    def roda_de(mn, mx):
        c = (mn + mx) / 2
        for nome, w in rodas.items():
            W = w['c']
            if abs(c[0]) > 0.55 and abs(c[0] - W[0]) < 0.2 and abs(c[1] - W[1]) < w['r'] and mx[2] < W[2] + w['r'] + 0.02:
                return nome
        return ''

    def regra(o):
        m = mat(o); mn, mx = caixa[o.name]; c = (mn + mx) / 2
        s = 1 if c[0] > 0 else -1
        ax = min(abs(mn[0]), abs(mx[0])) if mn[0] * mx[0] > 0 else 0    # distância do centro até a face de dentro
        if m in RODA:
            w = roda_de(mn, mx)
            if w: return w
        if m == 'calipers':
            w = roda_de(mn, mx)
            if w: return w.replace('Roda_', 'Pinca_')
        # volante: aro, raios, botões e a tampa de trás (as alavancas da coluna ficam)
        if 0.15 < mn[0] and mx[0] < 0.56 and mn[1] > -0.66 and -0.595 < mx[1] < -0.44 and mn[2] > 0.73 and mx[2] < 1.1:
            return 'Volante'
        # porta da frente: peças entre o batente da frente e a coluna central, do lado de fora da cabine
        if ax > 0.555 and mn[1] > -1.12 and mx[1] < 0.17 and not m.startswith(SO_CARROCERIA) \
                and (ax > 0.63 or mn[2] > 0.9 or m in ('Carpaint', 'ext_black_plastic')):
            if abs(c[0]) > 0.8 and -0.95 < c[1] < -0.65 and c[2] > 0.9:          # retrovisor (preso na porta)
                if m == 'Carpaint': return 'Retrovisor_%s_Carcaca' % LADO_M[s]
                if m == 'mirror_position': return 'Retrovisor_%s_Espelho' % LADO_M[s]
                return 'Retrovisor_%s_Base' % LADO_M[s]
            if m == 'Carpaint': return 'Porta_' + LADO[s]
            if m == 'GlassExt': return 'Vidro_Porta_' + LADO[s]
            if m.startswith(('ext_', 'chrome_ext')): return 'Porta_%s_Borracha' % LADO[s]
            return 'Forro_Porta_' + LADO[s]
        if m == 'Carpaint':
            if ax > 0.5 and mn[1] > -0.05 and mx[1] < 1.12: return 'Porta_Traseira_' + LADO[s]
            if mx[1] < -1.1 and mn[2] > 0.5: return 'Capo'                       # capô e o lado de baixo dele
            if mn[1] < -2.2 and mx[2] < 0.7: return 'Para_Choque_Dianteiro'
            if mn[1] > 1.2 and mn[2] > 0.55: return 'Tampa_Porta_Malas'
            if mn[1] > 1.2 and mx[2] < 0.85: return 'Para_Choque_Traseiro'
            return 'Carroceria'
        if m == 'GlassMtl' and mx[1] < -1.7 and mn[2] > 0.5: return 'Farol'
        if m == 'chrome_lights_red_dark' and abs(c[0]) > 0.4 and 1.7 < c[1] < 1.76 and mx[0] - mn[0] < 0.15: return 'Luz_Re'
        return ''

    pecas = {}
    for o in objs:
        nome = regra(o)
        if nome:
            pecas.setdefault(nome, []).append(o)
    mats = materiais()
    for o in pecas.get('Farol', []): o.data.materials[0] = mats['farol']
    for o in pecas.get('Luz_Re', []): o.data.materials[0] = mats['re']
    aro = next(o for o in pecas['Volante'] if mat(o) == 'swheel_leather')
    base, centro_v = C['base_volante'](C['coords'](aro.data))

    novos = {}
    for nome, lista in pecas.items():
        malhas = [o.data for o in lista]
        for o in lista: bpy.data.objects.remove(o)
        novos[nome] = C['montar'](nome, malhas)
    sobras = {}
    for o in sorted([o for o in bpy.data.objects if o.type == 'MESH' and o.name not in novos], key=lambda o: o.name):
        m = mat(o)
        sobras[m] = sobras.get(m, 0) + 1
        C['renomear'](o, 'Fixo_%s_%d' % (m, sobras[m]))
    fixos = C['juntar_fixos']()
    C['sem_transmissao']()

    # ---- menos triângulos: pinças, calotas e rodas muito detalhadas, plásticos grandes e o interior
    for nome, o in novos.items():
        if nome.startswith('Pinca_'): C['dizimar'](o, 0.2)
        elif nome.startswith('Roda_'): C['dizimar'](o, 0.45)
        elif nome == 'Volante': C['dizimar'](o, 0.25)
        elif nome.startswith('Forro_Porta'): C['dizimar'](o, 0.5)
    for o in fixos:
        n = len(o.data.polygons)
        if o.name.startswith(('Fixo_Lente', 'Fixo_Vidro')) or n < 3000:
            continue
        C['dizimar'](o, 0.55 if o.name.startswith('Fixo_tail') else 0.22 if n > 20000 else 0.3 if n > 6000 else 0.5)
    for nome in ('Carroceria', 'Tampa_Porta_Malas', 'Porta_Esquerda', 'Porta_Direita', 'Porta_Traseira_Esquerda',
                 'Porta_Traseira_Direita', 'Para_Choque_Dianteiro', 'Para_Choque_Traseiro', 'Capo'):
        C['dizimar'](novos[nome], 0.6)
    C['so_uv0']()
    C['texturas_ate'](512)
    C['alfa_recortado']()

    C['mover_tudo'](MOVER)
    for w in rodas.values():
        w['c'] = np.array(MOVER @ Vector(w['c'].tolist()))
    for nome, w in rodas.items():
        C['origem'](novos[nome], Vector(w['c'].tolist()))
        pinca = novos.get(nome.replace('Roda_', 'Pinca_'))
        if pinca is not None:
            C['origem'](pinca, Vector(w['c'].tolist()))
    C['origem'](novos['Volante'], MOVER @ centro_v, base)
    print('triangulos', C['triangulos']())
    for o in sorted(bpy.data.objects, key=lambda o: -len(o.data.polygons) if o.type == 'MESH' else 0)[:12]:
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
    farol = C['coords'](novos['Farol'].data); farol = farol[farol[:, 0] > 0]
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
