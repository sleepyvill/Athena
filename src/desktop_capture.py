"""Visible Linux sharing window. Only connect through desktop-granted PipeWire FDs."""
import base64
import json
import os
import signal
import sys
import time
import uuid

import gi

gi.require_version('Gtk', '3.0')
gi.require_version('Gst', '1.0')
gi.require_version('GstVideo', '1.0')
gi.require_version('GdkPixbuf', '2.0')
from gi.repository import GdkPixbuf, Gio, GLib, Gst, GstVideo, Gtk

DEST = 'org.freedesktop.portal.Desktop'
PATH = '/org/freedesktop/portal/desktop'
SCREEN = 'org.freedesktop.portal.ScreenCast'
CAMERA = 'org.freedesktop.portal.Camera'
FLAGS = Gio.DBusCallFlags.NONE
Gst.init(None)


def send(**message):
    print(json.dumps(message), flush=True)


def jpeg(sample, camera=False, snapshot=False):
    info = GstVideo.VideoInfo.new_from_caps(sample.get_caps())
    scale = min(1, (2560 if snapshot else 768 if camera else 512) / max(info.width, info.height))
    w, h = max(1, int(info.width * scale)), max(1, int(info.height * scale))
    caps = Gst.Caps.from_string(f'video/x-raw,format=RGB,width={w},height={h},pixel-aspect-ratio=1/1')
    rgb = GstVideo.video_convert_sample(sample, caps, 2 * Gst.SECOND)
    buf = rgb.get_buffer()
    stride = GstVideo.VideoInfo.new_from_caps(rgb.get_caps()).stride[0]
    data = GLib.Bytes.new(buf.extract_dup(0, buf.get_size()))
    pix = GdkPixbuf.Pixbuf.new_from_bytes(data, GdkPixbuf.Colorspace.RGB, False, 8, w, h, stride)
    ok, frame = pix.save_to_bufferv('jpeg', ['quality'], ['92' if snapshot else '86' if camera else '78'])
    if ok and not snapshot and len(frame) > 420000:
        ok, frame = pix.save_to_bufferv('jpeg', ['quality'], ['60'])
    if not ok:
        raise RuntimeError('Frame conversion failed')
    return base64.b64encode(frame).decode('ascii')


def property_value(bus, interface, name):
    args = GLib.Variant('(ss)', (interface, name))
    return bus.call_sync(DEST, PATH, 'org.freedesktop.DBus.Properties', 'Get',
                         args, None, FLAGS, 1500, None).unpack()[0]


class Sharing:
    def __init__(self, bus, token, version):
        self.bus, self.token, self.version = bus, token, version
        self.session = None
        self.camera_requested = False
        self.feeds = {}
        self.states = dict(screen='waiting', camera='waiting')
        self.window = Gtk.Window(title='Athena · Screen & camera')
        self.window.set_resizable(False)
        self.window.set_keep_above(True)
        self.window.connect('destroy', self.stop)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=9, margin=15)
        self.window.add(box)
        self.labels = {}
        for kind in self.states:
            self.labels[kind] = Gtk.Label(label=kind.title() + ' · Waiting for access', xalign=0)
            box.add(self.labels[kind])
        button = Gtk.Button(label='Stop sharing')
        button.connect('clicked', self.stop)
        box.add(button)
        self.window.show_all()
        GLib.unix_signal_add(GLib.PRIORITY_HIGH, signal.SIGTERM, self.quit)
        GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP | GLib.IO_ERR, self.command)
        GLib.timeout_add(400, self.sample)
        GLib.idle_add(self.begin)

    def command(self, source, flags):
        if flags & (GLib.IO_HUP | GLib.IO_ERR):
            return self.quit()
        line = sys.stdin.readline()
        if not line:
            return self.quit()
        request = json.loads(line)
        if self.states['screen'] == 'on' and request.get('snapshot'):
            self.feeds['screen']['shot'] = request['snapshot']
        return True

    def stop(self, *_):
        send(event='stop')
        self.quit()

    def quit(self, *_):
        Gtk.main_quit()
        return False

    def release(self, kind):
        feed = self.feeds.pop(kind, None)
        if feed:
            feed['pipeline'].set_state(Gst.State.NULL)
            os.close(feed['fd'])
        if kind == 'screen' and self.session:
            session, self.session = self.session, None
            try:
                self.bus.call_sync(DEST, session, 'org.freedesktop.portal.Session', 'Close',
                                   None, None, FLAGS, 1000, None)
            except GLib.Error:
                pass

    def state(self, kind, value):
        self.states[kind] = value
        text = {'on': 'Sharing', 'unavailable': 'Unavailable', 'denied': 'Permission declined',
                'ended': 'Sharing ended'}[value]
        self.labels[kind].set_text(kind.title() + ' · ' + text)
        send(event='status', source=kind, state=value,
             token=self.token if kind == 'screen' and value == 'on' else '')
        if value != 'on':
            self.release(kind)

    def begin(self):
        self.request('screen', 'CreateSession', '', (), {
            'session_handle_token': GLib.Variant('s', 'athena' + uuid.uuid4().hex)
        }, self.select)
        return False

    def camera(self):
        if self.camera_requested:
            return
        self.camera_requested = True
        self.request('camera', 'AccessCamera', '', (), {}, lambda _: self.stream('camera'))

    def request(self, kind, method, signature, args, options, done):
        # Subscribe before making the call so a previously granted request
        # cannot finish between receiving its handle and installing the listener.
        token = 'athena' + uuid.uuid4().hex
        sender = self.bus.get_unique_name()[1:].replace('.', '_')
        path = f'{PATH}/request/{sender}/{token}'
        options['handle_token'] = GLib.Variant('s', token)
        interface = SCREEN if kind == 'screen' else CAMERA

        def response(_bus, _name, _path, _iface, _method, params):
            self.bus.signal_unsubscribe(subscription)
            code, result = params.unpack()
            try:
                if code:
                    self.state(kind, 'denied' if code == 1 else 'unavailable')
                elif self.states[kind] == 'waiting':
                    done(result)
            except (GLib.Error, RuntimeError, TypeError, ValueError, KeyError, IndexError):
                self.state(kind, 'unavailable')
            if kind == 'screen' and (method == 'Start' or self.states[kind] != 'waiting'):
                self.camera()

        subscription = self.bus.signal_subscribe(DEST, 'org.freedesktop.portal.Request',
                                                 'Response', path, None, Gio.DBusSignalFlags.NONE, response)
        try:
            result = self.bus.call_sync(DEST, PATH, interface, method,
                                        GLib.Variant('(' + signature + 'a{sv})', args + (options,)),
                                        None, FLAGS, 5000, None)
            if result.unpack()[0] != path:
                raise RuntimeError('Unexpected portal handle')
        except (GLib.Error, RuntimeError):
            self.bus.signal_unsubscribe(subscription)
            self.state(kind, 'unavailable')
            if kind == 'screen':
                GLib.idle_add(self.camera)

    def select(self, result):
        self.session = result['session_handle']

        def ended(*_):
            if self.session:
                self.state('screen', 'ended')

        self.bus.signal_subscribe(DEST, 'org.freedesktop.portal.Session', 'Closed',
                                  self.session, None, Gio.DBusSignalFlags.NONE, ended)
        options = {'types': GLib.Variant('u', 1)}
        if self.version >= 4:
            options['persist_mode'] = GLib.Variant('u', 2)
            if self.token:
                options['restore_token'] = GLib.Variant('s', self.token)
        self.request('screen', 'SelectSources', 'o', (self.session,), options,
                     lambda _: self.request('screen', 'Start', 'os', (self.session, ''), {}, self.screen))

    def screen(self, result):
        self.token = result.get('restore_token', '')
        node, attrs = result['streams'][0]
        self.stream('screen', node, attrs.get('pipewire-serial'))

    def stream(self, kind, node=None, serial=None):
        screen = kind == 'screen'
        args = GLib.Variant('(oa{sv})', (self.session, {})) if screen else GLib.Variant('(a{sv})', ({},))
        result, fds = self.bus.call_with_unix_fd_list_sync(
            DEST, PATH, SCREEN if screen else CAMERA, 'OpenPipeWireRemote', args,
            GLib.VariantType.new('(h)'), FLAGS, 5000, None, None)
        pipeline = Gst.parse_launch('pipewiresrc name=src ! video/x-raw ! '
                                    'appsink name=out max-buffers=1 drop=true sync=false')
        fd = fds.get(result.unpack()[0])
        if fd < 0:
            raise RuntimeError('No PipeWire descriptor')
        self.feeds[kind] = dict(pipeline=pipeline, fd=fd, next=0, deadline=time.monotonic() + 18)
        src = pipeline.get_by_name('src')
        src.set_property('fd', fd)
        if src.find_property('client-name'):
            src.set_property('client-name', 'Athena')
        if screen:
            if src.find_property('keepalive-time'):
                src.set_property('keepalive-time', 5000)
            if serial and src.find_property('target-object'):
                src.set_property('target-object', str(serial))
            else:
                src.set_property('path', str(node))
        if pipeline.set_state(Gst.State.PLAYING) == Gst.StateChangeReturn.FAILURE:
            self.state(kind, 'unavailable')

    def sample(self):
        for kind, feed in list(self.feeds.items()):
            pipeline, now = feed['pipeline'], time.monotonic()
            if pipeline.get_bus().pop_filtered(Gst.MessageType.ERROR | Gst.MessageType.EOS):
                self.state(kind, 'unavailable')
                continue
            shot = feed.get('shot')
            if not shot and now < feed['next']:
                continue
            frame = pipeline.get_by_name('out').emit('try-pull-sample', 0)
            if frame is None:
                if now > feed['deadline']:
                    self.state(kind, 'unavailable')
                continue
            try:
                if shot:
                    feed.pop('shot')
                    send(event='snapshot', key=shot, jpeg=jpeg(frame, snapshot=True))
                    continue
                image = jpeg(frame, kind == 'camera')
            except (GLib.Error, ValueError, TypeError, RuntimeError):
                self.state(kind, 'unavailable')
                continue
            if self.states[kind] != 'on':
                self.state(kind, 'on')
            send(event='frame', source=kind, jpeg=image)
            feed.update(next=now + 15, deadline=now + 45)
        return True


def main():
    if sys.argv[1:] == ['--self-test']:
        pipe = Gst.parse_launch('videotestsrc num-buffers=1 ! video/x-raw,width=800,height=450 ! appsink name=out')
        try:
            pipe.set_state(Gst.State.PLAYING)
            sample = pipe.get_by_name('out').emit('try-pull-sample', 3 * Gst.SECOND)
            assert base64.b64decode(jpeg(sample)).startswith(b'\xff\xd8')
            assert base64.b64decode(jpeg(sample, snapshot=True)).startswith(b'\xff\xd8')
            print('Synthetic video conversion passed')
        finally:
            pipe.set_state(Gst.State.NULL)
        return
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    version = property_value(bus, SCREEN, 'version')
    if sys.argv[1:] == ['--check']:
        if not (Gtk.init_check()[0] and version and property_value(bus, CAMERA, 'version')
                and all(Gst.ElementFactory.find(i) for i in ('pipewiresrc', 'appsink', 'videoconvert', 'videoscale'))):
            sys.exit(1)
        return
    sharing = Sharing(bus, json.loads(sys.stdin.readline())['token'], version)
    try:
        Gtk.main()
    finally:
        sharing.release('camera')
        sharing.release('screen')


if __name__ == '__main__':
    main()
