#!/bin/sh
# Remove the parts of PyQt6's bundled Qt that Picard's headless engine never loads
# (QML/Quick, 3D, multimedia and its ffmpeg, Designer, ...), roughly halving its size.
# Fails the build if a module Discern needs is left with a missing library.
set -eu

PYQT="$(python -c 'import os, PyQt6; print(os.path.dirname(PyQt6.__file__))')"
QT="$PYQT/Qt6"

for family in Quick Qml Labs Multimedia FFmpegStub Designer Help Bluetooth Nfc Positioning RemoteObjects \
              Sensors SerialPort ShaderTools SpatialAudio Sql StateMachine Test TextToSpeech WebChannel WebSockets; do
    rm -f "$QT"/lib/libQt6"$family"*.so* "$PYQT"/Qt"$family"*.abi3.so "$PYQT"/Qt"$family"*.pyi
done
rm -f "$QT"/lib/libav*.so* "$QT"/lib/libsw*.so*
rm -rf "$QT"/qml "$QT"/qsci "$QT"/translations "$PYQT"/bindings
for plugin in assetimporters geometryloaders sceneparsers renderers renderplugins qmllint qmlls multimedia position \
              sensors texttospeech scxmldatamodel sqldrivers help designer wayland-decoration-client \
              wayland-graphics-integration-client wayland-shell-integration; do
    rm -rf "${QT:?}/plugins/$plugin"
done

# Plugins that now miss a library could never load anyway: drop them.
find "$QT/plugins" -name '*.so' | while read -r so; do
    if LD_LIBRARY_PATH="$QT/lib" ldd "$so" | grep -q 'not found'; then rm -f "$so"; fi
done

# What Discern does need must still resolve.
status=0
for mod in QtCore QtGui QtNetwork QtWidgets QtDBus QtSvg; do
    if ldd "$PYQT/$mod.abi3.so" | grep 'not found'; then echo "missing libraries for $mod" >&2; status=1; fi
done
for so in "$QT"/plugins/tls/*.so "$QT"/plugins/imageformats/*.so "$QT"/plugins/platforms/libqoffscreen.so; do
    if LD_LIBRARY_PATH="$QT/lib" ldd "$so" | grep 'not found'; then echo "missing libraries for $so" >&2; status=1; fi
done
exit $status
