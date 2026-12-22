"""Bundle the public branding in an offline connection page."""
from base64 import b64encode
from pathlib import Path
from subprocess import check_output
import sys

portrait = check_output(['ffmpeg', '-v', 'error', '-i', 'public/athena.png', '-vf',
                         'scale=480:-1', '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'])
html = Path('mobile/connect.html').read_text()
decoder = Path('node_modules/jsqr')
script = '/* jsQR 1.4.0\n' + (decoder/'LICENSE').read_text() + '\n*/\n' + (decoder/'dist/jsQR.js').read_text()
html = html.replace('__DECODER__', script)
html = html.replace('__MARK__', Path('public/mark.svg').read_text())
Path(sys.argv[1]).write_text(html.replace('__PORTRAIT__', b64encode(portrait).decode()))
