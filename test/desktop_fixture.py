"""Linux integration test using a private GTK display, mock portal and synthetic video."""
import os
import pathlib
import subprocess
import sys
import tempfile
import time
from unittest.mock import Mock

if __name__ == '__main__' and '--child' not in sys.argv:
    with tempfile.TemporaryDirectory() as folder:
        env = dict(os.environ, GDK_BACKEND='broadway', BROADWAY_DISPLAY=':43',
                   XDG_RUNTIME_DIR=folder, NO_AT_BRIDGE='1', PYTHONDONTWRITEBYTECODE='1')
        with subprocess.Popen(['broadwayd', '-u', folder + '/display', ':43'], env=env) as server:
            try:
                time.sleep(0.3)
                with subprocess.Popen(['dbus-run-session', '--', sys.executable, __file__, '--child'],
                                      env=env, stdin=subprocess.PIPE) as test:
                    assert test.wait(timeout=12) == 0
            finally:
                server.terminate()
    sys.exit()

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import src.desktop_capture as capture
from src.desktop_capture import Gio, GLib, Gtk, Gst

# Never call any real portal method. Use real Gio subscriptions for signal delivery.
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
capture.DEST = bus.get_unique_name()
events = []
capture.send = lambda **data: events.append(data)
launch = Gst.parse_launch


def synthetic_pipeline(_):
    pipeline = launch('videotestsrc is-live=true ! video/x-raw,width=640,height=360 ! '
                      'appsink name=out max-buffers=1 drop=true sync=false')
    # Route only the PipeWire source configuration to a stub.
    get_element = pipeline.get_by_name
    pipeline.get_by_name = lambda name: Mock() if name == 'src' else get_element(name)
    return pipeline


Gst.parse_launch = synthetic_pipeline


class Portal:
    get_unique_name = bus.get_unique_name
    signal_subscribe = bus.signal_subscribe
    signal_unsubscribe = bus.signal_unsubscribe

    def call_sync(self, dest, path, interface, method, params, *_):
        if method == 'Close':
            return
        options = params.unpack()[-1]
        token = options['handle_token']
        sender = bus.get_unique_name()[1:].replace('.', '_')
        handle = f'{capture.PATH}/request/{sender}/{token}'
        data = {}
        if method == 'CreateSession':
            data['session_handle'] = GLib.Variant('s', '/test/session')
        elif method == 'SelectSources':
            assert options['persist_mode'] == 2 and options['restore_token'] == 'original'
        elif method == 'Start':
            data['streams'] = GLib.Variant('a(ua{sv})', [(19, {'pipewire-serial': GLib.Variant('t', 45)})])
            data['restore_token'] = GLib.Variant('s', 'reissued')
        else:
            assert method == 'AccessCamera'
        bus.emit_signal(dest, handle, 'org.freedesktop.portal.Request', 'Response',
                        GLib.Variant('(ua{sv})', (0, data)))
        return GLib.Variant('(o)', (handle,))

    def call_with_unix_fd_list_sync(self, dest, path, interface, method, params, *_):
        assert method == 'OpenPipeWireRemote'
        assert params.get_type_string() == ('(oa{sv})' if interface == capture.SCREEN else '(a{sv})')
        fds = Gio.UnixFDList.new()
        with open(os.devnull) as file:
            fds.append(file.fileno())
        return GLib.Variant('(h)', (0,)), fds


sharing = capture.Sharing(Portal(), 'original', 6)


def check():
    if len([v for v in events if v['event']=='frame']) == 2:
        if not any(v['event']=='snapshot' for v in events):
            sharing.feeds['screen']['shot'] = 'fixture'
            return True
        sharing.window.destroy()
        return False
    return True


GLib.timeout_add(100, check)
GLib.timeout_add_seconds(5, sharing.quit)
try:
    Gtk.main()
    assert sharing.states == {'screen': 'on', 'camera': 'on'}, sharing.states
    assert any(v.get('token') == 'reissued' for v in events)
    assert any(v['event']=='snapshot' and v['key']=='fixture' and v['jpeg'].startswith('/9j/') for v in events)
    assert {v['source'] for v in events if v['event']=='frame' and v.get('jpeg','').startswith('/9j/')} == {'screen', 'camera'}
    assert events[-1]['event'] == 'stop'
finally:
    sharing.release('screen')
    sharing.release('camera')
print('Desktop window, portal signals, restore token, two synthetic streams and close passed')
