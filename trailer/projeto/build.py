"""Monta o trailer do BR-Drift no editor de vídeo do Blender e renderiza o MP4.

Uso (na pasta trailer/projeto):
    python music.py      (gera trilha.wav)
    python assets.py     (gera as artes em assets/)
    blender -b --factory-startup -P build.py            (monta, salva trailer.blend e renderiza)
    blender -b --factory-startup -P build.py -- --sem-render

Compasso = 52 quadros (30 fps): os cortes caem na batida da trilha.
"""
import os, sys, math
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_MP4 = os.path.join(os.path.dirname(HERE), 'BR-Drift_trailer.mp4')
VIDEOS = {
    'v1': r'C:\Users\user\AppData\Local\Packages\Microsoft.ScreenSketch_8wekyb3d8bbwe\TempState\Recordings\20261129-2101-10.3781763.mp4',
    'v2': r'C:\Users\user\Videos\Gravações de Tela\Gravação de Tela 2026-11-25 143604.mp4',
    'v3': r'C:\Users\user\Videos\Gravações de Tela\Gravação de Tela 2026-11-25 140435.mp4',
}
FPS, W, H, END = 30, 1920, 1080, 1820
BAR = 52
A = lambda name: os.path.join(HERE, 'assets', name)

scene = bpy.context.scene
scene.render.fps = FPS
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = W, H, 100
scene.frame_start, scene.frame_end = 1, END
scene.render.use_sequencer = True
scene.render.use_compositing = False
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
seq = scene.sequence_editor_create()
strips = seq.strips


def F(f):
    return f + 1          # quadro 0 do roteiro = quadro 1 do Blender


def key(strip, prop, frames_values, owner=None):
    obj = owner or strip
    for f, v in frames_values:
        setattr(obj, prop, v)
        obj.keyframe_insert(prop, frame=F(f))


def movie(src, in_sec, t0, t1, z0=1.0, z1=1.06, ch=1):
    s = strips.new_movie(f'{src}_{t0}', VIDEOS[src], channel=ch, frame_start=F(t0) - round(in_sec * FPS), fit_method='ORIGINAL')
    s.frame_final_end = F(t1)
    s.frame_final_start = F(t0)
    w, h = s.elements[0].orig_width, s.elements[0].orig_height
    cover = max(W / w, H / h)
    tr = s.transform
    key(s, 'scale_x', [(t0, cover * z0), (t1, cover * z1)], tr)
    key(s, 'scale_y', [(t0, cover * z0), (t1, cover * z1)], tr)
    return s


def image(name, t0, t1, z0=1.0, z1=1.06, ch=1, blend=None):
    s = strips.new_image(f'{name}_{t0}', A(name), channel=ch, frame_start=F(t0), fit_method='ORIGINAL')
    s.frame_final_duration = t1 - t0
    if blend:
        s.blend_type = blend
    if (z0, z1) != (1.0, 1.0):
        key(s, 'scale_x', [(t0, z0), (t1, z1)], s.transform)
        key(s, 'scale_y', [(t0, z0), (t1, z1)], s.transform)
    return s


def caption(name, t0, t1, ch=10, slide=70):
    s = image(name + '.png', t0, t1, ch=ch, blend='ALPHA_OVER')
    key(s, 'blend_alpha', [(t0, 0.0), (t0 + 7, 1.0), (t1 - 6, 1.0), (t1, 0.0)])
    key(s, 'offset_x', [(t0, -slide), (t0 + 9, 0.0), (t1, 14.0)], s.transform)
    return s


def color(t0, t1, rgb, ch, alphas):
    s = strips.new_effect(f'cor_{t0}_{ch}', type='COLOR', channel=ch, frame_start=F(t0), length=t1 - t0)
    s.color = rgb
    s.blend_type = 'ALPHA_OVER'
    key(s, 'blend_alpha', alphas)
    return s


def flash(t, ch=14, n=7, strength=0.85):
    return color(t, t + n, (1, 1, 1), ch, [(t, strength), (t + n, 0.0)])


# ------------------------------------------------------------------ roteiro
# intro: madrugada (vídeo 1), abafada
movie('v1', 6.0, 0, 104, 1.10, 1.02)
movie('v1', 0.6, 104, 208, 1.0, 1.08)
caption('c_intro1', 14, 98, slide=0)
caption('c_intro2', 116, 200, slide=0)
image('bars.png', 0, 208, ch=5, blend='ALPHA_OVER')
color(0, 24, (0, 0, 0), 15, [(0, 1.0), (24, 0.0)])                   # abre do preto

# drop 1: logo + montagem de drift
movie('v2', 6.0, 208, 260, 1.05, 1.14)
logo = image('logo.png', 208, 260, ch=12, blend='ALPHA_OVER')
key(logo, 'blend_alpha', [(208, 0.0), (211, 1.0), (256, 1.0), (260, 0.0)])
key(logo, 'scale_x', [(208, 1.45), (214, 1.0), (260, 1.06)], logo.transform)
key(logo, 'scale_y', [(208, 1.45), (214, 1.0), (260, 1.06)], logo.transform)
for k, (dx, dy) in enumerate([(14, -9), (-11, 7), (8, 10), (-6, -5), (3, 2), (0, 0)]):  # tremida da pancada
    key(logo, 'offset_x', [(214 + k * 2, dx)], logo.transform)
    key(logo, 'offset_y', [(214 + k * 2, dy)], logo.transform)
flash(208, n=9, strength=1.0)
for src, t, a, b in [('v2', 0.0, 260, 312), ('v2', 8.0, 312, 338), ('v1', 2.0, 338, 364), ('v1', 23.5, 364, 416),
                     ('v1', 27.0, 416, 468), ('v3', 33.0, 468, 494), ('v2', 15.0, 494, 520), ('v2', 24.0, 520, 572),
                     ('v3', 41.0, 572, 598), ('v2', 28.5, 598, 624)]:
    movie(src, t, a, b)
for t in (312, 338, 468, 494, 572, 598):
    flash(t, n=4, strength=0.35)
caption('c_combo', 368, 464)
caption('c_terrain', 524, 620)

# oficina: interface, troca de cores, o carro montado
image('still_25.png', 624, 702, 1.0, 1.07)
for t, a, b in [(14.0, 702, 715), (17.0, 715, 728), (17.9, 728, 736), (19.0, 736, 749), (20.6, 749, 757), (21.7, 757, 780)]:
    movie('v3', t, a, b, 1.12, 1.14)          # mais perto do carro (o menu de opções fica de lado)
image('still_23.png', 780, 936, 1.0, 1.14)
flash(624, n=6, strength=0.6)
flash(780, n=5, strength=0.4)
caption('c_tune', 632, 698, slide=-70)
caption('c_paint', 706, 776)
caption('c_kit', 788, 928)

# praia, táxi, pesca, dia e noite
image('still_26.png', 936, 1040, 1.02, 1.12)
image('still_27.png', 1040, 1092, 1.0, 1.08)
image('still_24.png', 1092, 1144, 1.0, 1.08)
movie('v1', 8.0, 1144, 1235, 1.0, 1.06)
flash(936, n=6, strength=0.6)
flash(1040, n=4, strength=0.35)
flash(1092, n=4, strength=0.35)
caption('c_beach', 944, 1036)
caption('c_modes', 1044, 1090)
caption('c_night', 1096, 1228)
# 1235-1248: um tempo de preto e silêncio antes do drop 2

# drop 2: online e o drift mais forte
cuts = [('v2', 33.0, 1248, 1300), ('v3', 47.0, 1300, 1326), ('v2', 37.0, 1326, 1352), ('v1', 20.0, 1352, 1378),
        ('v2', 40.0, 1378, 1404), ('v3', 52.0, 1404, 1430), ('v2', 3.0, 1430, 1456), ('v3', 60.0, 1456, 1482),
        ('v1', 28.0, 1482, 1534), ('v2', 42.0, 1534, 1560)]
for src, t, a, b in cuts:
    movie(src, t, a, b, 1.04, 1.12)
flash(1248, n=10, strength=1.0)
for _, _, a, _ in cuts[1:]:
    flash(a, n=3, strength=0.3)
caption('c_online', 1252, 1348)

# final: logo sobre o carro montado, desfocado e escuro
bg = image('still_23.png', 1560, END, 1.08, 1.16, ch=1)
blur = strips.new_effect('desfoque', type='GAUSSIAN_BLUR', channel=2, frame_start=F(1560), length=END - 1560, input1=bg)
blur.size_x = blur.size_y = 38
color(1560, END, (0.03, 0.04, 0.07), 3, [(1560, 0.72)])
end_logo = image('logo_end.png', 1560, END, ch=12, blend='ALPHA_OVER')
key(end_logo, 'blend_alpha', [(1560, 0.0), (1566, 1.0)])
key(end_logo, 'scale_x', [(1560, 1.3), (1567, 1.0), (1716, 1.03), (1720, 1.08), (1730, 1.04), (END, 1.06)], end_logo.transform)
key(end_logo, 'scale_y', [(1560, 1.3), (1567, 1.0), (1716, 1.03), (1720, 1.08), (1730, 1.04), (END, 1.06)], end_logo.transform)
end_txt = image('c_end.png', 1612, END, ch=13, blend='ALPHA_OVER')
key(end_txt, 'blend_alpha', [(1612, 0.0), (1626, 1.0)])
flash(1560, n=10, strength=1.0)
flash(1716, n=8, strength=0.5)
color(1786, END, (0, 0, 0), 15, [(1786, 0.0), (END - 2, 1.0)])          # fecha no preto

# acabamento: cor mais viva, vinheta
grade = strips.new_effect('cor', type='ADJUSTMENT', channel=8, frame_start=1, length=END)
grade.color_saturation = 1.12
try:
    m = grade.modifiers.new('contraste', type='BRIGHT_CONTRAST')
    m.contrast = 9
except Exception as e:
    print('sem modificador de contraste:', e)
image('vignette.png', 0, END, ch=6, blend='ALPHA_OVER')

# trilha
music = strips.new_sound('trilha', os.path.join(HERE, 'trilha.wav'), channel=20, frame_start=1)
music.frame_final_end = F(END)

# ------------------------------------------------------------------ saída
r = scene.render
try:
    r.image_settings.media_type = 'VIDEO'
except Exception:
    pass
r.image_settings.file_format = 'FFMPEG'
ff = r.ffmpeg
ff.format = 'MPEG4'
ff.codec = 'H264'
ff.constant_rate_factor = 'HIGH'
ff.ffmpeg_preset = 'GOOD'
ff.gopsize = 15
ff.audio_codec = 'AAC'
ff.audio_bitrate = 192
ff.audio_channels = 'STEREO'
ff.audio_mixrate = 48000
r.filepath = OUT_MP4
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'trailer.blend'))
bpy.ops.file.make_paths_relative()
bpy.ops.wm.save_mainfile()
print('MONTADO', len(strips), 'tiras')
if '--sem-render' not in sys.argv:
    bpy.ops.render.render(animation=True)
    print('RENDERIZADO', OUT_MP4)
