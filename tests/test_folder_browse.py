import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from backend.app import app
from backend.api.auth import create_access_token


class FolderBrowseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.client.headers['Authorization'] = 'Bearer ' + create_access_token({'sub': 'synthetic-user'})

    def test_browse_folder_lists_directories_only_with_parent(self):
        (self.root / 'zeta').mkdir()
        (self.root / 'Alpha').mkdir()
        (self.root / 'notes.txt').write_text('synthetic', encoding='utf-8')
        response = self.client.get('/api/settings/browse-folder', params={'path': str(self.root)})
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data['path'], str(self.root.resolve()))
        self.assertEqual([entry['name'] for entry in data['entries']], ['Alpha', 'zeta'])
        self.assertEqual(data['parent'], str(self.root.resolve().parent))
        self.assertTrue(all(Path(entry['path']).is_dir() for entry in data['entries']))

    def test_browse_folder_rejects_missing_paths_and_files(self):
        response = self.client.get('/api/settings/browse-folder', params={'path': str(self.root / 'missing')})
        self.assertEqual(response.status_code, 400)
        target = self.root / 'notes.txt'
        target.write_text('synthetic', encoding='utf-8')
        response = self.client.get('/api/settings/browse-folder', params={'path': str(target)})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()['detail'], 'Not a folder')

    def test_browse_folder_defaults_to_a_readable_directory(self):
        response = self.client.get('/api/settings/browse-folder')
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertTrue(Path(data['path']).is_dir())
        self.assertIsInstance(data['entries'], list)

    def test_browse_folder_requires_authentication(self):
        response = self.client.get('/api/settings/browse-folder', headers={'Authorization': ''})
        self.assertEqual(response.status_code, 401)
