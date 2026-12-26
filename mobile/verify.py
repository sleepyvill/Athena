"""Check both package layouts and the shared offline connection page."""
from pathlib import Path
import hashlib
import plistlib
import sys
from zipfile import ZipFile

folder = Path(sys.argv[1]) if len(sys.argv)>1 else Path('.local/packages')
base = 'Payload/Athena.app/'
with ZipFile(folder/'Athena.ipa') as ipa, ZipFile(folder/'Athena.apk') as apk:
    for archive in (ipa, apk):
        assert archive.testzip() is None
        for name in archive.namelist():
            assert not name.startswith('/') and '..' not in Path(name).parts
            assert not name.endswith(('.key','.pem','.jks','.p12','.env','.mobileprovision'))
    assert all(name.startswith(base) for name in ipa.namelist())
    info = plistlib.loads(ipa.read(base+'Info.plist'))
    exe = base+info['CFBundleExecutable']
    assert info['CFBundleIdentifier'] == 'app.athenavoice.companion'
    assert ipa.getinfo(exe).external_attr >> 16 & 0o111
    assert ipa.read(exe)[:8] == bytes.fromhex('cffaedfe0c000001')
    assert apk.read('classes.dex').startswith(b'dex\n')
    assert 'AndroidManifest.xml' in apk.namelist()
    page = ipa.read(base+'connect.html')
    assert apk.read('assets/connect.html') == page
    assert b'__ADDRESS__' in page and b'__PORTRAIT__' not in page
    assert b'__DECODER__' not in page and b'jsQR(' in page and b'Scan QR code' in page
    assert info['CFBundleShortVersionString'] == '1.6'
    assert info.get('NSSpeechRecognitionUsageDescription')
    for archive in (ipa,apk):
        path = Path(archive.filename)
        print(hashlib.sha256(path.read_bytes()).hexdigest(),path.name)
