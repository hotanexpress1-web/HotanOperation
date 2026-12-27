# أدوات بايثون للمونتاج: قص الخلفية (rembg) وإيقاع الموسيقى (librosa). النتيجة JSON على stdout
import json, sys


def cutout(items):  # items: [[in, out.png, look.jpg], ...]
    from PIL import Image, ImageOps
    from rembg import new_session, remove
    s, res = new_session('isnet-general-use'), []
    for src, out, look in items:
        try:
            im = ImageOps.exif_transpose(Image.open(src)).convert('RGB')
            im.thumbnail((1600, 1600))
            cut = remove(im, session=s)
            box = cut.getchannel('A').point(lambda a: 255 if a > 40 else 0).getbbox()
            hist = cut.getchannel('A').histogram()
            area = sum(hist[128:]) / (im.width * im.height)
            soft = sum(hist[30:226]) / max(1, sum(hist[30:]))  # أطراف نص شفافة كتير = قص مش نضيف
            if not box or area < 0.04 or area > 0.9 or soft > 0.3:
                res.append({'ok': False, 'why': f'area={area:.2f} soft={soft:.2f}'})
                continue
            cut = cut.crop(box)
            cut.save(out)
            t = cut.copy()
            t.thumbnail((500, 700))
            sheet = Image.new('RGB', (1040, 740), (255, 255, 255))  # على فاتح وغامق علشان الأطراف تبان
            sheet.paste((25, 25, 30), (520, 0, 1040, 740))
            for x in (260, 780):
                sheet.paste(t, (x - t.width // 2, 370 - t.height // 2), t)
            sheet.save(look, quality=85)
            res.append({'ok': True, 'w': cut.width, 'h': cut.height})
        except Exception as e:  # صورة واحدة بايظة متوقفش الباقي
            res.append({'ok': False, 'why': str(e)[:200]})
    return res


def beats(items):  # items: [wav, ...]
    import librosa
    res = []
    for f in items:
        y, sr = librosa.load(f, sr=22050, duration=90)
        _, b = librosa.beat.beat_track(y=y, sr=sr, units='time')
        res.append([round(float(x), 3) for x in b])
    return res


if __name__ == '__main__':
    print('\n' + json.dumps({'cutout': cutout, 'beats': beats}[sys.argv[1]](json.load(sys.stdin))))
