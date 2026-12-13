import 'dart:js_interop';

@JS('window.location.pathname')
external JSString get _cheminJs;

@JS('window.location.href')
external JSString get _hrefJs;

String cheminNavigateur() {
  final chemin = _cheminJs.toDart;
  final propre = chemin.replaceAll(RegExp(r'/+$'), '');
  return propre.endsWith('.html')
      ? propre.substring(0, propre.length - 5)
      : (propre.isEmpty ? '/' : propre);
}

Uri uriNavigateur() => Uri.parse(_hrefJs.toDart);
