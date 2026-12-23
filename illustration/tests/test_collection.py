import base64
import hashlib
import json
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from PIL import Image
from illustration.__main__ import handler_for
from illustration.images import png
from illustration.service import IllustrationService

FRAME = {'x0': 10, 'y0': 20, 'width': 96, 'height': 64}
SCENE = {'version': 1, 'frames': [FRAME], 'rivers': [], 'waters': [], 'crowns': [[30, 40, 5]], 'buildings': [], 'lights': [], 'boats': []}


def encoded(color, size=(96, 64)):
    raw = png(Image.new('RGB', size, color))
    return raw, 'data:image/png;base64,' + base64.b64encode(raw).decode()


class CollectionTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.service = IllustrationService(self.directory.name, None, lambda *args: (png(Image.new('RGB', (96, 64), 'blue')), {'model': 'test'}))
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), handler_for(self.service))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.service.queue.join()
        self.service.close()
        self.service.worker.join(3)
        self.directory.cleanup()

    def call(self, path, body=None, method=None):
        request = urllib.request.Request(f'http://127.0.0.1:{self.server.server_port}/v1{path}', method=method,
                                         data=None if body is None else json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(request) as response:
            raw = response.read()
            return json.loads(raw) if response.headers.get_content_type() == 'application/json' else raw

    def draft(self):
        return {'name': 'Quay', 'frame': FRAME, 'map': {'seed': 'maquette-7', 'size': 6000}, 'place': 'Rampisham', 'prompt': 'Repaint', 'source': encoded('green')[1], 'scene': SCENE}

    def test_prepare_import_rename_and_delete_over_http(self):
        made = self.call('/battlemaps', self.draft())
        self.assertNotIn('pictureHash', made)
        self.assertEqual(self.call(f"/battlemaps/{made['id']}/scene"), SCENE)
        raw, picture = encoded('red')
        placed = self.call(f"/battlemaps/{made['id']}/picture", {'picture': picture})
        self.assertEqual(placed['pictureHash'], hashlib.sha256(raw).hexdigest())
        self.call(f"/battlemaps/{made['id']}/rename", {'name': 'Old quay'})
        listed = self.call('/battlemaps')['items']
        self.assertEqual([(i['name'], i['frame'], i['map']['seed'], i['place']) for i in listed], [('Old quay', FRAME, 'maquette-7', 'Rampisham')])
        for name in ('picture', 'source', 'thumbnail'):
            self.assertTrue(self.call(f"/battlemaps/{made['id']}/{name}").startswith(b'\x89PNG'))
        # The Illustrate dialog's history holds generated jobs only.
        self.assertEqual(self.service.history(), [])
        self.assertEqual(self.call(f"/battlemaps/{made['id']}", method='DELETE'), {'deleted': True})
        self.assertEqual(self.call('/battlemaps')['items'], [])

    def test_a_picture_of_other_proportions_is_refused(self):
        made = self.call('/battlemaps', self.draft())
        with self.assertRaises(urllib.error.HTTPError) as refused:
            self.call(f"/battlemaps/{made['id']}/picture", {'picture': encoded('red', (64, 96))[1]})
        self.assertEqual(refused.exception.code, 400)

    def test_a_generated_battlemap_joins_with_its_captured_scene(self):
        context = {'sourceStyle': 'satellite', 'projection': 'orthographic', 'extentMetres': {'width': 96, 'height': 64}, 'viewport': {'width': 96, 'height': 64}}
        body = {'version': 1, 'image': encoded('white')[1], 'guides': {}, 'context': context, 'settings': {'mode': 'cloud'}, 'apiKey': 'k'}
        plain = self.service.submit(body)
        captured = self.service.submit({**body, 'battlemap': {'map': {'seed': 's', 'size': 6000}, 'scene': SCENE}})
        self.service.queue.join()
        self.assertEqual({job['id'] for job in self.service.history()}, {plain['id'], captured['id']})
        items = self.call('/battlemaps')['items']
        self.assertEqual([item['id'] for item in items], [captured['id']])
        self.assertEqual(items[0]['frame'], FRAME)
        self.assertIn('pictureHash', items[0])
        with self.assertRaises(ValueError):
            self.service.submit({**body, 'battlemap': {'map': {}, 'scene': SCENE}})


if __name__ == '__main__':
    unittest.main()
