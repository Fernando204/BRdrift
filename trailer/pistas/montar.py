"""Monta e renderiza os trailers no editor de vídeo do Blender:

blender -b --factory-startup -P montar.py -- <pasta dos quadros> <pasta das artes> <pasta de saída> <trailer ...>
"""
import glob, json, os, sys
import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
FRAMES, ART, DEST, *names = sys.argv[sys.argv.index('--') + 1:]
FRAMES, ART, DEST = map(os.path.abspath, (FRAMES, ART, DEST))   # o Blender não resolve caminho relativo pela pasta atual
R = json.load(open(os.path.join(HERE, 'roteiro.json'), encoding='utf8'))
T = json.load(open(os.path.join(ART, 'tempos.json')))
LOGO = os.path.join(HERE, '..', 'projeto', 'assets', 'logo.png')
os.makedirs(DEST, exist_ok=True)

for name in names:
    t, total = T[name], T[name]['total']
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    r = sc.render
    r.fps, r.resolution_x, r.resolution_y, r.resolution_percentage = R['fps'], 1920, 1080, 100
    sc.frame_start, sc.frame_end = 1, total
    r.use_sequencer, r.use_compositing = True, False
    sc.view_settings.view_transform, sc.view_settings.look = 'Standard', 'None'
    strips = sc.sequence_editor_create().strips
    F = lambda f: f + 1

    def key(owner, prop, pairs):
        for f, v in pairs:
            setattr(owner, prop, v)
            owner.keyframe_insert(prop, frame=F(f))

    def zoom(s, a, b, z0, z1):
        for p in ('scale_x', 'scale_y'):
            key(s.transform, p, [(a, z0), (b, z1)])

    def art(path, a, b, ch, fade_in=6, fade_out=6, slide=0):
        s = strips.new_image(os.path.basename(path) + str(a), path, channel=ch, frame_start=F(a), fit_method='ORIGINAL')
        s.frame_final_duration = b - a
        s.blend_type = 'ALPHA_OVER'
        key(s, 'blend_alpha', [(a, 0.0), (a + fade_in, 1.0)] + ([(b - fade_out, 1.0), (b, 0.0)] if fade_out else []))
        if slide:
            key(s.transform, 'offset_x', [(a, -slide), (a + fade_in + 3, 0.0), (b, 12.0)])
        return s

    def color(a, b, rgb, ch, alphas):
        s = strips.new_effect(f'cor{ch}_{a}', type='COLOR', channel=ch, frame_start=F(a), length=b - a)
        s.color, s.blend_type = rgb, 'ALPHA_OVER'
        key(s, 'blend_alpha', alphas)

    def sequence(folder, first, count, at, ch):
        files = sorted(os.path.basename(f) for f in glob.glob(os.path.join(FRAMES, folder, '*.jpg')))[first:first + count]
        if len(files) != count:
            raise SystemExit(f'{folder}: faltam quadros ({len(files)} de {count})')
        s = strips.new_image(f'{folder}_{at}', os.path.join(FRAMES, folder, files[0]), channel=ch, frame_start=F(at), fit_method='FIT')
        for f in files[1:]:
            s.elements.append(f)
        s.frame_final_duration = count
        return s

    for i, c in enumerate(t['cortes']):
        n = c['fim'] - c['inicio']
        zoom(sequence(c['cena'], c['de'], n, c['inicio'], 1), c['inicio'], c['fim'], *((1.0, 1.035) if i % 2 else (1.035, 1.0)))
        if c.get('carro'):
            art(os.path.join(ART, f"carro_{c['carro']}.png"), c['inicio'] + 3, c['fim'] - 1, 9, 5, 5)
    for k, c in enumerate(t['legendas']):
        art(os.path.join(ART, c['arte'] + '.png'), c['inicio'], c['fim'], 10, 6, 5, 60 if c['arte'].startswith('pista') else 0)
    for f in t['flashes']:
        color(f, f + 8, (1, 1, 1), 14, [(f, 0.85), (f + 8, 0.0)])

    # final: a última cena parada, escura e desfocada, com o logo
    end, last = t['final'], t['cortes'][-1]
    path = sorted(glob.glob(os.path.join(FRAMES, last['cena'].rsplit('_', 1)[0] + '_0', '*.jpg')))[50]
    bg = strips.new_image('fundo', path, channel=1, frame_start=F(end), fit_method='FIT')
    bg.frame_final_duration = total - end
    zoom(bg, end, total, 1.06, 1.12)
    blur = strips.new_effect('desfoque', type='GAUSSIAN_BLUR', channel=2, frame_start=F(end), length=total - end, input1=bg)
    blur.size_x = blur.size_y = 34
    color(end, total, (0.02, 0.025, 0.04), 3, [(end, 0.62)])
    logo = art(LOGO, end, total, 12, 5, 0)
    for p in ('scale_x', 'scale_y'):
        key(logo.transform, p, [(end, 1.3), (end + 7, 1.0), (total, 1.04)])
    logo.transform.offset_y = 40
    txt = art(os.path.join(ART, 'texto_escolha.png'), end + 16, total, 11, 10, 0)
    txt.transform.scale_x = txt.transform.scale_y = 0.42
    txt.transform.offset_y = -150
    color(end, end + 10, (1, 1, 1), 14, [(end, 0.9), (end + 10, 0.0)])
    color(0, 10, (0, 0, 0), 15, [(0, 1.0), (10, 0.0)])
    color(total - 24, total, (0, 0, 0), 15, [(total - 24, 0.0), (total - 2, 1.0)])
    v = strips.new_image('vinheta', os.path.join(ART, 'vinheta.png'), channel=6, frame_start=1, fit_method='ORIGINAL')
    v.frame_final_duration, v.blend_type = total, 'ALPHA_OVER'
    strips.new_sound('trilha', os.path.join(ART, name + '.wav'), channel=20, frame_start=1).frame_final_end = F(total)

    try:
        r.image_settings.media_type = 'VIDEO'
    except Exception:
        pass
    r.image_settings.file_format = 'FFMPEG'
    ff = r.ffmpeg
    ff.format, ff.codec, ff.constant_rate_factor, ff.ffmpeg_preset, ff.gopsize = 'MPEG4', 'H264', 'MEDIUM', 'GOOD', 30
    ff.audio_codec, ff.audio_bitrate, ff.audio_channels, ff.audio_mixrate = 'AAC', 192, 'STEREO', 48000
    r.filepath = os.path.join(DEST, 'BR-Drift_' + name + '.mp4')
    bpy.ops.render.render(animation=True)
    print('PRONTO', name, os.path.getsize(r.filepath) // 1024, 'KB', flush=True)
