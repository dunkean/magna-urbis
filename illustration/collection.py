"""The battlemap collection: captures waiting for a picture, imported pictures and generated battlemaps, in the service's folder.

A collected battlemap is a directory beside the jobs: metadata.json, scene.json (what stands where, in map metres), source.png and,
once it has one, result.png. A generated battlemap joins the collection when its capture carried a scene.
"""
import base64
import hashlib
import json
import math
import secrets
import time
from PIL import Image
from .images import decode_image, png

COLLECTED = 'collected'
SCENE_BYTES = 24 * 1024 * 1024
THUMBNAIL = (480, 480)


def finite(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def text(value, limit, name):
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(f'{name} invalide.')
    return value.strip()


def frame_of(value):
    if not isinstance(value, dict) or not all(finite(value.get(key)) for key in ('x0', 'y0', 'width', 'height')) or min(value['width'], value['height']) <= 0:
        raise ValueError('Cadre de battlemap invalide.')
    return {key: value[key] for key in ('x0', 'y0', 'width', 'height')}


def identity(value):
    if not isinstance(value, dict) or not isinstance(value.get('seed'), str) or not finite(value.get('size')):
        raise ValueError('Carte de battlemap invalide.')
    return {'seed': value['seed'][:65536], 'size': value['size']}


def scene_text(value):
    if not isinstance(value, dict) or value.get('version') != 1 or not isinstance(value.get('frames'), list):
        raise ValueError('Scène de battlemap invalide.')
    raw = json.dumps(value, separators=(',', ':'), allow_nan=False)
    if len(raw) > SCENE_BYTES:
        raise ValueError('Scène de battlemap trop volumineuse.')
    return raw


def capture_of(value):
    """The map identity and scene sent with an illustration request, or None."""
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError('Scène de battlemap invalide.')
    return identity(value.get('map')), scene_text(value.get('scene'))


def picture_path(service, job):
    directory = service.output / job['id']
    artwork = directory / 'artwork.png'
    # Without the grid drawn on a generated battlemap: the viewer draws its own.
    return artwork if artwork.is_file() else directory / 'result.png'


def item(service, job):
    """What the page lists, or None for a job outside the collection."""
    directory = service.output / job['id']
    if job['status'] not in ('succeeded', COLLECTED) or 'map' not in job or not (directory / 'scene.json').is_file():
        return None
    if job['status'] == 'succeeded' and 'pictureHash' not in job:
        job['pictureHash'] = hashlib.sha256(picture_path(service, job).read_bytes()).hexdigest()
        with service.lock:
            if job['id'] in service.jobs:
                service.jobs[job['id']]['pictureHash'] = job['pictureHash']
            service._save(job)
    result = {'id': job['id'], 'name': job.get('name') or job.get('resolvedStyle', 'Battlemap'), 'createdAt': round(job['createdAt'] * 1000),
              'frame': job['frame'], 'map': job['map'], 'prompt': job.get('prompt', '')}
    for key in ('place', 'pictureHash'):
        if job.get(key):
            result[key] = job[key]
    return result


def listing(service):
    items = []
    for path in service.output.glob('*/metadata.json'):
        try:
            found = item(service, service.get(path.parent.name))
        except (KeyError, ValueError, OSError):
            continue
        if found:
            items.append(found)
    items.sort(key=lambda entry: entry['createdAt'], reverse=True)
    return {'items': items}


def create(service, body):
    if not isinstance(body, dict):
        raise ValueError('Battlemap invalide.')
    source, scene = decode_image(body.get('source')), scene_text(body.get('scene'))
    job = {'id': secrets.token_hex(12), 'status': COLLECTED, 'createdAt': time.time(), 'name': text(body.get('name'), 120, 'Nom'),
           'frame': frame_of(body.get('frame')), 'map': identity(body.get('map')), 'prompt': str(body.get('prompt', ''))[:20000]}
    if body.get('place'):
        job['place'] = text(body['place'], 200, 'Lieu')
    directory = service.output / job['id']
    directory.mkdir()
    (directory / 'source.png').write_bytes(png(source))
    (directory / 'scene.json').write_text(scene, encoding='utf-8')
    service._save(job)
    return item(service, job)


def member(service, job_id):
    job = service.get(job_id)
    if item(service, job) is None:
        raise KeyError('Battlemap inconnue.')
    return job


def set_picture(service, job_id, body):
    job = member(service, job_id)
    if job['status'] != COLLECTED:
        raise ValueError('Une battlemap générée garde son image.')
    value = body.get('picture') if isinstance(body, dict) else None
    picture = decode_image(value)
    if abs(picture.width / picture.height / (job['frame']['width'] / job['frame']['height']) - 1) > .12:
        raise ValueError('L’image n’a pas les proportions de son cadre.')
    directory = service.output / job_id
    (directory / 'result.png').write_bytes(png(picture))
    (directory / 'thumbnail.png').unlink(missing_ok=True)
    # The hash of the user's own file, as the page computes it.
    job.update(pictureHash=hashlib.sha256(base64.b64decode(value.split(',', 1)[-1])).hexdigest(), outputSize=list(picture.size))
    service._save(job)
    return item(service, job)


def rename(service, job_id, body):
    job = member(service, job_id)
    job['name'] = text(body.get('name') if isinstance(body, dict) else None, 120, 'Nom')
    with service.lock:
        if job_id in service.jobs:
            service.jobs[job_id]['name'] = job['name']
        service._save(job)
    return item(service, job)


def asset(service, job_id, name):
    job = member(service, job_id)
    directory = service.output / job_id
    if name == 'scene':
        path = directory / 'scene.json'
    elif name == 'source':
        path = directory / 'source.png'
    elif name == 'picture':
        path = picture_path(service, job)
    elif name == 'thumbnail':
        path = directory / 'thumbnail.png'
        if not path.is_file():
            original = picture_path(service, job)
            with Image.open(original if original.is_file() else directory / 'source.png') as image:
                image.thumbnail(THUMBNAIL, Image.Resampling.LANCZOS)
                path.write_bytes(png(image))
    else:
        raise KeyError('Fichier inconnu.')
    if not path.is_file():
        raise KeyError('Fichier indisponible.')
    return path


def route(service, method, parts, body):
    """Answers /v1/battlemaps/<parts>: (value, content type)."""
    if method == 'GET' and not parts:
        return listing(service), 'application/json'
    if method == 'POST' and not parts:
        return create(service, body), 'application/json'
    if method == 'DELETE' and len(parts) == 1:
        member(service, parts[0])
        service.delete(parts[0])
        return {'deleted': True}, 'application/json'
    if method == 'POST' and len(parts) == 2 and parts[1] in ('picture', 'rename'):
        return (set_picture if parts[1] == 'picture' else rename)(service, parts[0], body), 'application/json'
    if method == 'GET' and len(parts) == 2:
        path = asset(service, *parts)
        return (json.loads(path.read_text(encoding='utf-8')), 'application/json') if path.suffix == '.json' else (path.read_bytes(), 'image/png')
    raise KeyError('Route inconnue.')
